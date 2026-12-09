"""Thin, serialized wrapper around an embedded Relate graph database.

Relate connections are thread-affine (DB-API threadsafety 1): a connection may only be used
from the thread that opened it. FastAPI serves sync routes from a thread pool, so the client
owns one dedicated worker thread that opens the connection and executes every query.
A caller-side re-entrant lock additionally serializes multi-query sequences, which the
decision engine relies on to make "check freshness, then approve" atomic.
"""
from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import relate


class GraphClient:
    def __init__(self, path: str = ":memory:") -> None:
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="relate")
        self._conn = self._pool.submit(relate.connect, path).result()
        self._worker = self._pool.submit(threading.get_ident).result()
        self._lock = threading.RLock()
        self._closed = False
        threading._register_atexit(self.close)  # before executor workers are joined
        self.query_count = 0
        self.query_ms_total = 0.0

    def run(self, query: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        with self._lock:
            t0 = time.perf_counter()
            rows = self._exec(lambda: self._conn.execute(query, params or {}).fetchall())
            self.query_ms_total += (time.perf_counter() - t0) * 1000
            self.query_count += 1
            return [dict(r) for r in rows]

    def _exec(self, fn):
        if threading.get_ident() == self._worker:
            return fn()
        return self._pool.submit(fn).result()

    def one(self, query: str, params: dict[str, Any] | None = None) -> dict[str, Any] | None:
        rows = self.run(query, params)
        return rows[0] if rows else None

    @contextmanager
    def serialized(self) -> Iterator["GraphClient"]:
        """Hold the lock across several queries (read-check-write sequences)."""
        with self._lock:
            yield self

    def reset(self) -> None:
        self.run("MATCH (n) DETACH DELETE n")

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        with self._lock:
            self._exec(self._conn.close)
            self._pool.shutdown(wait=True)
