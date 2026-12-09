"""Medication Review Agent: documented discrepancies only, never a prescribing recommendation."""
from __future__ import annotations

from app.agents.base import BaseAgent, facts_in, name
from app.models.schemas import Finding

# Small, explicit, reviewable knowledge tables (demo scope, not a drug-interaction database).
ALLERGY_CLASSES = {
    "penicillin": ["amoxicillin", "ampicillin", "penicillin", "piperacillin", "amoxicillin-clavulanate"],
    "sulfonamide": ["sulfamethoxazole", "trimethoprim-sulfamethoxazole"],
    "nsaid": ["ibuprofen", "naproxen", "ketorolac", "aspirin", "diclofenac"],
    "aspirin": ["aspirin", "ibuprofen", "naproxen"],
}
RENAL_FLAGS = {"metformin": 30.0}  # flag for review when eGFR below threshold (mL/min/1.73m2)
EGFR_CODES = {"33914-3", "62238-1", "98979-8"}
DUPLICATE_CLASSES = {"sulfonylurea": ["glipizide", "glyburide", "glimepiride"],
                     "ace_inhibitor": ["lisinopril", "enalapril", "ramipril"],
                     "anticoagulant": ["warfarin", "apixaban", "rivaroxaban"]}


class MedicationReviewAgent(BaseAgent):
    agent_id = "medication_review"
    name = "Medication Review Agent"
    description = "Retrieves medication, allergy, condition and lab context; flags documented discrepancies."
    include = ["medications", "allergies", "conditions", "labs"]
    task = "Review documented medication-related information"

    def analyze(self, ctx):
        meds = facts_in(ctx, "medications")
        allergies = facts_in(ctx, "allergies")
        labs = facts_in(ctx, "labs", active_only=False)
        findings: list[Finding] = []
        evidence = [f["id"] for f in meds + allergies]

        if not meds:
            return ("Medication review: no active medications documented",
                    "No active medication records were found. Nothing to reconcile.",
                    [Finding(severity="info", text="No active medication orders or statements in context.")],
                    evidence, False, None)

        allergy_missing = any(m["domain"] == "allergies" for m in ctx["missing_information"])
        if allergy_missing:
            findings.append(Finding(severity="warning",
                                    text="Allergy status is undocumented. Allergy cross-check cannot be completed; "
                                         "this is not a 'no known allergies' result."))

        for a in allergies:
            aname = name(a).lower()
            for cls, members in ALLERGY_CLASSES.items():
                if cls in aname:
                    for m in meds:
                        if any(x in name(m).lower() for x in members):
                            findings.append(Finding(
                                severity="critical",
                                text=f"Documented {name(a)} ({a.get('value') or 'reaction not recorded'}) "
                                     f"overlaps with active order: {name(m)}.",
                                evidence_ids=[a["id"], m["id"]]))

        egfr = sorted([l for l in labs if l.get("code") in EGFR_CODES and l.get("value")],
                      key=lambda l: l.get("effective_at") or "", reverse=True)
        if egfr:
            latest = egfr[0]
            evidence.append(latest["id"])
            v = float(latest["value"])
            for drug, threshold in RENAL_FLAGS.items():
                for m in meds:
                    if drug in name(m).lower() and v < threshold:
                        findings.append(Finding(
                            severity="critical",
                            text=f"Most recent eGFR {v:g} {latest.get('unit') or ''} ({latest.get('effective_at','')[:10]}) "
                                 f"is below the review threshold of {threshold:g} documented for {name(m)}.",
                            evidence_ids=[latest["id"], m["id"]]))
            if len(egfr) > 1:
                prev = float(egfr[1]["value"])
                if v < prev:
                    findings.append(Finding(severity="info",
                                            text=f"eGFR trending down: {prev:g} -> {v:g}.",
                                            evidence_ids=[egfr[1]["id"], latest["id"]]))

        for cls, members in DUPLICATE_CLASSES.items():
            hits = [m for m in meds if any(x in name(m).lower() for x in members)]
            if len(hits) > 1:
                findings.append(Finding(severity="warning",
                                        text=f"Multiple active {cls.replace('_', ' ')} entries: "
                                             + ", ".join(name(h) for h in hits),
                                        evidence_ids=[h["id"] for h in hits]))

        for m in meds:
            if m.get("reported"):
                findings.append(Finding(severity="info",
                                        text=f"{name(m)} is patient-reported (MedicationStatement), not an order.",
                                        evidence_ids=[m["id"]]))
        for c in ctx["conflicts"]:
            findings.append(Finding(severity="warning", text=f"Sources disagree on {c['concept']}.",
                                    evidence_ids=c["fact_ids"]))

        crit = [f for f in findings if f.severity == "critical"]
        title = (f"Medication review: {len(crit)} critical discrepanc{'y' if len(crit) == 1 else 'ies'}"
                 if crit else "Medication review: no critical discrepancies documented")
        summary = (f"Reviewed {len(meds)} active medication(s), {len(allergies)} allergy record(s) and "
                   f"{len(egfr)} eGFR result(s) at graph revision {ctx['graph_revision']}.")
        action = "Route to prescriber for review of flagged orders" if crit else "Mark medication list reviewed"
        return title, summary, findings, sorted(set(evidence)), False, action
