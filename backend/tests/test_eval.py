from app.services.evaluation import run_eval


def test_eval_suite_passes():
    r = run_eval(iterations=6)
    failed = [c for c in r["checks"] if not c["passed"]]
    assert not failed, failed
    assert r["invalidation"]["precision"] == 1.0 and r["invalidation"]["recall"] == 1.0
