"""Deterministic patient identity resolution.

Only verified identifiers or direct FHIR references resolve a patient. Similar names are
never merged automatically; they become review items.
"""
from __future__ import annotations

from difflib import SequenceMatcher
from typing import Optional


def resolve_patient(graph, *, patient_id: Optional[str] = None, identifier: Optional[str] = None,
                    name: Optional[str] = None) -> tuple[Optional[str], Optional[dict]]:
    """Return (patient_id, review_item). Exactly one of them is set when resolution fails."""
    if patient_id:
        row = graph.one("MATCH (p:Patient {id: $id}) RETURN p.id AS id", {"id": patient_id})
        if row:
            return row["id"], None
    if identifier:
        rows = graph.run(
            "MATCH (p:Patient) WHERE $ident IN p.identifiers RETURN p.id AS id", {"ident": identifier}
        )
        if len(rows) == 1:
            return rows[0]["id"], None
        if len(rows) > 1:
            return None, {"reason": "identifier matches multiple patients", "identifier": identifier,
                          "candidates": [r["id"] for r in rows]}
    candidates = []
    if name:
        for r in graph.run("MATCH (p:Patient) RETURN p.id AS id, p.name AS name"):
            score = SequenceMatcher(None, name.lower(), (r["name"] or "").lower()).ratio()
            if score >= 0.6:
                candidates.append({"patient_id": r["id"], "name": r["name"], "similarity": round(score, 2)})
    return None, {
        "reason": "no verified identifier match; not auto-merged",
        "identifier": identifier, "name": name,
        "candidates": sorted(candidates, key=lambda c: -c["similarity"]),
    }
