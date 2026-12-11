"""Runtime configuration, read from environment variables."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

# Committed demo store (Relate directory mode). Rebuild with scripts/build_store.py.
DEFAULT_STORE = str(Path(__file__).resolve().parents[2] / "data" / "medcontext.relate")

# "Today" for the synthetic demo data. Clinical validity checks (is a medication course still running,
# is an appointment still upcoming) use this instead of the wall clock, so the demo gives the same
# result on any date. Set MEDCONTEXT_CLINICAL_NOW="" to use the real clock with real data.
DEMO_CLINICAL_NOW = "2026-12-09T12:00:00Z"

# The console's dev server.
DEFAULT_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    graph_path: str = os.getenv("MEDCONTEXT_GRAPH_PATH", DEFAULT_STORE)
    seed_on_start: bool = _bool("MEDCONTEXT_SEED_ON_START", True)
    api_key: str = os.getenv("MEDCONTEXT_API_KEY", "local-demo-key")
    tenant_id: str = os.getenv("MEDCONTEXT_TENANT", "demo")
    llm_provider: str = os.getenv("MEDCONTEXT_LLM_PROVIDER", "none")
    clinical_now: str = os.getenv("MEDCONTEXT_CLINICAL_NOW", DEMO_CLINICAL_NOW).strip()
    # Browser origins allowed to call the API. The console reaches it through Vite's proxy (same
    # origin), so this matters only for other web front ends. Comma-separated.
    cors_origins: tuple[str, ...] = tuple(
        o.strip() for o in os.getenv("MEDCONTEXT_CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",") if o.strip()
    )


settings = Settings()
