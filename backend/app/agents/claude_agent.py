"""Claude medication review: a real LLM agent that sees the patient only through MedContext.

Claude gets three tools, all backed by the graph:
- get_patient_context: a cited context package for the domains it asks for
- search_patient_record: semantic search over the patient's facts
- record_decision: write its decision, citing only fact ids it was actually shown

The decision is stored exactly like a built-in agent's: it WATCHES the (patient, domain) scopes Claude
asked for and DEPENDS_ON the facts it cited, so a later change invalidates it the same way. Claude
reads through short queries; only the final write is a transaction, so a run of several seconds never
locks the graph for other requests.
"""
from __future__ import annotations

import json
import os
import time
from typing import Literal, Optional, TypedDict

from app.decisions.dependencies import create_decision, get_decision
from app.graph.repository import new_id, now_iso
from app.models.schemas import ContextRequest, DecisionCreate, Finding
from app.retrieval.context_builder import build_context
from app.retrieval.search import search as hybrid_search

MODEL = os.getenv("MEDCONTEXT_CLAUDE_MODEL", "claude-opus-5-5")
ALLOWED_DOMAINS = ["medications", "allergies", "conditions", "labs", "encounters", "care_plans", "documents"]
FACT_KEYS = ("id", "domain", "resource_type", "display", "code", "value", "unit", "status", "active",
             "effective_at", "source_system", "verification_status", "criticality")

SYSTEM = """You are a medication review agent working for a clinical team. You read a patient's documented \
record through MedContext tools and report documented, medication-related discrepancies for a clinician to review.

- You do not prescribe, change doses or give treatment orders. Flag what the record shows and who should look at it.
- Start with get_patient_context. Ask for the domains you need; medications, allergies and labs at minimum.
- Missing data is never a negative finding. If allergies are not documented, say the allergy check could not be \
completed; never write "no known allergies".
- Check, at least: documented allergies against active orders (including drug classes), renal function \
against renally cleared drugs, duplicate therapy, and clinically important interactions between active drugs.
- Every finding must cite the fact ids that support it. Use only ids returned by the tools.
- Severity: critical = a clinician should act before the next dose; warning = should be reviewed; info = context.
- Finish by calling record_decision exactly once. Keep the summary to two or three plain sentences."""


class Finding_(TypedDict):
    severity: Literal["info", "warning", "critical"]
    text: str
    evidence_ids: list[str]


class ClaudeAgentError(Exception):
    pass


def _compact(f: dict) -> dict:
    return {k: f.get(k) for k in FACT_KEYS if f.get(k) not in (None, "")}


