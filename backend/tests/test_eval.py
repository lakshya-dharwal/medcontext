from app.services.evaluation import run_eval


def test_eval_suite_passes():
    r = run_eval(iterations=6)
    failed = [c for c in r["checks"] if not c["passed"]]
    assert not failed, failed
    assert r["invalidation"]["precision"] == 1.0 and r["invalidation"]["recall"] == 1.0


def test_clinical_clock_is_pinned_for_demo(monkeypatch):
    # The demo must not depend on the wall clock: Maria's amoxicillin course ends 2026-12-10.
    from app.config import DEMO_CLINICAL_NOW, settings
    from app.graph.repository import clinical_now
    assert settings.clinical_now == DEMO_CLINICAL_NOW
    assert clinical_now() == DEMO_CLINICAL_NOW
