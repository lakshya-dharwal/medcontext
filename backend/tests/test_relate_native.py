"""Relate-native features: transactions, vector search, read-only Cypher."""
import threading

import pytest

from app.decisions.approval import ApprovalBlocked, approve
from app.services.fixtures import SCENARIOS
from app.services.ingest import ingest_fhir


def _graph(client):
    return client.app.state.graph


def _dec(client, agent, pid):
    return [d for d in client.get("/v1/decisions", params={"patient_id": pid, "agent_id": agent}).json()
            if d["status"] != "SUPERSEDED"][0]


def _bundle(sc):
    return {"resourceType": "Bundle", "entry": [{"resource": r} for r in sc["resources"]]}


def _count(g, q):
    return g.run(q)[0]["n"]


def test_failed_ingest_rolls_back_everything(client, monkeypatch):
    g = _graph(client)
    facts, rev = _count(g, "MATCH (f:ClinicalFact) RETURN count(f) AS n"), client.get("/v1/health").json()["revision"]
    sc = next(s for s in SCENARIOS if s["id"] == "new-penicillin-allergy")

    def boom(*a, **k):
        raise RuntimeError("invalidation failed mid-ingest")

    monkeypatch.setattr("app.services.ingest.invalidate_for_change", boom)
    with pytest.raises(RuntimeError):
        ingest_fhir(g, _bundle(sc), source_system=sc["source_system"])
    # Nothing from the half-finished ingest survives: no fact, no revision bump, no change event.
    assert _count(g, "MATCH (f:ClinicalFact) RETURN count(f) AS n") == facts
    assert client.get("/v1/health").json()["revision"] == rev
    assert _count(g, "MATCH (e:ChangeEvent) RETURN count(e) AS n") == 0
    assert g.rollbacks >= 1


def test_ingest_reports_commit_bookmark(client):
    sc = next(s for s in SCENARIOS if s["id"] == "warfarin-dose-change")
    rep = client.post("/v1/ingest/fhir", json=_bundle(sc), params={"source_system": sc["source_system"]}).json()
    assert rep["bookmark"].startswith("relate:")
    assert client.get("/v1/health").json()["last_bookmark"] == rep["bookmark"]


def test_blocked_approval_still_persists_stale(client, monkeypatch):
    g = _graph(client)
    med = _dec(client, "medication_review", "pt-maria")
    sc = next(s for s in SCENARIOS if s["id"] == "new-penicillin-allergy")
    # Record the change event but skip invalidation, so only the approval-time freshness check
    # can catch it. That check marks the decision STALE and raises; the STALE mark must commit.
    monkeypatch.setattr("app.services.ingest.invalidate_for_change", lambda *a, **k: [])
    ingest_fhir(g, _bundle(sc), source_system=sc["source_system"])
    assert client.get(f"/v1/decisions/{med['id']}").json()["status"] == "PENDING_REVIEW"
    r = client.post(f"/v1/decisions/{med['id']}/approve", json={"reviewer": "t"})
    assert r.status_code == 409 and r.json()["reason"] == "stale_context"
    assert client.get(f"/v1/decisions/{med['id']}").json()["status"] == "STALE"


def test_freshness_follows_watches_edges(client, monkeypatch):
    """The decision's WATCHES edges, not a copied list on the node, decide what it watches."""
    g = _graph(client)
    med = _dec(client, "medication_review", "pt-maria")
    g.run("MATCH (d:Decision {id:$id}) SET d.watch_domains = []", {"id": med["id"]})
    sc = next(s for s in SCENARIOS if s["id"] == "new-penicillin-allergy")
    monkeypatch.setattr("app.services.ingest.invalidate_for_change", lambda *a, **k: [])
    ingest_fhir(g, _bundle(sc), source_system=sc["source_system"])
    fr = client.get(f"/v1/decisions/{med['id']}/freshness").json()
    assert fr["fresh"] is False
    assert [c["summary"] for c in fr["changes_since_context"]] == ["added AllergyIntolerance: Penicillin allergy"]

def test_concurrent_approvals_only_one_wins(client):
    g = _graph(client)
    dec = _dec(client, "medication_review", "pt-priya")
    results, barrier = [], threading.Barrier(4)

    def reviewer(name):
        barrier.wait()
        try:
            results.append(("ok", approve(g, dec["id"], reviewer=name, expected_version=1)["status"]))
        except ApprovalBlocked as e:
            results.append(("blocked", e.reason))

    threads = [threading.Thread(target=reviewer, args=(f"r{i}",)) for i in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert [r for r in results if r[0] == "ok"] == [("ok", "APPROVED")]
    assert all(r == ("blocked", "status_approved") for r in results if r[0] == "blocked")
    assert _count(g, f"MATCH (:Decision {{id:'{dec['id']}'}})-[:REVIEWED_BY]->(a:Approval) RETURN count(a) AS n") == 1


def test_vector_search_finds_by_meaning_and_expands_graph(client):
    r = client.get("/v1/search", params={"q": "kidney function", "patient_id": "pt-maria", "k": 5}).json()
    names = [x["display"] for x in r["results"]]
    assert any("eGFR" in n for n in names) and any("Creatinine" in n for n in names)
    assert all(x["patient_id"] == "pt-maria" for x in r["results"])
    egfr = next(x for x in r["results"] if "eGFR" in x["display"])
    assert egfr["source_system"] == "synthetic_fhir"
    assert any(d["agent_id"] == "medication_review" for d in egfr["watched_by"])
    blood = client.get("/v1/search", params={"q": "blood thinner", "k": 5}).json()["results"]
    assert any("warfarin" in (x["display"] or "").lower() for x in blood)


def test_cypher_console_reads_and_refuses_writes(client):
    ok = client.post("/v1/graph/query", json={"query": "MATCH (p:Patient) RETURN p.id AS id ORDER BY id"})
    assert ok.status_code == 200 and ok.json()["query_type"] == "r"
    assert "pt-maria" in [r["id"] for r in ok.json()["rows"]]
    nodes = client.post("/v1/graph/query", json={"query": "MATCH (p:Patient {id:'pt-maria'}) RETURN p"}).json()
    assert nodes["rows"][0]["p"]["_kind"] == "node" and "Patient" in nodes["rows"][0]["p"]["labels"]
    for q in ["MATCH (n) DETACH DELETE n", "CREATE (:Hacked)", "MATCH (d:Decision) SET d.status='APPROVED'"]:
        bad = client.post("/v1/graph/query", json={"query": q})
        assert bad.status_code == 400 and bad.json()["query_type"] in ("w", "rw")
    assert client.post("/v1/graph/query", json={"query": "MATCH (p:Patient) RETURN count(p) AS n"}).json()["rows"][0]["n"] == 6
