"""Follow-up Agent: combines clinical appointments with operational (CRM) outreach context."""
from __future__ import annotations

from app.agents.base import BaseAgent, facts_in, name
from app.graph.repository import clinical_now
from app.models.schemas import Finding


class FollowUpAgent(BaseAgent):
    agent_id = "follow_up"
    name = "Follow-up Agent"
    description = "Checks appointments, referrals and communications across EHR and CRM sources."
    include = ["appointments", "communications", "referrals", "care_plans"]
    task = "Identify follow-up gaps"

    def analyze(self, ctx):
        appts = facts_in(ctx, "appointments", False)
        comms = sorted(facts_in(ctx, "communications", False), key=lambda c: c.get("effective_at") or "", reverse=True)
        refs = facts_in(ctx, "referrals", False)
        if not (appts or comms or refs):
            return ("Follow-up: abstained", "No appointments, referrals or communications in context.",
                    [Finding(severity="info", text="Abstained: nothing to follow up on.")], [], True, None)
        now = clinical_now()
        findings, evidence = [], []
        for a in appts:
            st = (a.get("status") or "").lower()
            evidence.append(a["id"])
            if st == "noshow":
                findings.append(Finding(severity="critical", text=f"Missed appointment: {name(a)} on "
                                        f"{(a.get('effective_at') or '')[:10]} [{a['source_system']}].", evidence_ids=[a["id"]]))
            elif st in ("booked", "pending", "proposed") and (a.get("effective_at") or "") >= now:
                findings.append(Finding(severity="info", text=f"Upcoming: {name(a)} on {(a.get('effective_at') or '')[:10]} "
                                        f"[{a['source_system']}].", evidence_ids=[a["id"]]))
        for r in refs:
            evidence.append(r["id"])
            if (r.get("status") or "") in ("active", "draft"):
                booked = any((a.get("status") in ("booked", "fulfilled")) and name(r).split()[0].lower() in name(a).lower() for a in appts)
                if not booked:
                    findings.append(Finding(severity="warning", text=f"Referral not yet scheduled: {name(r)} "
                                            f"[{r['source_system']}].", evidence_ids=[r["id"]]))
        unanswered = [c for c in comms if (c.get("status") or "") in ("not-done", "on-hold", "preparation")
                      or "no response" in (c.get("value") or "").lower()]
        for c in unanswered[:3]:
            evidence.append(c["id"])
            findings.append(Finding(severity="warning", text=f"Outreach without response: {c.get('value') or name(c)} "
                                    f"({(c.get('effective_at') or '')[:10]}, {c['source_system']}).", evidence_ids=[c["id"]]))
        evidence += [c["id"] for c in comms[:3]]
        crit = sum(f.severity == "critical" for f in findings)
        warn = sum(f.severity == "warning" for f in findings)
        if not findings:
            findings.append(Finding(severity="info", text="No follow-up gaps found in documented records."))
        sources = sorted({f["source_system"] for f in appts + comms + refs})
        return (f"Follow-up: {crit} missed, {warn} open gap{'s' if warn != 1 else ''}" if (crit or warn) else "Follow-up: on track",
                f"Checked {len(appts)} appointment(s), {len(refs)} referral(s), {len(comms)} communication(s) "
                f"across {', '.join(sources)}.", findings, sorted(set(evidence)), False,
                "Queue care-coordinator outreach task" if (crit or warn) else None)
