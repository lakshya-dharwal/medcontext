"""Bitemporal queries over versioned clinical facts.

Two independent time axes:
- clinical time (valid_from / valid_to): when something was true for the patient
- knowledge time (ingested_at / superseded_at): when *we* knew it

`as_of` filters clinical time, `known_at` filters knowledge time. A late-arriving record has
an early valid_from but a late ingested_at, so a `known_at` query from before it arrived
reproduces exactly what an agent saw at that moment.
"""
from __future__ import annotations

from typing import Optional

from app.graph.repository import fact_return
from app.graph.schema import PATIENT_FACT_RELS


def facts_for_patient(graph, patient_id: str, *, domains: Optional[list[str]] = None,
                      as_of: Optional[str] = None, known_at: Optional[str] = None,
                      include_history: bool = False) -> list[dict]:
    where: list[str] = []
    params: dict = {"pid": patient_id}
    if domains:
        where.append("f.domain IN $domains")
        params["domains"] = domains
    if known_at:
        where.append("f.ingested_at <= $known AND (f.superseded_at IS NULL OR f.superseded_at > $known)")
        params["known"] = known_at
    elif not include_history:
        where.append("f.superseded_at IS NULL")
    if as_of:
        where.append("(f.valid_from IS NULL OR f.valid_from <= $asof) AND (f.valid_to IS NULL OR f.valid_to > $asof)")
        params["asof"] = as_of
    cond = f"WHERE {' AND '.join(where)}" if where else ""
    q = f"""MATCH (:Patient {{id:$pid}})-[:{PATIENT_FACT_RELS}]->(f:ClinicalFact) {cond}
            RETURN {fact_return()} ORDER BY f.domain, f.effective_at DESC"""
    return graph.run(q, params)


ACTIVE_STATUSES = {"active", "on-hold", "draft", "intended", None}


def is_active(fact: dict, at: Optional[str] = None) -> bool:
    """Clinically active at time `at` (or now if None) based on status + validity window."""
    status = (fact.get("status") or "").lower() or None
    # Point-in-time: an order later stopped was still active inside its validity window.
    historical_window = (at and status in ("stopped", "completed", "resolved", "inactive")
                         and fact.get("valid_to") and (fact.get("valid_from") or "") <= at < fact["valid_to"])
    if (fact["domain"] in ("medications", "conditions", "allergies") and status not in ACTIVE_STATUSES
            and not historical_window):
        return False
    if fact.get("verification_status") in ("refuted", "entered-in-error"):
        return False
    if at and fact.get("valid_from") and fact["valid_from"] > at:
        return False
    vt = fact.get("valid_to")
    if vt and (at is None or vt <= at):
        if at is None:
            from app.graph.repository import clinical_now
            return vt > clinical_now()
        return False
    return True


def timeline(graph, patient_id: str) -> list[dict]:
    """Every version of every fact plus every change event, for the timeline UI."""
    facts = facts_for_patient(graph, patient_id, include_history=True)
    events = []
    for f in facts:
        events.append({
            "kind": "fact", "at": f.get("effective_at") or f.get("ingested_at"), "ingested_at": f["ingested_at"],
            "domain": f["domain"], "resource_type": f["resource_type"], "fact_id": f["id"],
            "title": f.get("display") or f.get("code"), "status": f.get("status"),
            "value": f.get("value"), "unit": f.get("unit"), "version": f.get("version"),
            "superseded": f.get("superseded_at") is not None, "source_system": f["source_system"],
            "valid_to": f.get("valid_to"), "late_arriving": _late(f),
        })
    events.sort(key=lambda e: e["at"] or "", reverse=True)
    return events


def _late(f: dict) -> bool:
    eff, ing = f.get("effective_at"), f.get("ingested_at")
    return bool(eff and ing and ing[:10] > eff[:10] and (ing[:10] > _plus_days(eff[:10], 2)))


def _plus_days(d: str, n: int) -> str:
    from datetime import date, timedelta
    try:
        return (date.fromisoformat(d) + timedelta(days=n)).isoformat()
    except ValueError:
        return d
