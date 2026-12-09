"""Every source system plugs in through the same three-method contract."""
from __future__ import annotations

from typing import Any, Optional


class BaseConnector:
    source_system: str = "base"
    label: str = "Base"
    simulated: bool = False

    def fetch_records(self, patient_id: Optional[str] = None, cursor: Optional[str] = None) -> list[dict[str, Any]]:
        raise NotImplementedError

    def normalize(self, records: list[dict[str, Any]]) -> dict:
        """Return a FHIR R4 Bundle so every source flows through one ingestion path."""
        raise NotImplementedError

    def health_check(self) -> dict:
        raise NotImplementedError
