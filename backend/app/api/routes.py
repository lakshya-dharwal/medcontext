"""REST API: /v1/*"""
from __future__ import annotations

import statistics
from typing import Optional

from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.responses import JSONResponse

from app.agents.claude_agent import ClaudeAgentError
from app.agents.registry import AGENTS
from app.connectors.fhir_connector import SyntheticFHIRConnector
from app.connectors.salesforce import SimulatedSalesforceConnector
from app.decisions.approval import ApprovalBlocked, approve, reject
from app.decisions.dependencies import create_decision, get_decision, list_decisions
from app.decisions.invalidation import freshness
from app.graph.repository import Repository
from app.memory.temporal import timeline as patient_timeline
from app.models.schemas import (AgentRegister, AgentRunRequest, ApprovalRequest, ContextRequest, DecisionCreate,
                                RejectRequest)
from app.retrieval.context_builder import METRICS, build_context, context_by_id
from app.retrieval.search import search as hybrid_search
from app.services import fixtures
from app.services.cypher import QueryRejected, run_readonly
from app.services.evaluation import apply_scenario, run_eval, scenario_payload
from app.services.graph_view import patient_graph
from app.services.ingest import ingest_fhir
from app.services.revalidate import CannotRevalidate, revalidate
from app.services.seed import seed
from app.services.whatif import preview as whatif_preview

router = APIRouter(prefix="/v1")


def G(request: Request):
    return request.app.state.graph


@router.get("/health")
def health(request: Request):
    g = G(request)
    return {"ok": True, "graph": "relate", "graph_path": g.path, "revision": Repository(g).revision(),
            "last_bookmark": g.last_bookmark, "transactions": {"committed": g.commits, "rolled_back": g.rollbacks}}


# ---- graph: read-only Cypher + hybrid search -----------------------------------------
@router.post("/graph/query")
def graph_query(request: Request, body: dict = Body(...)):
    """Run a read-only Cypher query. Relate classifies it first; anything that writes is refused."""
    try:
        return run_readonly(G(request), body.get("query", ""), body.get("params") or {}, body.get("limit", 100))
    except QueryRejected as e:
        return JSONResponse(status_code=400, content={"error": e.reason, "query_type": e.query_type})


@router.get("/search")
def search(request: Request, q: str, patient_id: Optional[str] = None, k: int = 8):
    """Vector search over current clinical facts (Relate vector index), expanded through the graph
    to each fact's source record and to the agent decisions that rely on or watch it."""
    return hybrid_search(G(request), q, patient_id=patient_id, k=k)


# ---- ingestion ---------------------------------------------------------------------
@router.post("/ingest/fhir")
def ingest(request: Request, payload: dict = Body(...), source_system: str = "synthetic_fhir"):
    return ingest_fhir(G(request), payload, source_system=source_system)


@router.post("/ingest/documents")
def ingest_document(request: Request, body: dict = Body(...)):
    """Store a clinical document as a DocumentReference. Extraction of candidate facts from free text
    is not run here; documents are stored as unverified narrative so they never masquerade as structured data."""
    res = {"resourceType": "DocumentReference", "id": body.get("id") or f"doc-{abs(hash(body.get('text',''))) % 10**8}",
           "status": "current", "subject": {"reference": f"Patient/{body['patient_id']}"},
           "type": {"text": body.get("title", "Clinical note")}, "date": body.get("date"),
           "description": (body.get("text") or "")[:2000]}
    return ingest_fhir(G(request), res, source_system=body.get("source_system", "documents"),
                       extraction="unverified_document")


# ---- patients ----------------------------------------------------------------------
@router.get("/patients")
def patients(request: Request, q: Optional[str] = None):
    return Repository(G(request)).list_patients(q)


