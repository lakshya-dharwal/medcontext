"""Benchmarks that run against a fresh, isolated in-memory graph. Every number is measured."""
from __future__ import annotations

import statistics
import time

from app.agents.registry import AGENTS
from app.connectors.salesforce import SimulatedSalesforceConnector
from app.decisions.approval import ApprovalBlocked, approve
from app.decisions.dependencies import get_decision
from app.graph.client import GraphClient
from app.models.schemas import ContextRequest
from app.retrieval.context_builder import build_context
from app.services import fixtures
from app.services.seed import seed


def _scenario(sid):
    return next(s for s in fixtures.SCENARIOS if s["id"] == sid)


def scenario_payload(sc: dict) -> tuple[dict, str, str]:
    """(FHIR payload, source_system, extraction) for a demo scenario."""
    if sc.get("crm"):
        sf = SimulatedSalesforceConnector()
        return sf.normalize(sc["crm"]), sf.source_system, "simulated_connector"
    return ({"resourceType": "Bundle", "entry": [{"resource": r} for r in sc["resources"]]},
            sc["source_system"], "structured")


def apply_scenario(graph, sc: dict):
    from app.services.ingest import ingest_fhir
    payload, source_system, extraction = scenario_payload(sc)
    return ingest_fhir(graph, payload, source_system=source_system, extraction=extraction)


def run_eval(iterations: int = 40) -> dict:
    checks = []
    t_start = time.perf_counter()

    def check(name, passed, detail=""):
        checks.append({"name": name, "passed": bool(passed), "detail": detail})

    # 1. Invalidation precision/recall across scenarios
    tp = fp = fn = 0
    cases = [
        ("new-penicillin-allergy", {"med_maria", "dis_maria"}),
        ("late-egfr", {"med_maria", "dis_maria"}),
        ("warfarin-dose-change", {"med_robert"}),
        ("cardiology-rebooked", {"fu_james"}),
    ]
    for sid, expected in cases:
        g = GraphClient(":memory:")
        seed(g, run_agents=False)
        ids = {}
        m = AGENTS["medication_review"].run(g, "pt-maria")["decision"]["id"]; ids[m] = "med_maria"
        d = AGENTS["discharge_planning"].run(g, "pt-maria", depends_on_decisions=[m])["decision"]["id"]; ids[d] = "dis_maria"
        ids[AGENTS["follow_up"].run(g, "pt-james")["decision"]["id"]] = "fu_james"
        ids[AGENTS["medication_review"].run(g, "pt-robert")["decision"]["id"]] = "med_robert"
        ids[AGENTS["medication_review"].run(g, "pt-priya")["decision"]["id"]] = "med_priya"
        rep = apply_scenario(g, _scenario(sid))
        got = {ids[x] for x in rep.invalidated_decisions if x in ids}
        tp += len(got & expected); fp += len(got - expected); fn += len(expected - got)
        check(f"Invalidation: {sid}", got == expected,
              f"expected {sorted(expected)}, flagged {sorted(got)}")
        if sid == "new-penicillin-allergy":
            try:
                approve(g, m, reviewer="eval")
                check("Stale decision cannot be approved", False, "approval went through")
            except ApprovalBlocked as e:
                check("Stale decision cannot be approved", True, f"blocked: {e.reason}")
            from app.services.revalidate import revalidate
            new = revalidate(g, m)["decision"]
            crit = [f for f in new["findings"] if f["severity"] == "critical" and "penicillin" in f["text"].lower()]
            check("Re-run catches the new allergy conflict", bool(crit),
                  crit[0]["text"] if crit else "no critical allergy finding")
        g.close()
    precision = tp / (tp + fp) if tp + fp else 1.0
    recall = tp / (tp + fn) if tp + fn else 1.0

    # 2. Temporal correctness, missing data, identity, retrieval latency
    g = GraphClient(":memory:")
    seed(g, run_agents=False)
    before = "2026-12-08T09:59:00Z"
    apply_scenario(g, _scenario("late-egfr"))
    known_then = build_context(g, ContextRequest(patient_id="pt-maria", include=["labs"], known_at=before))
    known_now = build_context(g, ContextRequest(patient_id="pt-maria", include=["labs"]))
    egfr_then = [f for f in known_then.facts if f.get("code") == "33914-3"]
    egfr_now = [f for f in known_now.facts if f.get("code") == "33914-3"]
    check("Late-arriving lab hidden from past knowledge view",
          all(f["value"] != "27" for f in egfr_then) and any(f["value"] == "27" for f in egfr_now),
          f"known_at view: {[f['value'] for f in egfr_then]}, now: {[f['value'] for f in egfr_now]}")
    pre = build_context(g, ContextRequest(patient_id="pt-maria", include=["medications"], as_of="2026-11-15T00:00:00Z"))
    post = build_context(g, ContextRequest(patient_id="pt-maria", include=["medications"]))
    gl_pre = any("glipizide" in (f.get("display") or "") for f in pre.facts)
    gl_post = any("glipizide" in (f.get("display") or "") for f in post.facts)
    check("Discontinued medication: active as of Nov 15, not today", gl_pre and not gl_post,
          f"as_of Nov 15: {gl_pre}, today: {gl_post}")
    aisha = build_context(g, ContextRequest(patient_id="pt-aisha", include=["allergies", "medications"]))
    miss = [m for m in aisha.missing_information if m["domain"] == "allergies"]
    check("Missing allergies reported, not assumed absent", bool(miss) and miss[0]["required_for_safety"],
          miss[0]["note"] if miss else "")
    ab = AGENTS["medication_review"].run(g, "pt-aisha")["decision"]
    check("Agent flags undocumented allergy status", any("undocumented" in f["text"] for f in ab["findings"]),
          ab["title"])
    rev = g.run("MATCH (r:ReviewItem) RETURN r.payload AS p")
    tom = g.one("MATCH (f:ClinicalFact {source_resource_id:'crm-0008'}) RETURN f.patient_id AS pid")
    check("Similar-name CRM record not auto-merged", tom is None and any("Tom Reed" in r["p"] for r in rev),
          f"{len(rev)} identity review item(s)")
    priya = build_context(g, ContextRequest(patient_id="pt-priya", include=["medications", "allergies"]))
    check("NSAID allergy vs reported ibuprofen surfaced",
          any("ibuprofen" in f["text"].lower() for f in AGENTS["medication_review"].run(g, "pt-priya")["decision"]["findings"]),
          "")
    lat, ratios = [], []
    pids = ["pt-maria", "pt-james", "pt-priya", "pt-robert", "pt-aisha", "pt-thomas"]
    for i in range(iterations):
        pkg = build_context(g, ContextRequest(patient_id=pids[i % len(pids)], include=["medications", "allergies", "conditions", "labs"]))
        lat.append(pkg.retrieval_latency_ms)
        ratios.append(pkg.token_estimate / max(1, pkg.full_chart_token_estimate))
    g.close()
    lat.sort()
    return {
        "checks": checks,
        "passed": sum(c["passed"] for c in checks),
        "total": len(checks),
        "invalidation": {"precision": round(precision, 3), "recall": round(recall, 3), "tp": tp, "fp": fp, "fn": fn},
        "retrieval": {
            "iterations": iterations,
            "p50_ms": round(statistics.median(lat), 2),
            "p95_ms": round(lat[int(0.95 * (len(lat) - 1))], 2),
            "mean_context_vs_raw_chart": round(statistics.mean(ratios), 3),
            "latencies_ms": [round(x, 2) for x in lat],
        },
        "duration_ms": round((time.perf_counter() - t_start) * 1000, 1),
    }
