# MedContext: notes for coding agents

- Backend: `backend/` (FastAPI, Python 3.11+). Venv at `backend/.venv`. Tests: `cd backend && .venv/bin/python -m pytest`.
- Frontend: `frontend/` (React 18 + TS + Vite + Tailwind 3). `pnpm dev`; type-check with `npx tsc --noEmit -p .`.
- Graph: Relate (`relate-db`). Connections are thread-affine, so always go through `GraphClient.run()`, never a raw connection.
  Map properties are not supported; store JSON strings.
- Never overwrite clinical facts: write a new version and set `superseded_at` on the old one (`services/ingest.py`).
- Every new/updated fact must emit a `ChangeEvent` so invalidation runs.
- Missing data is never a negative finding (especially allergies).
- Keep "simulated" labels on the Salesforce connector until real sandbox connectivity is implemented and tested.
- Fictional data only. No real patient data in fixtures, tests or screenshots.
- Evaluation numbers shown in the UI/README must come from `services/evaluation.py`, never hard-coded.