@router.get("/patients/{pid}")
def patient(request: Request, pid: str):
    g = G(request)
    p = Repository(g).get_patient(pid)
    if not p:
        raise HTTPException(404, "patient not found")
    pkg = build_context(g, ContextRequest(patient_id=pid, agent_id="dashboard", task="Patient workspace",
                                          include=["conditions", "medications", "allergies", "labs", "encounters",
                                                   "care_plans", "appointments", "communications", "referrals",
                                                   "procedures", "documents"]))
    return {"patient": p, "context": pkg, "decisions": list_decisions(g, patient_id=pid)}


@router.get("/patients/{pid}/graph")
def graph(request: Request, pid: str, history: bool = False):
    return patient_graph(G(request), pid, include_history=history)


@router.get("/patients/{pid}/timeline")
def timeline(request: Request, pid: str):
    g = G(request)
    return {"facts": patient_timeline(g, pid), "changes": Repository(g).change_events(pid)}


@router.get("/facts/{fact_id}/source")
def fact_source(request: Request, fact_id: str):
    src = Repository(G(request)).source_record(fact_id)
    if not src:
        raise HTTPException(404, "fact not found")
    return src


# ---- context -----------------------------------------------------------------------
@router.post("/context/retrieve")
def retrieve(request: Request, req: ContextRequest):
    try:
        return build_context(G(request), req)
    except KeyError:
        raise HTTPException(404, "patient not found")


@router.get("/context/{ctx_id}")
def get_context(request: Request, ctx_id: str):
    c = context_by_id(G(request), ctx_id)
    if not c:
        raise HTTPException(404, "context not found")
    return c


# ---- agents ------------------------------------------------------------------------
@router.get("/agents")
def agents(request: Request):
    rows = G(request).run(
        """MATCH (a:Agent) OPTIONAL MATCH (a)-[:EXECUTED]->(r:AgentRun)
           RETURN a.id AS id, a.name AS name, a.description AS description, a.owner AS owner,
                  a.domains AS domains, a.builtin AS builtin, count(r) AS runs ORDER BY a.builtin DESC, a.name""")
    return rows


@router.post("/agents/register")
def register_agent(request: Request, body: AgentRegister):
    G(request).run("""MERGE (a:Agent {id:$id}) SET a.name=$name, a.description=$d, a.owner=$o, a.domains=$doms,
                      a.builtin=false""", {"id": body.agent_id, "name": body.name, "d": body.description,
                                            "o": body.owner, "doms": body.domains})
    return {"ok": True, "agent_id": body.agent_id}


@router.post("/agents/run")
def run_agent(request: Request, body: AgentRunRequest):
    agent = AGENTS.get(body.agent_id)
    if not agent:
        raise HTTPException(404, f"unknown demo agent {body.agent_id}")
    if getattr(agent, "uses_llm", False):
        st = agent.status()
        if not st["available"]:
            raise HTTPException(503, st["reason"])
        try:
            return agent.run(G(request), body.patient_id, depends_on_decisions=body.depends_on_decisions)
        except ClaudeAgentError as e:
            raise HTTPException(502, str(e))
    return agent.run(G(request), body.patient_id, depends_on_decisions=body.depends_on_decisions)


@router.get("/agents/claude/status")
def claude_status():
    return AGENTS["claude_medication_review"].status()


@router.get("/runs/{run_id}")
def agent_run(request: Request, run_id: str):
    """One agent run, including an LLM agent's tool-call trace."""
    r = G(request).one("""MATCH (r:AgentRun {id:$id}) RETURN r.id AS id, r.agent_id AS agent_id,
                          r.patient_id AS patient_id, r.started_at AS started_at, r.finished_at AS finished_at,
                          r.model AS model, r.latency_ms AS latency_ms, r.trace_json AS trace_json,
                          r.input_tokens AS input_tokens, r.output_tokens AS output_tokens""", {"id": run_id})
    if not r:
        raise HTTPException(404, "run not found")
    import json as _json
    r["trace"] = _json.loads(r.pop("trace_json") or "[]")
    return r


