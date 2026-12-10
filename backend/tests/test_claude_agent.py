"""The Claude agent's tools and decision lifecycle, with a scripted stand-in for the model (no API calls)."""
import json
from types import SimpleNamespace

import pytest

from app.agents.registry import AGENTS

AGENT = "claude_medication_review"


class ScriptedRunner:
    """Plays the model: calls the agent's real tools in a fixed order, like a tool_runner would."""

    def __init__(self, tools, script):
        self.tools = {t.name: t for t in tools}
        self.script = script
        self.outputs = []

    def until_done(self):
        self.script(self)
        return SimpleNamespace(stop_reason="end_turn", model="claude-opus-5-5",
                               usage=SimpleNamespace(input_tokens=1200, output_tokens=300))

    def call(self, name, **args):
        out = self.tools[name].call(args)
        self.outputs.append(out)
        return out


class FakeClient:
    def __init__(self, script):
        self.script = script
        self.kwargs = None
        self.beta = SimpleNamespace(messages=SimpleNamespace(tool_runner=self._runner))

    def _runner(self, **kwargs):
        self.kwargs = kwargs
        return ScriptedRunner(kwargs["tools"], self.script)


def review(r):
    ctx = json.loads(r.call("get_patient_context", domains=["medications", "allergies", "labs"]))
    allergy = next((f for f in ctx["facts"] if f["domain"] == "allergies"), None)
    amox = next(f for f in ctx["facts"] if "amoxicillin" in (f.get("display") or "").lower())
    # A made-up citation is refused, and the model gets to fix it.
    refused = r.call("record_decision", title="x", summary="x",
                     findings=[{"severity": "info", "text": "x", "evidence_ids": ["fact_made_up"]}])
    assert "cannot be cited" in refused
    if allergy:
        findings = [{"severity": "critical", "text": f"{allergy['display']} overlaps with {amox['display']}.",
                     "evidence_ids": [allergy["id"], amox["id"]]}]
        title = "Medication review: 1 critical discrepancy"
    else:
        findings = [{"severity": "warning", "text": "Allergy status is undocumented; cross-check not possible.",
                     "evidence_ids": [amox["id"]]}]
        title = "Medication review: allergy check incomplete"
    r.call("record_decision", title=title, summary="Reviewed documented medications.", findings=findings,
           proposed_action="Route to pharmacist for review.")


@pytest.fixture()
def fake(monkeypatch):
    c = FakeClient(review)
    monkeypatch.setattr(AGENTS[AGENT], "_client", c)
    return c


def test_status_and_request_settings(client, fake):
    assert client.get("/v1/agents/claude/status").json()["available"] is True
    run = client.post("/v1/agents/run", json={"agent_id": AGENT, "patient_id": "pt-maria"}).json()
    kw = fake.kwargs
    assert kw["model"] == "claude-opus-5-5" and kw["thinking"] == {"type": "adaptive"}
    assert kw["fallbacks"] == "default" and "server-side-fallback-2026-07-01" in kw["betas"]
    d = run["decision"]
    assert d["agent_id"] == AGENT and d["status"] == "PENDING_REVIEW"
    assert set(d["watch_domains"]) == {"medications", "allergies", "labs"}
    trace = client.get(f"/v1/runs/{run['run_id']}").json()
    assert [t["tool"] for t in trace["trace"]] == ["get_patient_context", "record_decision"]
    assert trace["model"] == "claude-opus-5-5"


def test_claude_decision_is_invalidated_and_rerun(client, fake):
    d = client.post("/v1/agents/run", json={"agent_id": AGENT, "patient_id": "pt-maria"}).json()["decision"]
    # Its context had zero allergy records; the allergy scope still catches the new one.
    rep = client.post("/v1/demo/scenarios/new-penicillin-allergy/apply").json()
    assert d["id"] in rep["invalidated_decisions"]
    assert client.post(f"/v1/decisions/{d['id']}/approve", json={"reviewer": "t"}).status_code == 409
    new = client.post(f"/v1/decisions/{d['id']}/revalidate").json()["decision"]
    assert new["version"] == 2 and new["supersedes"] == d["id"]
    assert any(f["severity"] == "critical" and "Penicillin" in f["text"] for f in new["findings"])


def test_what_if_does_not_call_the_model(client, fake):
    client.post("/v1/agents/run", json={"agent_id": AGENT, "patient_id": "pt-maria"})
    calls = []
    fake.script = lambda r: calls.append(1)
    body = client.post("/v1/what-if", json={"scenario_id": "new-penicillin-allergy"}).json()
    claude = next(i for i in body["invalidated"] if i["agent_id"] == AGENT)
    assert claude["after"] is None and "LLM agent" in claude["after_error"] and not calls


def test_unavailable_without_credentials(client, monkeypatch):
    monkeypatch.setattr(AGENTS[AGENT], "_client", None)
    monkeypatch.setattr(type(AGENTS[AGENT]), "status",
                        lambda self: {"available": False, "model": "claude-opus-5-5", "reason": "no creds"})
    r = client.post("/v1/agents/run", json={"agent_id": AGENT, "patient_id": "pt-maria"})
    assert r.status_code == 503 and r.json()["detail"] == "no creds"
