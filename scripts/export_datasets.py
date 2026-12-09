"""Write the synthetic fixtures to datasets/ so they can be inspected or loaded by other tools."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.connectors.salesforce import SimulatedSalesforceConnector  # noqa: E402
from app.services import fixtures  # noqa: E402

out = ROOT / "datasets"
(out / "synthetic").mkdir(parents=True, exist_ok=True)
(out / "scenarios").mkdir(parents=True, exist_ok=True)
(out / "synthetic" / "ehr_fhir_bundle.json").write_text(json.dumps(fixtures.ehr_bundle(), indent=2))
(out / "synthetic" / "crm_records_SIMULATED.json").write_text(json.dumps(fixtures.crm_records(), indent=2))
(out / "synthetic" / "crm_as_fhir_SIMULATED.json").write_text(
    json.dumps(SimulatedSalesforceConnector().normalize(fixtures.crm_records()), indent=2))
for s in fixtures.SCENARIOS:
    (out / "scenarios" / f"{s['id']}.json").write_text(json.dumps(s, indent=2))
print("wrote", sorted(str(p.relative_to(ROOT)) for p in out.rglob("*.json")))
