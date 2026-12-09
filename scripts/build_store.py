"""Rebuild the committed demo store at data/medcontext.relate from the synthetic fixtures.

    backend/.venv/bin/python scripts/build_store.py

Stop the API first: Relate allows one writer per store.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.graph.client import GraphClient  # noqa: E402
from app.graph.repository import Repository  # noqa: E402
from app.services.seed import seed  # noqa: E402

STORE = ROOT / "data" / "medcontext.relate"


def main() -> None:
    if STORE.exists():
        shutil.rmtree(STORE)
    graph = GraphClient(str(STORE))
    result = seed(graph)
    counts = graph.run("MATCH (n) RETURN count(n) AS nodes")[0]["nodes"], \
        graph.run("MATCH ()-[r]->() RETURN count(r) AS rels")[0]["rels"]
    print(f"store: {STORE.relative_to(ROOT)}")
    print(f"nodes: {counts[0]}  relationships: {counts[1]}  decisions: {len(result['decisions'])}  "
          f"revision: {Repository(graph).revision()}")
    graph.close()


if __name__ == "__main__":
    main()
