# Demo script (about 4 minutes)

Start: `./scripts/dev.sh`, open http://localhost:5173. To reset at any point, use the ↺ icon in the app header.

1. **Landing (20s).** The problem in one line: agents re-read the chart, disagree, and forget. Click *Open the app*.
2. **Home (20s).** Four agent decisions are pending review, and the change feed is empty. Point at the measured context latency.
3. **Patient: Maria Alvarez (40s).** Summary tab: *Allergy status unknown* banner (absence ≠ NKA). She is on amoxicillin-clavulanate.
   Knowledge graph tab: facts clustered around her, decisions on the right watching dependency scopes.
4. **Simulate the change (40s).** In the **Simulate a clinical change** panel, click *Ingest* on **New penicillin allergy documented**. The toast reports 2 decisions marked stale.
   On the graph, the allergy → change event → both decisions path lights up in red.
5. **Decision center (60s).** Open the stale medication review and click *Approve*: it is **blocked** with the reason and the revision that changed.
   Click *Re-evaluate*: v2 flags the critical allergy/order overlap. The audit trail shows v1 superseded.
6. **Temporal (30s).** Ingest **Late-arriving eGFR**. In the Context playground, set *Known at* to this morning: the 27 result disappears.
   Clear it and the result is back. This is what the agent actually knew.
7. **CRM (20s).** Integrations: the simulated Salesforce connector and the identity queue ("Tom Reed" is **not** merged into Thomas Reed).
8. **Evaluation (20s).** *Run benchmark suite*: 12/12 checks, precision/recall, latency histogram, all measured live.
