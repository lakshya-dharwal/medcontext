"""Hybrid retrieval: Relate's vector index finds entry points, graph traversal explains them.

`search()` embeds the question, asks the `fact_embedding` vector index for the nearest current
facts, then walks out from each hit in the same Cypher statement: the source record it came from,
the agent decisions that relied on it, and the decisions that watch its (patient, domain) scope.
An agent gets back not just "this fact matches" but "and these decisions depend on it".
"""
from __future__ import annotations

import time
from typing import Optional

from app.graph.schema import PATIENT_FACT_RELS
from app.retrieval.embeddings import DIM, embed

LIVE = ["DRAFT", "PENDING_REVIEW", "STALE", "APPROVED"]

QUERY = """
CALL db.index.vector.queryNodes('fact_embedding', $candidates, vector($q, $dim, FLOAT32))
YIELD node AS f, score
MATCH (p:Patient)-[:%s]->(f)
WHERE f.superseded_at IS NULL AND ($pid IS NULL OR p.id = $pid)
WITH f, score, p ORDER BY score DESC LIMIT $k
OPTIONAL MATCH (f)-[:DERIVED_FROM]->(src:SourceRecord)
OPTIONAL MATCH (used:Decision)-[:DEPENDS_ON]->(f) WHERE used.status IN $live
WITH f, score, p, src, collect(DISTINCT {id: used.id, agent_id: used.agent_id, status: used.status}) AS used_by
OPTIONAL MATCH (w:Decision)-[:WATCHES]->(:DependencyScope {patient_id: f.patient_id, domain: f.domain})
WHERE w.status IN $live
RETURN f.id AS id, f.patient_id AS patient_id, p.name AS patient_name, f.label AS label, f.domain AS domain,
       f.display AS display, f.value AS value, f.unit AS unit, f.status AS status,
       f.effective_at AS effective_at, f.version AS version, score,
       src.source_system AS source_system, src.id AS source_id,
       used_by, collect(DISTINCT {id: w.id, agent_id: w.agent_id, status: w.status}) AS watched_by
ORDER BY score DESC
""" % PATIENT_FACT_RELS


def search(graph, q: str, *, patient_id: Optional[str] = None, k: int = 8) -> dict:
    t0 = time.perf_counter()
    k = max(1, min(int(k), 50))
    # Over-fetch from the index: lab series collapse to one row, and a patient filter drops
    # other patients' hits, so k distinct results need many more raw candidates.
    candidates = max(k * 25, 200)
    rows = graph.run(QUERY, {"q": embed(q), "dim": DIM, "candidates": candidates, "pid": patient_id,
                             "k": candidates, "live": LIVE})
    # A lab series or repeated visit is many facts with the same name. Show it once, as its
    # latest value, with how many readings it stands for.
    groups: dict[tuple, dict] = {}
    for r in rows:
        r["score"] = round(float(r["score"]), 4)
        r["used_by"] = [d for d in r["used_by"] if d.get("id")]
        r["watched_by"] = [d for d in r["watched_by"] if d.get("id")]
        key = (r["patient_id"], r["label"], r["display"]) if r["label"] in ("Observation", "Encounter") else (r["id"],)
        g = groups.get(key)
        if g is None:
            groups[key] = {**r, "series_count": 1}
            continue
        g["series_count"] += 1
        g["used_by"] += [d for d in r["used_by"] if d not in g["used_by"]]
        if (r.get("effective_at") or "") > (g.get("effective_at") or ""):
            g.update({k2: r[k2] for k2 in ("id", "value", "effective_at", "version", "source_id", "source_system")})
    results = sorted(groups.values(), key=lambda r: r["score"], reverse=True)[:k]
    return {"query": q, "patient_id": patient_id, "k": k, "results": results,
            "latency_ms": round((time.perf_counter() - t0) * 1000, 2),
            "index": "fact_embedding", "embedding": f"hashed-lexical-{DIM}d (local, no model download)"}
