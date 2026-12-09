"""Registering agent decisions and the dependencies that keep them honest."""
from __future__ import annotations

import json
from typing import Optional

from app.graph.repository import new_id, now_iso
from app.graph.schema import DOMAIN_RESOURCES
from app.models.schemas import DecisionCreate, DecisionStatus

DECISION_FIELDS = [
    "id", "patient_id", "agent_id", "run_id", "context_id", "context_revision", "title", "summary",
    "findings_json", "status", "version", "created_at", "updated_at", "stale_reason", "stale_event_id",
    "requires_review", "abstained", "proposed_action", "watch_domains", "evidence_ids", "lineage_id",
]


def decision_return(alias: str = "d") -> str:
    return ", ".join(f"{alias}.{k} AS {k}" for k in DECISION_FIELDS)


def hydrate(row: dict) -> dict:
    row = dict(row)
    row["findings"] = json.loads(row.pop("findings_json", None) or "[]")
    return row


def ensure_scope(graph, patient_id: str, domain: str) -> str:
    sid = f"scope:{patient_id}:{domain}"
    graph.run(
        """MERGE (s:DependencyScope {id:$id})
           ON CREATE SET s.patient_id=$pid, s.domain=$dom, s.resource_types=$rts,
                         s.predicate=$pred""",
        {"id": sid, "pid": patient_id, "dom": domain, "rts": DOMAIN_RESOURCES.get(domain, []),
         "pred": f"current_{domain}"},
    )
    return sid


def create_decision(graph, body: DecisionCreate, *, context: dict, run_id: Optional[str] = None,
                    version: int = 1, lineage_id: Optional[str] = None) -> dict:
    """Persist a decision with fact-level AND scope-level dependencies.

    Scope-level (patient + clinical domain) dependencies are what let a brand-new allergy
    invalidate a decision whose context contained zero allergy records.
    """
    did = new_id("dec")
    watch = body.watch_domains or context.get("include") or []
    status = DecisionStatus.PENDING_REVIEW if body.requires_review else DecisionStatus.DRAFT
    now = now_iso()
    run_id = run_id or new_id("run")
    graph.run(
        """MERGE (a:Agent {id:$agent}) ON CREATE SET a.name=$agent, a.owner='external', a.created_at=$now
           MERGE (r:AgentRun {id:$run}) ON CREATE SET r.agent_id=$agent, r.patient_id=$pid,
                 r.started_at=$now, r.context_id=$ctx
           MERGE (a)-[:EXECUTED]->(r)
           CREATE (d:Decision {id:$id, patient_id:$pid, agent_id:$agent, run_id:$run, context_id:$ctx,
                   context_revision:$rev, title:$title, summary:$summary, findings_json:$findings,
                   status:$status, version:$version, created_at:$now, updated_at:$now,
                   requires_review:$rr, abstained:$abst, proposed_action:$action,
                   watch_domains:$watch, evidence_ids:$evidence, lineage_id:$lineage})
           CREATE (r)-[:PRODUCED]->(d)""",
        {"agent": body.agent_id, "run": run_id, "pid": body.patient_id, "ctx": body.context_id,
         "rev": context.get("graph_revision", 0), "id": did, "title": body.title, "summary": body.summary,
         "findings": json.dumps([f.model_dump() for f in body.findings]), "status": status.value,
         "version": version, "now": now, "rr": body.requires_review, "abst": body.abstained,
         "action": body.proposed_action, "watch": watch, "evidence": body.evidence_ids,
         "lineage": lineage_id or did},
    )
    graph.run("MATCH (r:AgentRun {id:$run}), (c:ContextSnapshot {id:$ctx}) MERGE (r)-[:USED_CONTEXT]->(c)",
              {"run": run_id, "ctx": body.context_id})
    if body.evidence_ids:
        graph.run(
            """MATCH (d:Decision {id:$id}) UNWIND $ids AS fid
               MATCH (f:ClinicalFact {id: fid}) CREATE (d)-[:DEPENDS_ON]->(f)""",
            {"id": did, "ids": body.evidence_ids},
        )
    for dom in watch:
        sid = ensure_scope(graph, body.patient_id, dom)
        graph.run("MATCH (d:Decision {id:$d}), (s:DependencyScope {id:$s}) CREATE (d)-[:WATCHES]->(s)",
                  {"d": did, "s": sid})
    for upstream in body.depends_on_decisions:
        graph.run("MATCH (d:Decision {id:$d}), (u:Decision {id:$u}) CREATE (d)-[:DEPENDS_ON_DECISION]->(u)",
                  {"d": did, "u": upstream})
    return get_decision(graph, did)


def get_decision(graph, did: str) -> Optional[dict]:
    row = graph.one(f"MATCH (d:Decision {{id:$id}}) RETURN {decision_return()}", {"id": did})
    if not row:
        return None
    d = hydrate(row)
    d["depends_on_decisions"] = [r["id"] for r in graph.run(
        "MATCH (:Decision {id:$id})-[:DEPENDS_ON_DECISION]->(u:Decision) RETURN u.id AS id", {"id": did})]
    d["downstream_decisions"] = [r["id"] for r in graph.run(
        "MATCH (x:Decision)-[:DEPENDS_ON_DECISION]->(:Decision {id:$id}) RETURN x.id AS id", {"id": did})]
    d["approvals"] = graph.run(
        """MATCH (:Decision {id:$id})-[:REVIEWED_BY]->(a:Approval)
           RETURN a.id AS id, a.reviewer AS reviewer, a.outcome AS outcome, a.at AS at,
                  a.decision_version AS decision_version, a.context_revision AS context_revision, a.note AS note
           ORDER BY a.at""", {"id": did})
    d["superseded_by"] = next((r["id"] for r in graph.run(
        "MATCH (n:Decision)-[:SUPERSEDES]->(:Decision {id:$id}) RETURN n.id AS id", {"id": did})), None)
    d["supersedes"] = next((r["id"] for r in graph.run(
        "MATCH (:Decision {id:$id})-[:SUPERSEDES]->(o:Decision) RETURN o.id AS id", {"id": did})), None)
    d["invalidated_by"] = graph.run(
        """MATCH (c:ChangeEvent)-[:INVALIDATES]->(:Decision {id:$id})
           RETURN c.id AS id, c.summary AS summary, c.at AS at, c.revision AS revision""", {"id": did})
    return d


def list_decisions(graph, *, patient_id: Optional[str] = None, status: Optional[str] = None,
                   agent_id: Optional[str] = None, limit: int = 200) -> list[dict]:
    rows = graph.run(
        f"""MATCH (d:Decision)
            WHERE ($pid IS NULL OR d.patient_id = $pid) AND ($st IS NULL OR d.status = $st)
              AND ($ag IS NULL OR d.agent_id = $ag)
            OPTIONAL MATCH (p:Patient {{id: d.patient_id}})
            RETURN {decision_return()}, p.name AS patient_name
            ORDER BY d.created_at DESC LIMIT $limit""",
        {"pid": patient_id, "st": status, "ag": agent_id, "limit": limit},
    )
    return [hydrate(r) for r in rows]
