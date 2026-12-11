"""End-to-end behaviour through the public REST API."""


def _dec(client, agent, pid):
    return [d for d in client.get("/v1/decisions", params={"patient_id": pid, "agent_id": agent}).json()
            if d["status"] != "SUPERSEDED"][0]


def test_patients_seeded(client):
    pts = client.get("/v1/patients").json()
    assert {p["id"] for p in pts} >= {"pt-maria", "pt-james", "pt-aisha"}


def test_context_is_cited_and_scoped(client):
    r = client.post("/v1/context/retrieve", json={"patient_id": "pt-maria", "include": ["medications", "allergies"]}).json()
    assert r["context_id"].startswith("ctx_")
    assert all(f["domain"] in ("medications", "allergies") for f in r["facts"])
    assert {s["fact_id"] for s in r["source_references"]} == {f["id"] for f in r["facts"]}
    assert any(m["domain"] == "allergies" for m in r["missing_information"])
    assert r["retrieval_latency_ms"] > 0


def test_new_allergy_invalidates_and_blocks_approval(client):
    med = _dec(client, "medication_review", "pt-maria")
    dis = _dec(client, "discharge_planning", "pt-maria")
    assert med["status"] == "PENDING_REVIEW"
    rep = client.post("/v1/demo/scenarios/new-penicillin-allergy/apply").json()
    assert set(rep["invalidated_decisions"]) >= {med["id"], dis["id"]}
    blocked = client.post(f"/v1/decisions/{med['id']}/approve", json={"reviewer": "t"})
    assert blocked.status_code == 409
    new = client.post(f"/v1/decisions/{med['id']}/revalidate").json()["decision"]
    assert new["version"] == 2 and new["status"] == "PENDING_REVIEW"
    assert any(f["severity"] == "critical" and "Penicillin" in f["text"] for f in new["findings"])
    ok = client.post(f"/v1/decisions/{new['id']}/approve", json={"reviewer": "t", "expected_version": 2})
    assert ok.status_code == 200 and ok.json()["status"] == "APPROVED"


def test_idempotent_ingest(client):
    from app.services.fixtures import SCENARIOS
    sc = next(s for s in SCENARIOS if s["id"] == "warfarin-dose-change")
    bundle = {"resourceType": "Bundle", "entry": [{"resource": r} for r in sc["resources"]]}
    first = client.post("/v1/ingest/fhir", json=bundle).json()
    again = client.post("/v1/ingest/fhir", json=bundle).json()
    assert first["updated"] == 1 and again["unchanged"] == 1 and again["created"] == 0


def test_history_preserved(client):
    client.post("/v1/demo/scenarios/warfarin-dose-change/apply")
    tl = client.get("/v1/patients/pt-robert/timeline").json()["facts"]
    warfarin = [f for f in tl if f["title"] and "warfarin" in f["title"]]
    assert len(warfarin) == 2 and sum(f["superseded"] for f in warfarin) == 1


def test_external_decision_requires_context(client):
    r = client.post("/v1/decisions", json={"patient_id": "pt-james", "agent_id": "ext", "context_id": "nope",
                                           "title": "x", "summary": "y"})
    assert r.status_code == 400


def test_malformed_resource_rejected(client):
    r = client.post("/v1/ingest/fhir", json={"resourceType": "Bundle", "entry": [{"resource": {"resourceType": "Condition"}}]}).json()
    assert r["rejected"] and r["created"] == 0


def test_graph_endpoint(client):
    g = client.get("/v1/patients/pt-maria/graph").json()
    types = {n["type"] for n in g["nodes"]}
    assert {"Patient", "MedicationOrder", "Decision", "DependencyScope"} <= types


def test_cors_allows_console_origin_only(client):
    pre = {"Access-Control-Request-Method": "GET"}
    ok = client.options("/v1/health", headers={"Origin": "http://localhost:5173", **pre})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    bad = client.options("/v1/health", headers={"Origin": "https://evil.example", **pre})
    assert "access-control-allow-origin" not in bad.headers
