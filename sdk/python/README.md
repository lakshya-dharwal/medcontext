# medcontext (Python SDK)

```bash
pip install -e sdk/python
```

```python
from medcontext import MedContext, ApprovalBlocked

mc = MedContext("http://localhost:8000")
ctx = mc.get_context("pt-maria", task="Medication review", include=["medications", "allergies", "labs"])
d = mc.record_decision(patient_id="pt-maria", agent_id="my_agent", context_id=ctx.context_id,
                       title="Medication review", summary="...", evidence_ids=ctx.fact_ids)
print(mc.check_freshness(d["id"]))
```
