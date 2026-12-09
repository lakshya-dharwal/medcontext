#!/usr/bin/env bash
# Start API (:8000) and web (:5173) together. Ctrl-C stops both.
set -euo pipefail
cd "$(dirname "$0")/.."
(cd backend && .venv/bin/uvicorn app.main:app --port 8000 --reload) &
(cd frontend && pnpm dev --port 5173) &
trap 'kill 0' EXIT
wait
