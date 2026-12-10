"""Selective re-evaluation of a stale decision: re-run only the agent that produced it."""
from __future__ import annotations

from app.agents.registry import AGENTS
from app.decisions.dependencies import get_decision
from app.graph.repository import now_iso


class CannotRevalidate(Exception):
    pass


def revalidate(graph, decision_id: str) -> dict:
    old = get_decision(graph, decision_id)
    if not old:
        raise CannotRevalidate("not_found")
    if old["status"] not in ("STALE", "PENDING_REVIEW", "DRAFT"):
        raise CannotRevalidate(f"decision is {old['status']}")
    agent = AGENTS.get(old["agent_id"])
    if not agent:
        raise CannotRevalidate("external agent: re-run it against /v1/context/retrieve and POST a new decision")
    # Upstream decisions that were themselves superseded point to their newest version.
    upstream = []
    for u in old["depends_on_decisions"]:
        cur = u
        while True:
            nxt = get_decision(graph, cur).get("superseded_by")
            if not nxt:
                break
            cur = nxt
        upstream.append(cur)
    if getattr(agent, "uses_llm", False):
        # An LLM run takes seconds: it reads outside a transaction and writes its own decision atomically.
        # Only the SUPERSEDES link is added here, so the graph is never locked for the whole model call.
        result = agent.run(graph, old["patient_id"], depends_on_decisions=upstream, version=old["version"] + 1,
                           lineage_id=old.get("lineage_id") or old["id"])
        with graph.transaction():
            return _link(graph, result, decision_id)
    with graph.transaction():  # new version + SUPERSEDES edge are atomic
        return _rerun(graph, agent, old, upstream, decision_id)


def _rerun(graph, agent, old: dict, upstream: list[str], decision_id: str) -> dict:
    result = agent.run(graph, old["patient_id"], depends_on_decisions=upstream, version=old["version"] + 1,
                       lineage_id=old.get("lineage_id") or old["id"])
    return _link(graph, result, decision_id)


def _link(graph, result: dict, decision_id: str) -> dict:
    new_id = result["decision"]["id"]
    graph.run("""MATCH (n:Decision {id:$new}), (o:Decision {id:$old})
                 SET o.status='SUPERSEDED', o.updated_at=$now
                 CREATE (n)-[:SUPERSEDES]->(o)""", {"new": new_id, "old": decision_id, "now": now_iso()})
    return {"previous": get_decision(graph, decision_id), "decision": get_decision(graph, new_id),
            "context": result["context"]}
