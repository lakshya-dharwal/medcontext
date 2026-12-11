"""Task-scoped context packages for agents: compact, cited, temporally correct."""
from __future__ import annotations

import json
import time
from collections import defaultdict
from typing import Optional

from app.decisions.dependencies import list_decisions
from app.graph.repository import Repository, new_id, now_iso
from app.graph.schema import DOMAIN_RESOURCES, DOMAINS, PATIENT_FACT_RELS
from app.memory.temporal import facts_for_patient, is_active
from app.models.schemas import ContextPackage, ContextRequest

COMPACT_KEYS = ["id", "resource_type", "domain", "display", "code", "code_system", "value", "unit",
                "status", "verification_status", "effective_at", "valid_to", "source_system",
                "extraction", "version", "interpretation", "reported", "category", "reason"]

ALIASES = {"labs": "labs", "lab": "labs", "recent_labs": "labs", "observations": "labs",
           "meds": "medications", "medication": "medications", "allergy": "allergies",
           "condition": "conditions", "problems": "conditions", "appointments": "appointments",
           "followup": "appointments", "communications": "communications"}

REQUIRED_FOR_SAFETY = {"allergies"}


def _norm_domains(include: list[str]) -> list[str]:
    out = []
    for d in include:
        d = ALIASES.get(d.lower(), d.lower())
        if d in DOMAINS and d not in out:
            out.append(d)
    return out


