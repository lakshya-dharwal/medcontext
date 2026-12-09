"""Boot-time demo state: ingest EHR + simulated CRM data, run each agent once."""
from __future__ import annotations

from app.agents.registry import AGENTS, register_builtin_agents
from app.connectors.salesforce import SimulatedSalesforceConnector
from app.graph.schema import apply_schema
from app.services import fixtures
from app.services.ingest import ingest_fhir


def seed(graph, *, run_agents: bool = True) -> dict:
    graph.reset()
    apply_schema(graph)
    register_builtin_agents(graph)
    ehr = ingest_fhir(graph, fixtures.ehr_bundle(), source_system="synthetic_fhir", use_meta_time=True,
                      propagate=False)
    sf = SimulatedSalesforceConnector()
    crm = ingest_fhir(graph, sf.normalize(sf.fetch_records()), source_system=sf.source_system,
                      use_meta_time=True, extraction="simulated_connector", propagate=False)
    runs = []
    if run_agents:
        med = AGENTS["medication_review"].run(graph, "pt-maria")
        runs.append(med["decision"]["id"])
        dis = AGENTS["discharge_planning"].run(graph, "pt-maria", depends_on_decisions=[med["decision"]["id"]])
        runs.append(dis["decision"]["id"])
        runs.append(AGENTS["follow_up"].run(graph, "pt-james")["decision"]["id"])
        runs.append(AGENTS["medication_review"].run(graph, "pt-priya")["decision"]["id"])
    return {"ehr": ehr.model_dump(), "crm": crm.model_dump(), "decisions": runs}