class ClaudeMedicationAgent:
    agent_id = "claude_medication_review"
    name = "Claude medication review"
    description = (f"LLM agent ({MODEL}). Pulls cited context from MedContext through tools and records a decision "
                   "that is invalidated like any other.")
    include = ["medications", "allergies", "conditions", "labs"]
    task = "Review documented medication-related information"
    uses_llm = True

    def __init__(self, client=None) -> None:
        self._client = client

    @property
    def client(self):
        if self._client is None:
            import anthropic  # optional dependency: pip install "medcontext-backend[llm]"
            self._client = anthropic.Anthropic()
        return self._client

    def status(self) -> dict:
        """Whether a live run can work here: SDK installed and credentials resolvable."""
        try:
            import anthropic
        except ImportError:
            return {"available": False, "model": MODEL, "reason": 'Install the SDK: pip install "anthropic>=1"'}
        if self._client is not None:
            return {"available": True, "model": MODEL}
        try:
            c = anthropic.Anthropic()
            # The client resolves credentials lazily; no key, token or `ant auth login` profile leaves them empty.
            ok = bool(c.api_key or c.auth_token or c.credentials or c.auth_headers)
        except Exception:
            ok = False
        if not ok:
            return {"available": False, "model": MODEL,
                    "reason": "No Anthropic credentials. Run `ant auth login` or set ANTHROPIC_API_KEY."}
        return {"available": True, "model": MODEL}

    def run(self, graph, patient_id: str, *, depends_on_decisions: Optional[list[str]] = None,
            version: int = 1, lineage_id: Optional[str] = None) -> dict:
        from anthropic import beta_tool

        run_id = new_id("run")
        state: dict = {"pkg": None, "domains": [], "seen": set(), "decision": None, "trace": []}

        def log(tool: str, args: dict, result: str) -> str:
            state["trace"].append({"tool": tool, "args": args, "result_chars": len(result), "at": now_iso()})
            return result

        @beta_tool
        def get_patient_context(domains: list[str]) -> str:
            """Get the patient's current, cited clinical context from MedContext.

            Returns active facts (each with an id to cite), the domains that have no records, and any
            places where source systems disagree.

            Args:
                domains: Clinical domains to include. Any of: medications, allergies, conditions, labs,
                    encounters, care_plans, documents.
            """
            doms = [d for d in domains if d in ALLOWED_DOMAINS] or self.include
            state["domains"] = sorted(set(state["domains"]) | set(doms))
            pkg = build_context(graph, ContextRequest(patient_id=patient_id, agent_id=self.agent_id,
                                                      task=self.task, include=state["domains"]))
            state["pkg"] = pkg
            facts = [_compact(f) for f in pkg.model_dump()["facts"]]
            state["seen"].update(f["id"] for f in facts)
            body = {"patient": {k: (pkg.patient or {}).get(k) for k in ("id", "name", "birth_date", "gender")},
                    "graph_revision": pkg.graph_revision, "facts": facts,
                    "missing_information": pkg.missing_information, "conflicts": pkg.conflicts}
            return log("get_patient_context", {"domains": doms}, json.dumps(body, default=str))

        @beta_tool
        def search_patient_record(query: str) -> str:
            """Search this patient's record by meaning, e.g. "kidney function" or "blood thinner".

            Args:
                query: What to look for, in plain words.
            """
            res = hybrid_search(graph, query, patient_id=patient_id, k=8)
            hits = [{"id": h.get("id") or h.get("fact_id"), "display": h.get("display"), "domain": h.get("domain"),
                     "value": h.get("value"), "unit": h.get("unit"), "effective_at": h.get("effective_at"),
                     "score": h.get("score")} for h in res.get("results", [])]
            state["seen"].update(h["id"] for h in hits if h["id"])
            return log("search_patient_record", {"query": query}, json.dumps(hits, default=str))

        @beta_tool
        def record_decision(title: str, summary: str, findings: list[Finding_],
                            proposed_action: Optional[str] = None) -> str:
            """Record your medication review as a decision for clinician review. Call exactly once, at the end.

            Args:
                title: One line, e.g. "Medication review: 1 critical discrepancy".
                summary: Two or three plain sentences for the reviewing clinician.
                findings: Each finding with severity, text and the fact ids that support it.
                proposed_action: Who should review what next. Not a prescription.
            """
            if state["decision"]:
                return "A decision was already recorded for this run."
            if state["pkg"] is None:
                return "Call get_patient_context before recording a decision."
            unknown = sorted({e for f in findings for e in f["evidence_ids"]} - state["seen"])
            if unknown:
                return ("These evidence ids were not returned by any tool in this run, so they cannot be cited: "
                        f"{', '.join(unknown)}. Fix the citations and call record_decision again.")
            evidence = sorted({e for f in findings for e in f["evidence_ids"]})
            ctx = state["pkg"].model_dump()
            ctx["include"] = state["domains"]
            with graph.transaction():
                d = create_decision(
                    graph,
                    DecisionCreate(patient_id=patient_id, agent_id=self.agent_id, context_id=state["pkg"].context_id,
                                   title=title, summary=summary, findings=[Finding(**f) for f in findings],
                                   evidence_ids=evidence, watch_domains=state["domains"],
                                   depends_on_decisions=depends_on_decisions or [], requires_review=True,
                                   proposed_action=proposed_action),
                    context=ctx, run_id=run_id, version=version, lineage_id=lineage_id)
            state["decision"] = d
            return log("record_decision", {"title": title, "findings": len(findings)}, f"Recorded {d['id']}.")

        graph.run("""MERGE (a:Agent {id:$id}) SET a.name=$name, a.description=$desc, a.owner='medcontext-demo',
                     a.domains=$doms, a.builtin=true, a.model=$model""",
                  {"id": self.agent_id, "name": self.name, "desc": self.description, "doms": self.include,
                   "model": MODEL})
        t0 = time.perf_counter()
        runner = self.client.beta.messages.tool_runner(
            model=MODEL,
            max_tokens=16000,
            system=SYSTEM,
            tools=[get_patient_context, search_patient_record, record_decision],
            messages=[{"role": "user", "content": f"Review the documented medications for patient {patient_id}."}],
            thinking={"type": "adaptive"},
            output_config={"effort": "high"},
            # On a policy decline the API re-runs the request on a fallback model in the same call.
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            max_iterations=12,
        )
        final = runner.until_done()
        latency_ms = round((time.perf_counter() - t0) * 1000)
        if getattr(final, "stop_reason", None) == "refusal":
            raise ClaudeAgentError("Claude declined this request.")
        if not state["decision"]:
            raise ClaudeAgentError("Claude finished without recording a decision.")
        usage = getattr(final, "usage", None)
        graph.run("""MATCH (r:AgentRun {id:$id}) SET r.finished_at=$now, r.model=$model, r.latency_ms=$ms,
                     r.trace_json=$trace, r.input_tokens=$inp, r.output_tokens=$out""",
                  {"id": run_id, "now": now_iso(), "model": getattr(final, "model", MODEL), "ms": latency_ms,
                   "trace": json.dumps(state["trace"]), "inp": getattr(usage, "input_tokens", None),
                   "out": getattr(usage, "output_tokens", None)})
        return {"run_id": run_id, "context": state["pkg"].model_dump(),
                "decision": get_decision(graph, state["decision"]["id"]),
                "trace": state["trace"], "model": getattr(final, "model", MODEL), "latency_ms": latency_ms}