def _tokens(obj) -> int:
    return max(1, len(json.dumps(obj, default=str)) // 4)


def build_context(graph, req: ContextRequest) -> ContextPackage:
    t0 = time.perf_counter()
    repo = Repository(graph)
    patient = repo.get_patient(req.patient_id)
    if not patient:
        raise KeyError(req.patient_id)
    domains = _norm_domains(req.include)
    raw = facts_for_patient(graph, req.patient_id, domains=domains, as_of=req.as_of,
                            known_at=req.known_at, include_history=req.include_history)
    at = req.as_of
    facts = []
    for f in raw:
        c = {k: f.get(k) for k in COMPACT_KEYS if f.get(k) is not None}
        c["active"] = is_active(f, at)
        facts.append(c)
    # Point-in-time packages drop clinically inactive meds/conditions/allergies; history keeps all.
    if not req.include_history:
        facts = [f for f in facts if f["active"] or f["domain"] not in ("medications", "conditions", "allergies")]
    # Labs: keep the most recent 3 per code to stay compact.
    per_code = defaultdict(int)
    compact = []
    for f in sorted(facts, key=lambda x: x.get("effective_at") or "", reverse=True):
        if f["domain"] == "labs":
            per_code[f.get("code")] += 1
            if per_code[f.get("code")] > 3:
                continue
        compact.append(f)
    fact_ids = [f["id"] for f in compact]

    relationships = graph.run(
        """MATCH (f:ClinicalFact)-[r:RECORDED_DURING|REFERS_TO]->(t)
           WHERE f.id IN $ids
           RETURN f.id AS source, type(r) AS type, coalesce(t.id, t.code) AS target,
                  coalesce(t.display, t.code) AS target_display""", {"ids": fact_ids}) if fact_ids else []
    sources = graph.run(
        """MATCH (f:ClinicalFact)-[:DERIVED_FROM]->(s:SourceRecord) WHERE f.id IN $ids
           RETURN f.id AS fact_id, s.id AS source_record_id, s.source_system AS source_system,
                  s.resource_type AS resource_type, s.resource_id AS resource_id""",
        {"ids": fact_ids}) if fact_ids else []

    conflicts = _conflicts(compact)
    missing = []
    for d in domains:
        if not any(f["domain"] == d for f in compact):
            note = (f"No {', '.join(DOMAIN_RESOURCES.get(d, []))} records found. Absence of records is "
                    "not evidence of absence" + (" (do not assume no known allergies)." if d == "allergies" else "."))
            missing.append({"domain": d, "required_for_safety": d in REQUIRED_FOR_SAFETY, "note": note})
    scopes = [{"patient_id": req.patient_id, "domain": d, "resource_types": DOMAIN_RESOURCES.get(d, []),
               "predicate": f"current_{d}"} for d in domains]
    prev = [
        {"id": d["id"], "agent_id": d["agent_id"], "title": d["title"], "status": d["status"],
         "created_at": d["created_at"], "version": d["version"]}
        for d in list_decisions(graph, patient_id=req.patient_id, limit=10)
    ]
    revision = repo.revision()
    ctx_id = new_id("ctx")
    graph.run(
        """CREATE (c:ContextSnapshot {id:$id, patient_id:$pid, agent_id:$agent, task:$task,
                   revision:$rev, include:$inc, fact_ids:$fids, as_of:$asof, known_at:$known, created_at:$now})
           WITH c MATCH (p:Patient {id:$pid}) CREATE (c)-[:ABOUT]->(p)""",
        {"id": ctx_id, "pid": req.patient_id, "agent": req.agent_id, "task": req.task, "rev": revision,
         "inc": domains, "fids": fact_ids, "asof": req.as_of, "known": req.known_at, "now": now_iso()},
    )
    pkg = ContextPackage(
        context_id=ctx_id, patient_id=req.patient_id, agent_id=req.agent_id, task=req.task,
        graph_revision=revision, as_of=req.as_of, known_at=req.known_at, patient=patient,
        facts=compact, relationships=relationships, source_references=sources, conflicts=conflicts,
        missing_information=missing, dependency_scopes=scopes, previous_decisions=prev,
    )
    pkg.retrieval_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    pkg.token_estimate = _tokens(pkg.model_dump(exclude={"retrieval_latency_ms"}))
    # Baseline: what an agent would read if it pulled the whole raw chart every time.
    raws = graph.run(f"""MATCH (:Patient {{id:$pid}})-[:{PATIENT_FACT_RELS}]->(:ClinicalFact)-[:DERIVED_FROM]->(s:SourceRecord)
                         RETURN s.raw_json AS r""", {"pid": req.patient_id})
    pkg.full_chart_token_estimate = max(1, sum(len(r["r"] or "") for r in raws) // 4)
    METRICS.record(pkg.retrieval_latency_ms, pkg.token_estimate, pkg.full_chart_token_estimate)
    return pkg


def _conflicts(facts: list[dict]) -> list[dict]:
    """Same clinical concept asserted differently by different sources: surface, never resolve."""
    by_key = defaultdict(list)
    for f in facts:
        if f["domain"] in ("allergies", "medications", "conditions") and (f.get("code") or f.get("display")):
            by_key[(f["domain"], (f.get("code") or f.get("display")).lower())].append(f)
    out = []
    for (dom, key), group in by_key.items():
        sources = {g["source_system"] for g in group}
        states = {(g.get("status"), g.get("verification_status"), g.get("value")) for g in group}
        if len(sources) > 1 and len(states) > 1:
            out.append({"domain": dom, "concept": group[0].get("display") or key,
                        "fact_ids": [g["id"] for g in group],
                        "assertions": [{"source_system": g["source_system"], "status": g.get("status"),
                                        "verification_status": g.get("verification_status"),
                                        "value": g.get("value")} for g in group],
                        "note": "Sources disagree. Shown side by side; newest is not assumed correct."})
    return out


def context_by_id(graph, ctx_id: str) -> Optional[dict]:
    return graph.one(
        """MATCH (c:ContextSnapshot {id:$id}) RETURN c.id AS context_id, c.patient_id AS patient_id,
           c.agent_id AS agent_id, c.task AS task, c.revision AS graph_revision, c.include AS include,
           c.fact_ids AS fact_ids, c.as_of AS as_of, c.known_at AS known_at, c.created_at AS created_at""",
        {"id": ctx_id})


class _Metrics:
    def __init__(self) -> None:
        self.latencies: list[float] = []
        self.tokens: list[tuple[int, int]] = []

    def record(self, ms: float, tok: int, full: int) -> None:
        self.latencies.append(ms)
        self.tokens.append((tok, full))
        self.latencies = self.latencies[-500:]
        self.tokens = self.tokens[-500:]


METRICS = _Metrics()
