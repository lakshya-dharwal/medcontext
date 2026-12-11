#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Use $PYTHON if set, else the newest python3.x on PATH that is 3.11 or later.
PY=${PYTHON:-}
if [ -z "$PY" ]; then
  for c in python3.13 python3.12 python3.11 python3; do
    if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(sys.version_info < (3, 11))'; then
      PY=$c; break
    fi
  done
fi
if [ -z "$PY" ]; then
  echo "MedContext needs Python 3.11 or later. Install it, or set PYTHON=/path/to/python3.11+." >&2
  exit 1
fi
echo "Using $PY ($("$PY" --version))"

$PY -m venv backend/.venv
backend/.venv/bin/pip install -q -e "backend[dev,llm]" -e sdk/python -r mcp_server/requirements.txt
(cd frontend && pnpm install)
echo "Ready. Run ./scripts/dev.sh"
