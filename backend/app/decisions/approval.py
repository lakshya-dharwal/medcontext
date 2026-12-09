"""Human approval, bound to a specific decision version and context revision."""
from __future__ import annotations

from app.decisions.dependencies import get_decision
from app.decisions.invalidation import freshness
from app.graph.repository import new_id, now_iso


class ApprovalBlocked(Exception):
    def __init__(self, reason: str, detail: dict) -> None:
        super().__init__(reason)
        self.reason = reason
        self.detail = detail


def approve(graph, decision_id: str, *, reviewer: str, expected_version=None, note=None) -> dict:
    # Freshness check and approval run in one Relate transaction: no ingest can slip in between.
    # A stale decision is marked STALE and committed before the block is raised, so the
    # transaction is not rolled back by the exception.
    blocked: ApprovalBlocked | None = None
    with graph.transaction():
        d = get_decision(graph, decision_id)
        if not d:
            raise ApprovalBlocked("not_found", {"decision_id": decision_id})
        if expected_version is not None and d["version"] != expected_version:
            raise ApprovalBlocked("version_mismatch", {"expected": expected_version, "actual": d["version"]})
        if d["status"] != "PENDING_REVIEW":
            raise ApprovalBlocked(f"status_{d['status'].lower()}",
                                  {"status": d["status"], "stale_reason": d.get("stale_reason")})
        fr = freshness(graph, d)
        if not fr["fresh"]:
            graph.run("MATCH (d:Decision {id:$id}) SET d.status='STALE', d.updated_at=$now, "
                      "d.stale_reason='Context changed before approval'", {"id": decision_id, "now": now_iso()})
            blocked = ApprovalBlocked("stale_context", fr)
        else:
            _record(graph, d, reviewer, "approved", note)
            graph.run("MATCH (d:Decision {id:$id}) SET d.status='APPROVED', d.updated_at=$now",
                      {"id": decision_id, "now": now_iso()})
    if blocked:
        raise blocked
    return get_decision(graph, decision_id)


def reject(graph, decision_id: str, *, reviewer: str, note=None) -> dict:
    with graph.transaction():
        d = get_decision(graph, decision_id)
        if not d:
            raise ApprovalBlocked("not_found", {"decision_id": decision_id})
        _record(graph, d, reviewer, "rejected", note)
        graph.run("MATCH (d:Decision {id:$id}) SET d.status='REJECTED', d.updated_at=$now",
                  {"id": decision_id, "now": now_iso()})
        return get_decision(graph, decision_id)


def _record(graph, d: dict, reviewer: str, outcome: str, note) -> None:
    graph.run(
        """MATCH (d:Decision {id:$id})
           CREATE (a:Approval {id:$aid, reviewer:$rev, outcome:$out, at:$now, decision_id:$id,
                   decision_version:$ver, context_revision:$crev, note:$note})
           CREATE (d)-[:REVIEWED_BY]->(a)""",
        {"id": d["id"], "aid": new_id("apr"), "rev": reviewer, "out": outcome, "now": now_iso(),
         "ver": d["version"], "crev": d.get("context_revision"), "note": note},
    )
