"""Runtime configuration, read from environment variables."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

# Committed demo store (Relate directory mode). Rebuild with scripts/build_store.py.
DEFAULT_STORE = str(Path(__file__).resolve().parents[2] / "data" / "medcontext.relate")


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


settings = Settings()