@router.get("/agents/{agent_id}/memory")
def agent_memory(request: Request, agent_id: str, patient_id: Optional[str] = None):
    g = G(request)
    runs = g.run("""MATCH (a:Agent {id:$a})-[:EXECUTED]->(r:AgentRun)
                    WHERE $pid IS NULL OR r.patient_id = $pid
                    OPTIONAL MATCH (r)-[:PRODUCED]->(d:Decision)
                    RETURN r.id AS run_id, r.patient_id AS patient_id, r.started_at AS started_at,
                           r.context_id AS context_id, r.fact_count AS fact_count, d.id AS decision_id,
                           d.title AS decision_title, d.status AS decision_status
                    ORDER BY r.started_at DESC LIMIT 50""", {"a": agent_id, "pid": patient_id})
    return {"episodic": runs, "decisions": list_decisions(g, agent_id=agent_id, patient_id=patient_id)}


# ---- decisions ---------------------------------------------------------------------
@router.get("/decisions")
def decisions(request: Request, patient_id: Optional[str] = None, status: Optional[str] = None,
              agent_id: Optional[str] = None):
    return list_decisions(G(request), patient_id=patient_id, status=status, agent_id=agent_id)


@router.post("/decisions")
def record_decision(request: Request, body: DecisionCreate):
    g = G(request)
    ctx = context_by_id(g, body.context_id)
    if not ctx:
        raise HTTPException(400, "unknown context_id: retrieve context first so dependencies can be tracked")
    return create_decision(g, body, context={"graph_revision": ctx["graph_revision"], "include": ctx["include"]})


@router.get("/decisions/{did}")
def decision(request: Request, did: str):
    g = G(request)
    d = get_decision(g, did)
    if not d:
        raise HTTPException(404, "decision not found")
    d["freshness"] = freshness(g, d)
    d["context"] = context_by_id(g, d["context_id"])
    return d


@router.get("/decisions/{did}/freshness")
def decision_freshness(request: Request, did: str):
    g = G(request)
    d = get_decision(g, did)
    if not d:
        raise HTTPException(404, "decision not found")
    return freshness(g, d)


@router.post("/decisions/{did}/approve")
def approve_decision(request: Request, did: str, body: ApprovalRequest = Body(default_factory=ApprovalRequest)):
    try:
        return approve(G(request), did, reviewer=body.reviewer, expected_version=body.expected_version, note=body.note)
    except ApprovalBlocked as e:
        return JSONResponse(status_code=409, content={"blocked": True, "reason": e.reason, "detail": e.detail})


@router.post("/decisions/{did}/reject")
def reject_decision(request: Request, did: str, body: RejectRequest = Body(default_factory=RejectRequest)):
    try:
        return reject(G(request), did, reviewer=body.reviewer, note=body.note)
    except ApprovalBlocked as e:
        return JSONResponse(status_code=409, content={"blocked": True, "reason": e.reason, "detail": e.detail})


@router.post("/decisions/{did}/revalidate")
def revalidate_decision(request: Request, did: str):
    d = get_decision(G(request), did)
    agent = AGENTS.get(d["agent_id"]) if d else None
    if agent is not None and getattr(agent, "uses_llm", False):
        st = agent.status()
        if not st["available"]:
            raise HTTPException(503, st["reason"])
    try:
        return revalidate(G(request), did)
    except CannotRevalidate as e:
        raise HTTPException(409, str(e))
    except ClaudeAgentError as e:
        raise HTTPException(502, str(e))


# ---- events, integrations, demo, metrics -------------------------------------------
@router.get("/events")
def events(request: Request, patient_id: Optional[str] = None, since_revision: int = 0):
    return Repository(G(request)).change_events(patient_id, since_revision)


@router.get("/review-items")
def review_items(request: Request):
    return Repository(G(request)).review_items()


