"""Ingestion orchestration: normalize -> resolve -> version -> write -> propagate."""
from __future__ import annotations

from typing import Optional

from app.decisions.invalidation import invalidate_for_change
from app.graph.repository import Repository, new_id, now_iso
from app.ingestion.entity_resolution import resolve_patient
from app.ingestion.fhir import MalformedResource, content_hash, extract, iter_bundle, patient_ref
from app.models.schemas import IngestReport


def ingest_fhir(graph, payload: dict, *, source_system: str = "synthetic_fhir",
                use_meta_time: bool = False, extraction: str = "structured",
                propagate: bool = True) -> IngestReport:
    """Idempotent, incremental ingest of a FHIR Bundle or single resource.

    - Same content for the same (source_system, resource id) -> unchanged, no new version.
    - Different content -> new version; the old one is kept and marked superseded.
    - Every new/updated fact emits a ChangeEvent that drives decision invalidation.
    """
    repo = Repository(graph)
    report = IngestReport(source_system=source_system)
    try:
        resources = iter_bundle(payload)
    except MalformedResource as e:
        report.rejected.append({"error": str(e)})
        return report
    report.received = len(resources)

    # One Relate transaction per ingest: facts, versions, change events and invalidations commit
    # together or not at all.
    with graph.transaction():
        # Patients first so references resolve regardless of bundle order.
        for res in resources:
            if res.get("resourceType") == "Patient":
                if not res.get("id"):
                    report.rejected.append({"error": "Patient missing id"})
                    continue
                repo.upsert_patient(res, source_system)
        revision = repo.bump_revision()
        # Encounters before other resources so RECORDED_DURING links resolve.
        ordered = sorted((r for r in resources if r.get("resourceType") != "Patient"),
                         key=lambda r: 0 if r.get("resourceType") == "Encounter" else 1)
        for res in ordered:
            try:
                fields = extract(res)
            except MalformedResource as e:
                report.rejected.append({"resource_id": res.get("id"), "error": str(e)})
                continue
            pid, review = resolve_patient(graph, patient_id=patient_ref(res),
                                          identifier=(res.get("_mc_patient_identifier")),
                                          name=res.get("_mc_patient_name"))
            if not pid:
                review = {**(review or {}), "resource_type": res.get("resourceType"),
                          "resource_id": res.get("id"), "source_system": source_system}
                report.review_items.append(review)
                repo.add_review_item(review)
                continue
            ingested_at = (res.get("meta") or {}).get("lastUpdated") if use_meta_time else None
            ingested_at = ingested_at or now_iso()
            fields.update(patient_id=pid, tenant_id="demo", source_system=source_system,
                          source_resource_id=res["id"], extraction=extraction)
            h = content_hash(fields)
            previous = repo.current_version(source_system, res["id"])
            if previous and previous.get("content_hash") == h:
                report.unchanged += 1
                continue
            fact = {**fields, "id": new_id("fact"), "ingested_at": ingested_at, "content_hash": h,
                    "version": (previous["version"] + 1) if previous else 1, "revision": revision}
            repo.write_fact(fact, res, previous)
            kind = "updated" if previous else "added"
            if previous and fact.get("verification_status") == "entered-in-error":
                kind = "corrected"
            if previous:
                report.updated += 1
            else:
                report.created += 1
            if propagate:
                cid = repo.record_change(patient_id=pid, fact=fact, kind=kind, revision=revision)
                report.change_events.append(cid)
                report.invalidated_decisions += invalidate_for_change(
                    graph, {"id": cid, "patient_id": pid, "domain": fact["domain"]})
        report.graph_revision = revision
    report.bookmark = graph.last_bookmark
    report.invalidated_decisions = sorted(set(report.invalidated_decisions))
    return report
