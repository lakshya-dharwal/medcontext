"""Change propagation: new clinical facts -> affected scopes -> stale decisions (+ downstream)."""
from __future__ import annotations

from app.graph.repository import now_iso
from app.models.schemas import LIVE_STATUSES


def invalidate_for_change(graph, change: dict) -> list[str]:
    """Mark every live decision watching the changed (patient, domain) scope as STALE,
    then walk DEPENDS_ON_DECISION edges to mark downstream decisions STALE too.

    Category-level matching is deliberately conservative: over-invalidating costs a re-run,
    under-invalidating can let an outdated recommendation be approved.
    """
    direct = graph.run(
        """MATCH (d:Decision)-[:WATCHES]->(s:DependencyScope {patient_id:$pid, domain:$dom})
           WHERE d.status IN $live
           MATCH (c:ChangeEvent {id:$cid})
           SET d.status = 'STALE', d.updated_at = $now, d.stale_event_id = $cid,
               d.stale_reason = c.summary
           CREATE (c)-[:INVALIDATES]->(d)
           RETURN d.id AS id""",
        {"pid": change["patient_id"], "dom": change["domain"], "live": LIVE_STATUSES,
         "cid": change["id"], "now": now_iso()},
    )
    ids = [r["id"] for r in direct]
    if not ids:
        return []
    downstream = graph.run(
        """MATCH (x:Decision)-[:DEPENDS_ON_DECISION*1..6]->(d:Decision)
           WHERE d.id IN $ids AND x.status IN $live
           WITH DISTINCT x
           MATCH (c:ChangeEvent {id:$cid})
           SET x.status = 'STALE', x.updated_at = $now, x.stale_event_id = $cid,
               x.stale_reason = 'Upstream decision invalidated by: ' + c.summary
           CREATE (c)-[:INVALIDATES]->(x)
           RETURN x.id AS id""",
        {"ids": ids, "live": LIVE_STATUSES, "cid": change["id"], "now": now_iso()},
    )
    return ids + [r["id"] for r in downstream]


def freshness(graph, decision: dict) -> dict:
    """Has anything in the decision's watched scopes changed since its context revision?"""
    changes = graph.run(
        """MATCH (:Decision {id:$did})-[:WATCHES]->(s:DependencyScope)
           MATCH (c:ChangeEvent {patient_id:s.patient_id, domain:s.domain})
           WHERE c.revision > $rev
           RETURN DISTINCT c.id AS id, c.summary AS summary, c.revision AS revision, c.at AS at
           ORDER BY revision""",
        {"did": decision["id"], "rev": decision.get("context_revision") or 0},
    )
    return {"fresh": not changes and decision["status"] != "STALE", "changes_since_context": changes,
            "status": decision["status"], "context_revision": decision.get("context_revision")}
