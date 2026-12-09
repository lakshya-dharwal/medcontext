"""Run the evaluation suite from the command line: python benchmarks/run.py"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.services.evaluation import run_eval  # noqa: E402

r = run_eval(iterations=int(sys.argv[1]) if len(sys.argv) > 1 else 40)
for c in r["checks"]:
    print(("PASS " if c["passed"] else "FAIL ") + c["name"])
r["retrieval"].pop("latencies_ms")
print(json.dumps({k: r[k] for k in ("passed", "total", "invalidation", "retrieval", "duration_ms")}, indent=2))
