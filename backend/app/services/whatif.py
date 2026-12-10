"""What-if preview: which AI decisions would a not-yet-real record break, and what would change?

The hypothetical record goes through the normal ingest path (versioning, change events,
invalidation) and every affected built-in agent is re-run, all inside one Relate transaction
that is then rolled back. Nothing is persisted: the graph, its revision counter and every
decision are exactly as before. The preview is the real pipeline, not a separate simulation.
"""
from __future__ import annotations

from app.decisions.dependencies import get_decision
from app.services.ingest import ingest_fhir


class _Rollback(Exception):
    """Raised on purpose to make the enclosing transaction roll back."""


def _critical(decision: dict) -> list[str]:
    return [f["text"] for f in decision.get("findings") or [] if f.get("severity") == "critical"]


def _depth(graph, did: str, among: set[str]) -> int:
    """How many decisions in `among` this one depends on, transitively (0 = re-run first)."""
    rows = graph.run("""MATCH (:Decision {id:$id})-[:DEPENDS_ON_DECISION*1..6]->(u:Decision)
                        RETURN DISTINCT u.id AS id""", {"id": did})
    return sum(r["id"] in among for r in rows)


def preview(graph, payload: dict, *, source_system: str = "synthetic_fhir", extraction: str = "structured",
            rerun: bool = True) -> dict:
    from app.services.revalidate import CannotRevalidate, revalidate

    result: dict = {}
    try:
        with graph.transaction():
            report = ingest_fhir(graph, payload, source_system=source_system, extraction=extraction)
            direct, downstream = [], []
            for did in report.invalidated_decisions:
                d = get_decision(graph, did)
                (downstream if (d.get("stale_reason") or "").startswith("Upstream") else direct).append(d)
            impacts = []
            # Re-run upstream decisions first, so a dependent re-run sees its upstream's new version.
            hit = set(report.invalidated_decisions)
            order = sorted(direct + downstream,
                           key=lambda d: (_depth(graph, d["id"], hit), d["id"] in {x["id"] for x in downstream}))
            for d in order:
                before = {"title": d["title"], "critical": _critical(d)}
                impact = {"decision_id": d["id"], "agent_id": d["agent_id"], "patient_id": d["patient_id"],
                          "kind": "direct" if d in direct else "downstream",
                          "reason": d.get("stale_reason"), "before": before, "after": None}
                from app.agents.registry import AGENTS
                if rerun and getattr(AGENTS.get(d["agent_id"]), "uses_llm", False):
                    # A model call inside a held transaction would lock the graph; it re-runs on apply instead.
                    impact["after_error"] = "LLM agent: re-run it after the record is applied."
                elif rerun:
                    try:
                        new = revalidate(graph, d["id"])["decision"]
                        impact["after"] = {"title": new["title"], "critical": _critical(new),
                                           "proposed_action": new.get("proposed_action")}
                    except CannotRevalidate as e:
                        impact["after_error"] = str(e)
                impacts.append(impact)
            result = {
                "would_create": report.created, "would_update": report.updated,
                "unchanged": report.unchanged, "rejected": report.rejected,
                "review_items": report.review_items,
                "would_be_revision": report.graph_revision,
                "invalidated": impacts,
            }
            raise _Rollback()
    except _Rollback:
        pass
    result["persisted"] = False
    return result
