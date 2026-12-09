"""Read-only Cypher console over the live graph.

Relate's `classify()` plans the statement without running it and reports whether it reads ('r'),
writes ('w', 'rw') or changes schema ('s'). Only reads are executed, so the console can never
modify clinical facts, decisions or the audit trail.
"""
from __future__ import annotations

import time
from typing import Any

import relate

MAX_ROWS = 500


class QueryRejected(Exception):
    def __init__(self, reason: str, query_type: str | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.query_type = query_type


def to_json(v: Any) -> Any:
    if isinstance(v, relate.Node):
        props = {k: to_json(x) for k, x in v.items()}
        return {"_kind": "node", "element_id": v.element_id, "labels": list(v.labels), "properties": props}
    if isinstance(v, relate.Relationship):
        return {"_kind": "relationship", "element_id": v.element_id, "type": v.type,
                "start": v.start_node_element_id, "end": v.end_node_element_id,
                "properties": {k: to_json(x) for k, x in v.items()}}
    if isinstance(v, relate.Vector):
        vals = list(v.values)
        return {"_kind": "vector", "dimension": len(vals), "preview": [round(x, 3) for x in vals[:6]]}
    if isinstance(v, relate.Path):
        return {"_kind": "path", "nodes": [to_json(n) for n in v.nodes],
                "relationships": [to_json(r) for r in v.relationships]}
    if isinstance(v, dict):
        return {k: to_json(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [to_json(x) for x in v]
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    return str(v)


def run_readonly(graph, query: str, params: dict | None = None, limit: int = 100) -> dict:
    query = (query or "").strip().rstrip(";")
    if not query:
        raise QueryRejected("Enter a Cypher query.")
    limit = max(1, min(int(limit), MAX_ROWS))
    try:
        qtype = graph.classify(query, params)
    except relate.Error as e:
        raise QueryRejected(str(e)) from e
    if qtype != "r":
        raise QueryRejected("This console is read-only. Relate classified the query as "
                            f"'{qtype}' (r = read, w/rw = write, s = schema), so it was not run.", qtype)
    t0 = time.perf_counter()
    try:
        rows = graph.run(query, params)
    except relate.Error as e:
        raise QueryRejected(str(e), qtype) from e
    ms = round((time.perf_counter() - t0) * 1000, 2)
    columns = list(rows[0].keys()) if rows else []
    return {"query_type": qtype, "columns": columns, "rows": [to_json(r) for r in rows[:limit]],
            "row_count": len(rows), "truncated": len(rows) > limit, "elapsed_ms": ms}
