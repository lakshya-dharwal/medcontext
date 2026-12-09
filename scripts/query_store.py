"""Run read-only Cypher against the committed Relate store, no server needed.

    backend/.venv/bin/python scripts/query_store.py                 # summary + example queries
    backend/.venv/bin/python scripts/query_store.py "MATCH (p:Patient) RETURN p.id, p.name"

Opens the store read-only (relate.connect(..., read_only=True)), so it works while the API is running
and can never modify the graph. It reads the store as last committed to disk.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import relate

STORE = Path(__file__).resolve().parents[1] / "data" / "medcontext.relate"

EXAMPLES = {
    "Node counts by label": "MATCH (n) UNWIND labels(n) AS label RETURN label, count(*) AS n ORDER BY n DESC",
    "Decisions and what they watch":
        "MATCH (d:Decision)-[:WATCHES]->(s:DependencyScope) "
        "RETURN d.id AS decision, d.agent_id AS agent, d.status AS status, collect(s.domain) AS watches",
    "Maria's active medication orders with provenance":
        "MATCH (p:Patient {id:'pt-maria'})-[:HAS_MEDICATION_ORDER]->(m:MedicationOrder) "
        "WHERE m.superseded_at IS NULL "
        "OPTIONAL MATCH (m)-[:DERIVED_FROM]->(src:SourceRecord) "
        "RETURN m.display AS medication, m.status AS status, m.valid_from AS since, src.source_system AS source",
    "Decision chain (discharge depends on medication review)":
        "MATCH (a:Decision)-[:DEPENDS_ON_DECISION]->(b:Decision) RETURN a.agent_id AS downstream, b.agent_id AS upstream",
    "Indexes, including the vector index over fact embeddings":
        "SHOW INDEXES YIELD name, type, labelsOrTypes, properties RETURN name, type, labelsOrTypes, properties",
}


def run(conn, query: str) -> list[dict]:
    return [dict(r) for r in conn.execute(query).fetchall()]


def main() -> None:
    if not STORE.exists():
        sys.exit(f"No store at {STORE}. Build it with: backend/.venv/bin/python scripts/build_store.py")
    conn = relate.connect(str(STORE), read_only=True)
    try:
        if len(sys.argv) > 1:
            print(json.dumps(run(conn, sys.argv[1]), indent=2, default=str))
            return
        print(f"Relate store: {STORE}\n")
        for title, q in EXAMPLES.items():
            print(f"-- {title}\n{q}")
            for row in run(conn, q):
                print("  ", json.dumps(row, default=str))
            print()
    finally:
        conn.close()


if __name__ == "__main__":
    main()
