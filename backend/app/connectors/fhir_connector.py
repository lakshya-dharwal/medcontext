"""Synthetic FHIR R4 source (stands in for an EHR such as Epic, Oracle Health or MEDITECH)."""
from __future__ import annotations

from app.connectors.base import BaseConnector
from app.services import fixtures


class SyntheticFHIRConnector(BaseConnector):
    source_system = "synthetic_fhir"
    label = "FHIR R4 (synthetic EHR)"
    simulated = True

    def fetch_records(self, patient_id=None, cursor=None):
        bundle = fixtures.ehr_bundle()
        return [e["resource"] for e in bundle["entry"]]

    def normalize(self, records):
        return {"resourceType": "Bundle", "type": "collection", "entry": [{"resource": r} for r in records]}

    def health_check(self):
        return {"ok": True, "mode": "synthetic", "detail": "Local synthetic FHIR R4 fixtures"}
