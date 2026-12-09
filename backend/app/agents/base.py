"""Demo agents are *consumers* of MedContext: they only see the world through the context API."""
from __future__ import annotations

from typing import Optional

from app.decisions.dependencies import create_decision
from app.graph.repository import new_id, now_iso
from app.models.schemas import ContextRequest, DecisionCreate, Finding
from app.retrieval.context_builder import build_context


class BaseAgent:
    agent_id: str = "base"
    name: str = "Base agent"
    description: str = ""
    include: list[str] = []
    task: str = ""

    def analyze(self, ctx: dict) -> tuple[str, str, list[Finding], list[str], bool, Optional[str]]:
        """Return (title, summary, findings, evidence_ids, abstained, proposed_action)."""
        raise NotImplementedError

    def run(self, graph, patient_id: str, *, depends_on_decisions: Optional[list[str]] = None,
            version: int = 1, lineage_id: Optional[str] = None) -> dict:
        run_id = new_id("run")
        # Snapshot, run, decision and its dependency edges commit as one Relate transaction.
        with graph.transaction():
            return self._run(graph, patient_id, run_id, depends_on_decisions, version, lineage_id)

    def _run(self, graph, patient_id, run_id, depends_on_decisions, version, lineage_id) -> dict:
        pkg = build_context(graph, ContextRequest(patient_id=patient_id, agent_id=self.agent_id,
                                                  task=self.task, include=self.include))
        ctx = pkg.model_dump()
        ctx["include"] = [s["domain"] for s in pkg.dependency_scopes]
        title, summary, findings, evidence, abstained, action = self.analyze(ctx)
        decision = create_decision(
            graph,
            DecisionCreate(patient_id=patient_id, agent_id=self.agent_id, context_id=pkg.context_id,
                           title=title, summary=summary, findings=findings, evidence_ids=evidence,
                           depends_on_decisions=depends_on_decisions or [], requires_review=True,
                           abstained=abstained, proposed_action=action),
            context=ctx, run_id=run_id, version=version, lineage_id=lineage_id,
        )
        graph.run("MATCH (r:AgentRun {id:$id}) SET r.finished_at=$now, r.fact_count=$n, r.latency_ms=$ms",
                  {"id": run_id, "now": now_iso(), "n": len(pkg.facts), "ms": pkg.retrieval_latency_ms})
        return {"run_id": run_id, "context": ctx, "decision": decision}


def facts_in(ctx: dict, domain: str, active_only: bool = True) -> list[dict]:
    return [f for f in ctx["facts"] if f["domain"] == domain and (f.get("active") or not active_only)]


def name(f: dict) -> str:
    return f.get("display") or f.get("code") or "unnamed"
