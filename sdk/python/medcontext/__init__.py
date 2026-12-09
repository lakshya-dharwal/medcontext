"""Thin Python client for the MedContext REST API."""
from __future__ import annotations

from typing import Any, Optional

import httpx

__all__ = ["MedContext", "Context", "ApprovalBlocked"]


class ApprovalBlocked(Exception):
    def __init__(self, body: dict) -> None:
        super().__init__(body.get("reason"))
        self.reason = body.get("reason")
        self.detail = body.get("detail")


class Context(dict):
    """A context package. Dict access works; common fields are also attributes."""

    @property
    def context_id(self) -> str:
        return self["context_id"]

    @property
    def id(self) -> str:
        return self["context_id"]

    @property
    def facts(self) -> list[dict]:
        return self["facts"]

    @property
    def fact_ids(self) -> list[str]:
        return [f["id"] for f in self["facts"]]

    @property
    def missing_information(self) -> list[dict]:
        return self["missing_information"]


class MedContext:
    def __init__(self, base_url: str = "http://localhost:8000", api_key: Optional[str] = None, timeout: float = 30) -> None:
        headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
        self._http = httpx.Client(base_url=base_url.rstrip("/"), headers=headers, timeout=timeout)

    def _req(self, method: str, path: str, **kw) -> Any:
        r = self._http.request(method, path, **kw)
        if r.status_code == 409 and "approve" in path:
            raise ApprovalBlocked(r.json())
        r.raise_for_status()
        return r.json()

    # context
    def get_context(self, patient_id: str, task: str = "General context", include: Optional[list[str]] = None,
                    agent_id: str = "sdk", as_of: Optional[str] = None, known_at: Optional[str] = None) -> Context:
        body = {"patient_id": patient_id, "task": task, "agent_id": agent_id, "as_of": as_of, "known_at": known_at}
        if include:
            body["include"] = include
        return Context(self._req("POST", "/v1/context/retrieve", json=body))

    # decisions
    def record_decision(self, *, patient_id: str, agent_id: str, context_id: str, title: str, summary: str = "",
                        output: Optional[str] = None, evidence_ids: Optional[list[str]] = None,
                        findings: Optional[list[dict]] = None, depends_on_decisions: Optional[list[str]] = None,
                        watch_domains: Optional[list[str]] = None, proposed_action: Optional[str] = None) -> dict:
        return self._req("POST", "/v1/decisions", json={
            "patient_id": patient_id, "agent_id": agent_id, "context_id": context_id, "title": title,
            "summary": summary or output or "", "evidence_ids": evidence_ids or [], "findings": findings or [],
            "depends_on_decisions": depends_on_decisions or [], "watch_domains": watch_domains,
            "proposed_action": proposed_action})

    def get_decision(self, decision_id: str) -> dict:
        return self._req("GET", f"/v1/decisions/{decision_id}")

    def check_freshness(self, decision_id: str) -> dict:
        return self._req("GET", f"/v1/decisions/{decision_id}/freshness")

    def approve(self, decision_id: str, reviewer: str, expected_version: Optional[int] = None) -> dict:
        return self._req("POST", f"/v1/decisions/{decision_id}/approve",
                         json={"reviewer": reviewer, "expected_version": expected_version})

    def previous_decisions(self, patient_id: str, agent_id: Optional[str] = None) -> list[dict]:
        params = {"patient_id": patient_id, **({"agent_id": agent_id} if agent_id else {})}
        return self._req("GET", "/v1/decisions", params=params)

    # patients, ingest, agents
    def search(self, query: str, patient_id: Optional[str] = None, k: int = 8) -> dict:
        """Vector search over current facts, with the decisions that rely on or watch each hit."""
        params = {"q": query, "k": k}
        if patient_id:
            params["patient_id"] = patient_id
        return self._req("GET", "/v1/search", params=params)

    def cypher(self, query: str, params: Optional[dict] = None, limit: int = 100) -> dict:
        """Run a read-only Cypher query against the graph."""
        return self._req("POST", "/v1/graph/query", json={"query": query, "params": params or {}, "limit": limit})

    def patients(self) -> list[dict]:
        return self._req("GET", "/v1/patients")

    def timeline(self, patient_id: str) -> dict:
        return self._req("GET", f"/v1/patients/{patient_id}/timeline")

    def source(self, fact_id: str) -> dict:
        return self._req("GET", f"/v1/facts/{fact_id}/source")

    def ingest_fhir(self, bundle: dict, source_system: str = "synthetic_fhir") -> dict:
        return self._req("POST", "/v1/ingest/fhir", params={"source_system": source_system}, json=bundle)

    def register_agent(self, agent_id: str, name: str, description: str = "", domains: Optional[list[str]] = None) -> dict:
        return self._req("POST", "/v1/agents/register",
                         json={"agent_id": agent_id, "name": name, "description": description, "domains": domains or []})
