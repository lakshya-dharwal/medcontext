"""SIMULATED Salesforce-style CRM connector.

This does NOT talk to Salesforce. It reads synthetic, CRM-shaped care-coordination records
(appointments, outreach, referrals) and maps them to FHIR so they join the same patient graph
as EHR data. Field names are deliberately generic: no Salesforce object or field API names are
assumed. Live connectivity requires verifying the target org's schema + OAuth (see docs/).
"""
from __future__ import annotations

from app.connectors.base import BaseConnector
from app.services import fixtures

STATUS_MAP = {
    "Scheduled": "booked", "Completed": "fulfilled", "No Show": "noshow", "Canceled": "cancelled",
    "Sent": "completed", "No Response": "not-done", "Pending": "preparation",
    "Open": "active", "Closed": "completed",
}


class SimulatedSalesforceConnector(BaseConnector):
    source_system = "salesforce_simulated"
    label = "Salesforce Health Cloud (simulated)"
    simulated = True

    def fetch_records(self, patient_id=None, cursor=None):
        recs = fixtures.crm_records()
        return [r for r in recs if not patient_id or r.get("patient_mrn") == patient_id]

    def normalize(self, records):
        entries = []
        for r in records:
            res = self._to_fhir(r)
            if res:
                entries.append({"resource": res})
        return {"resourceType": "Bundle", "type": "collection", "entry": entries}

    def _to_fhir(self, r: dict) -> dict | None:
        ident = f"urn:mrn|{r['patient_mrn']}" if r.get("patient_mrn") else None
        base = {"id": f"crm-{r['record_id']}", "meta": {"lastUpdated": r.get("last_modified")},
                "_mc_patient_identifier": ident, "_mc_patient_name": r.get("patient_name")}
        status = STATUS_MAP.get(r.get("status"), (r.get("status") or "unknown").lower())
        kind = r["record_type"]
        if kind == "Appointment":
            return {**base, "resourceType": "Appointment", "status": status, "description": r.get("subject"),
                    "start": r.get("scheduled_at"), "created": r.get("created_at"), "comment": r.get("notes")}
        if kind == "Outreach":
            return {**base, "resourceType": "Communication", "status": status, "sent": r.get("scheduled_at"),
                    "category": [{"text": "care-coordination outreach"}],
                    "medium": [{"text": r.get("channel")}], "payload": [{"contentString": r.get("subject")}]}
        if kind == "Referral":
            return {**base, "resourceType": "ServiceRequest", "status": status, "intent": "order",
                    "code": {"text": r.get("subject")}, "authoredOn": r.get("created_at"),
                    "priority": r.get("priority", "routine")}
        return None

    def health_check(self):
        return {"ok": True, "mode": "simulated", "detail": "Synthetic CRM records; no Salesforce API calls are made"}


CONNECTORS = {c.source_system: c for c in (SimulatedSalesforceConnector(),)}
