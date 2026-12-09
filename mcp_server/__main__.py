"""MedContext MCP server (stdio). Exposes the REST API as MCP tools for any MCP-capable agent.

Run:  MEDCONTEXT_URL=http://localhost:8000 python -m mcp_server
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "sdk", "python"))

from mcp.server.mcpserver import MCPServer  # noqa: E402

from medcontext import MedContext  # noqa: E402

mc = MedContext(os.getenv("MEDCONTEXT_URL", "http://localhost:8000"))
server = MCPServer("medcontext")


def _j(x) -> str:
    return json.dumps(x, indent=2, default=str)


@server.tool()
def get_patient_context(patient_id: str, task: str, include: list[str] | None = None, agent_id: str = "mcp_agent",
                        as_of: str | None = None, known_at: str | None = None) -> str:
    """Task-scoped, cited clinical context for one patient. include: medications, allergies, conditions, labs,
    encounters, care_plans, appointments, communications, referrals, procedures, documents."""
    return _j(mc.get_context(patient_id, task=task, include=include, agent_id=agent_id, as_of=as_of, known_at=known_at))


@server.tool()
def get_patient_timeline(patient_id: str) -> str:
    """Every version of every clinical fact plus change events, newest first."""
    return _j(mc.timeline(patient_id))


@server.tool()
def search_patient_records(query: str, patient_id: str | None = None, k: int = 8) -> str:
    """Search current clinical facts by meaning (e.g. "kidney function", "blood thinner"), optionally for
    one patient. Each hit lists its source and the agent decisions that rely on or watch it."""
    return _j(mc.search(query, patient_id=patient_id, k=k))


@server.tool()
def find_patient(query: str) -> str:
    """Find patients by name or MRN."""
    return _j([p for p in mc.patients() if query.lower() in f"{p['name']} {p['mrn']}".lower()])


@server.tool()
def query_graph(cypher: str, limit: int = 50) -> str:
    """Run a read-only Cypher query against the MedContext graph (writes are refused)."""
    return _j(mc.cypher(cypher, limit=limit))


@server.tool()
def get_previous_decisions(patient_id: str, agent_id: str | None = None) -> str:
    """Prior agent decisions for a patient, with status (PENDING_REVIEW, STALE, APPROVED, ...)."""
    return _j(mc.previous_decisions(patient_id, agent_id))


@server.tool()
def record_agent_decision(patient_id: str, agent_id: str, context_id: str, title: str, summary: str,
                          evidence_ids: list[str], proposed_action: str | None = None) -> str:
    """Record a decision. Its dependencies are tracked so it is flagged STALE if the patient's facts change."""
    return _j(mc.record_decision(patient_id=patient_id, agent_id=agent_id, context_id=context_id, title=title,
                                 summary=summary, evidence_ids=evidence_ids, proposed_action=proposed_action))


@server.tool()
def check_decision_freshness(decision_id: str) -> str:
    """Has anything the decision depends on changed since it was made?"""
    return _j(mc.check_freshness(decision_id))


@server.tool()
def get_source_evidence(fact_id: str) -> str:
    """The raw source record (e.g. the original FHIR resource) behind a clinical fact."""
    return _j(mc.source(fact_id))


if __name__ == "__main__":
    server.run()
