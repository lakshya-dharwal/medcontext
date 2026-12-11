"""MedContext API entrypoint: uvicorn app.main:app --reload"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router
from app.config import settings
from app.graph.client import GraphClient
from app.graph.repository import Repository
from app.graph.schema import apply_schema
from app.services.seed import seed

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("medcontext")


@asynccontextmanager
async def lifespan(app: FastAPI):
    graph = GraphClient(settings.graph_path)
    apply_schema(graph)
    empty = not graph.one("MATCH (p:Patient) RETURN p.id AS id LIMIT 1")
    if settings.seed_on_start and (empty or settings.graph_path == ":memory:"):
        result = seed(graph)
        log.info("seeded demo graph: %s decisions", len(result["decisions"]))
    # Agents added after a store was built (e.g. the Claude agent) are registered once; no write if present.
    from app.agents.registry import AGENTS, register_builtin_agents
    known = {r["id"] for r in graph.run("MATCH (a:Agent) RETURN a.id AS id")}
    if set(AGENTS) - known:
        register_builtin_agents(graph)
    log.info("graph ready at %s (revision %s)", settings.graph_path, Repository(graph).revision())
    app.state.graph = graph
    yield
    graph.close()


app = FastAPI(title="MedContext", version="0.1.0",
              description="Graph-native clinical context and memory engine for healthcare AI agents",
              lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins), allow_methods=["*"], allow_headers=["*"])
app.include_router(router)


@app.get("/")
def root():
    return {"name": "MedContext", "docs": "/docs", "api": "/v1"}
