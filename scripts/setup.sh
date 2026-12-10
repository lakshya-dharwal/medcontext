#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PY=${PYTHON:-python3.12}
$PY -m venv backend/.venv
backend/.venv/bin/pip install -q -e "backend[dev,llm]" -e sdk/python -r mcp_server/requirements.txt
(cd frontend && pnpm install)
echo "Ready. Run ./scripts/dev.sh"