@router.get("/integrations")
def integrations(request: Request):
    g = G(request)
    counts = {r["s"]: r["c"] for r in g.run(
        "MATCH (f:ClinicalFact) WHERE f.superseded_at IS NULL RETURN f.source_system AS s, count(f) AS c")}
    out = []
    for c in (SyntheticFHIRConnector(), SimulatedSalesforceConnector()):
        out.append({"source_system": c.source_system, "label": c.label, "simulated": c.simulated,
                    "health": c.health_check(), "facts": counts.get(c.source_system, 0)})
    out.append({"source_system": "rest_api", "label": "REST API /v1", "simulated": False,
                "health": {"ok": True, "mode": "live"}, "facts": counts.get("documents", 0)})
    out.append({"source_system": "mcp", "label": "MCP server", "simulated": False,
                "health": {"ok": True, "mode": "stdio", "detail": "python -m mcp_server (see mcp_server/)"}, "facts": 0})
    return out


@router.post("/integrations/salesforce/sync")
def salesforce_sync(request: Request):
    sf = SimulatedSalesforceConnector()
    return ingest_fhir(G(request), sf.normalize(sf.fetch_records()), source_system=sf.source_system,
                       use_meta_time=True, extraction="simulated_connector")


@router.get("/demo/scenarios")
def scenarios():
    return [{k: v for k, v in s.items() if k not in ("resources", "crm")} for s in fixtures.SCENARIOS]


@router.post("/demo/scenarios/{sid}/apply")
def apply(request: Request, sid: str):
    sc = next((s for s in fixtures.SCENARIOS if s["id"] == sid), None)
    if not sc:
        raise HTTPException(404, "unknown scenario")
    return apply_scenario(G(request), sc)


@router.post("/what-if")
def what_if(request: Request, body: dict = Body(...)):
    """Preview a record's impact without saving it.

    Body: {"scenario_id": "..."} or {"resources": [FHIR resources], "source_system": "..."}.
    Runs the real ingest + invalidation + agent re-runs in a Relate transaction, then rolls it back.
    """
    if body.get("scenario_id"):
        sc = next((s for s in fixtures.SCENARIOS if s["id"] == body["scenario_id"]), None)
        if not sc:
            raise HTTPException(404, "unknown scenario")
        payload, source_system, extraction = scenario_payload(sc)
    elif body.get("resources"):
        payload = {"resourceType": "Bundle", "entry": [{"resource": r} for r in body["resources"]]}
        source_system, extraction = body.get("source_system") or "synthetic_fhir", "structured"
    else:
        raise HTTPException(422, "provide scenario_id or resources")
    return whatif_preview(G(request), payload, source_system=source_system, extraction=extraction,
                          rerun=body.get("rerun", True))


@router.post("/demo/reset")
def reset(request: Request):
    return seed(G(request))


@router.get("/metrics")
def metrics(request: Request):
    g = G(request)
    counts = {r["l"]: r["c"] for r in g.run("MATCH (n) UNWIND labels(n) AS l RETURN l, count(*) AS c")}
    rels = g.one("MATCH ()-[r]->() RETURN count(r) AS c")["c"]
    status = {r["s"]: r["c"] for r in g.run("MATCH (d:Decision) RETURN d.status AS s, count(d) AS c")}
    lat = sorted(METRICS.latencies)
    toks = METRICS.tokens
    return {
        "nodes": counts, "relationships": rels, "revision": Repository(g).revision(),
        "decisions_by_status": status,
        "graph_queries": g.query_count,
        "transactions": {"committed": g.commits, "rolled_back": g.rollbacks, "last_bookmark": g.last_bookmark},
        "graph_query_ms_avg": round(g.query_ms_total / max(1, g.query_count), 3),
        "context_retrievals": len(lat),
        "context_p50_ms": round(statistics.median(lat), 2) if lat else None,
        "context_p95_ms": round(lat[int(0.95 * (len(lat) - 1))], 2) if lat else None,
        "context_token_ratio": round(sum(t for t, _ in toks) / max(1, sum(f for _, f in toks)), 3) if toks else None,
        "recent_latencies_ms": METRICS.latencies[-60:],
    }


@router.post("/eval/run")
def evaluation(iterations: int = 40):
    return run_eval(iterations)
