"""Discharge Planning Agent: assembles encounter, care plan, medication and follow-up context."""
from __future__ import annotations

from app.agents.base import BaseAgent, facts_in, name
from app.models.schemas import Finding


class DischargePlanningAgent(BaseAgent):
    agent_id = "discharge_planning"
    name = "Discharge Planning Agent"
    description = "Builds a discharge readiness summary from encounters, care plans, meds and follow-ups."
    include = ["encounters", "care_plans", "medications", "allergies", "appointments", "referrals"]
    task = "Prepare discharge planning summary"

    def analyze(self, ctx):
        enc = sorted(facts_in(ctx, "encounters", False), key=lambda e: e.get("effective_at") or "", reverse=True)
        inpatient = [e for e in enc if (e.get("value") or "").upper() in ("IMP", "EMER", "ACUTE")]
        if not inpatient:
            return ("Discharge planning: abstained", "No inpatient or emergency encounter in context, so there "
                    "is no discharge to plan.", [Finding(severity="info", text="Abstained: no qualifying encounter.")],
                    [e["id"] for e in enc[:3]], True, None)
        e = inpatient[0]
        plans = facts_in(ctx, "care_plans", False)
        meds = facts_in(ctx, "medications")
        appts = [a for a in facts_in(ctx, "appointments", False) if (a.get("status") or "") in ("booked", "proposed", "pending")]
        refs = [r for r in facts_in(ctx, "referrals", False) if (r.get("status") or "") in ("active", "draft")]
        findings = [Finding(severity="info", text=f"Index encounter: {name(e)} ({e.get('reason') or 'reason not recorded'}), "
                                                   f"{(e.get('effective_at') or '')[:10]}.", evidence_ids=[e["id"]])]
        if plans:
            findings += [Finding(severity="info", text=f"Care plan: {name(p)} ({p.get('status')}).", evidence_ids=[p["id"]]) for p in plans]
        else:
            findings.append(Finding(severity="warning", text="No care plan documented for this admission."))
        findings.append(Finding(severity="info", text=f"{len(meds)} active medication(s) to reconcile at discharge.",
                                evidence_ids=[m["id"] for m in meds]))
        if not appts:
            findings.append(Finding(severity="warning", text="No booked follow-up appointment found."))
        for a in appts:
            findings.append(Finding(severity="info", text=f"Follow-up booked: {name(a)} on {(a.get('effective_at') or '')[:10]} "
                                                           f"[{a['source_system']}].", evidence_ids=[a["id"]]))
        for r in refs:
            findings.append(Finding(severity="info", text=f"Open referral: {name(r)} ({r.get('value') or 'routine'}).",
                                    evidence_ids=[r["id"]]))
        evidence = [e["id"]] + [x["id"] for x in plans + meds + appts + refs]
        warn = sum(f.severity != "info" for f in findings)
        return (f"Discharge plan: {name(e)}" + (f" ({warn} gap{'s' if warn != 1 else ''})" if warn else ""),
                f"Discharge summary assembled from {len(evidence)} cited facts.", findings, evidence, False,
                "Send discharge packet for clinician sign-off")
