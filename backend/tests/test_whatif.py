"""What-if previews run the real pipeline in a Relate transaction and roll it back."""


def _snapshot(client):
    decs = client.get("/v1/decisions").json()
    decs = decs.get("decisions", decs) if isinstance(decs, dict) else decs
    return (client.get("/v1/health").json().get("graph_revision"),
            sorted((d["id"], d["status"]) for d in decs),
            len(client.get("/v1/patients/pt-maria/graph").json()["nodes"]))


def test_preview_shows_impact_and_persists_nothing(client):
    before = _snapshot(client)
    r = client.post("/v1/what-if", json={"scenario_id": "new-penicillin-allergy"})
    assert r.status_code == 200
    body = r.json()
    assert body["persisted"] is False and body["would_create"] == 1
    kinds = {i["agent_id"]: i for i in body["invalidated"]}
    assert set(kinds) == {"medication_review", "discharge_planning"}
    # Discharge depends on the medication review, so it is re-run after it, against its new version.
    assert [i["agent_id"] for i in body["invalidated"]] == ["medication_review", "discharge_planning"]
    med = kinds["medication_review"]
    assert med["before"]["critical"] == []
    assert any("Penicillin" in t for t in med["after"]["critical"])
    assert _snapshot(client) == before


def test_preview_custom_lab_value(client):
    egfr = {"resourceType": "Observation", "id": "o-whatif-1", "status": "final",
            "subject": {"reference": "Patient/pt-maria"},
            "code": {"coding": [{"system": "http://loinc.org", "code": "33914-3", "display": "eGFR"}]},
            "effectiveDateTime": "2026-12-09T08:00:00Z",
            "valueQuantity": {"value": 22, "unit": "mL/min/1.73m2"}}
    body = client.post("/v1/what-if", json={"resources": [egfr]}).json()
    med = next(i for i in body["invalidated"] if i["agent_id"] == "medication_review")
    assert any("eGFR 22" in t for t in med["after"]["critical"])
    # The real apply afterwards still works and matches the preview.
    applied = client.post("/v1/ingest/fhir", json=egfr).json()
    assert set(applied["invalidated_decisions"]) == {i["decision_id"] for i in body["invalidated"]}


def test_preview_requires_input(client):
    assert client.post("/v1/what-if", json={}).status_code == 422
