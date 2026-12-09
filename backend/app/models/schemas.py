"""Pydantic models shared by the API, engines and SDK."""
from __future__ import annotations

from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field


class DecisionStatus(str, Enum):
    DRAFT = "DRAFT"
    PENDING_REVIEW = "PENDING_REVIEW"
    APPROVED = "APPROVED"
    STALE = "STALE"
    REJECTED = "REJECTED"
    SUPERSEDED = "SUPERSEDED"


LIVE_STATUSES = [DecisionStatus.DRAFT.value, DecisionStatus.PENDING_REVIEW.value, DecisionStatus.APPROVED.value]


class ClinicalFact(BaseModel):
    """One versioned clinical assertion derived from exactly one source record."""
    id: str
    patient_id: str
    tenant_id: str = "demo"
    resource_type: str
    domain: str
    label: str
    source_system: str
    source_resource_id: str
    code: Optional[str] = None
    code_system: Optional[str] = None
    display: Optional[str] = None
    value: Optional[str] = None
    unit: Optional[str] = None
    status: Optional[str] = None
    verification_status: Optional[str] = None
    effective_at: Optional[str] = None
    recorded_at: Optional[str] = None
    ingested_at: str
    valid_from: Optional[str] = None
    valid_to: Optional[str] = None
    superseded_at: Optional[str] = None
    version: int = 1
    revision: int = 0
    extraction: str = "structured"  # structured | simulated_connector | llm_extracted
    encounter_ref: Optional[str] = None
    content_hash: str = ""


class IngestReport(BaseModel):
    source_system: str
    received: int = 0
    created: int = 0
    updated: int = 0
    unchanged: int = 0
    rejected: list[dict[str, Any]] = Field(default_factory=list)
    review_items: list[dict[str, Any]] = Field(default_factory=list)
    change_events: list[str] = Field(default_factory=list)
    invalidated_decisions: list[str] = Field(default_factory=list)
    graph_revision: int = 0
    bookmark: Optional[str] = None  # Relate commit bookmark of the ingest transaction


class ContextRequest(BaseModel):
    patient_id: str
    agent_id: str = "external"
    task: str = "General context"
    include: list[str] = Field(default_factory=lambda: ["medications", "allergies", "conditions", "labs"])
    as_of: Optional[str] = None  # clinical effective time
    known_at: Optional[str] = None  # what the system knew at this ingestion time
    include_history: bool = False


class ContextPackage(BaseModel):
    context_id: str
    patient_id: str
    agent_id: str
    task: str
    graph_revision: int
    as_of: Optional[str] = None
    known_at: Optional[str] = None
    patient: dict[str, Any] = Field(default_factory=dict)
    facts: list[dict[str, Any]] = Field(default_factory=list)
    relationships: list[dict[str, Any]] = Field(default_factory=list)
    source_references: list[dict[str, Any]] = Field(default_factory=list)
    conflicts: list[dict[str, Any]] = Field(default_factory=list)
    missing_information: list[dict[str, Any]] = Field(default_factory=list)
    dependency_scopes: list[dict[str, Any]] = Field(default_factory=list)
    previous_decisions: list[dict[str, Any]] = Field(default_factory=list)
    retrieval_latency_ms: float = 0.0
    token_estimate: int = 0
    full_chart_token_estimate: int = 0


class Finding(BaseModel):
    severity: str = "info"  # info | warning | critical
    text: str
    evidence_ids: list[str] = Field(default_factory=list)


class DecisionCreate(BaseModel):
    patient_id: str
    agent_id: str
    context_id: str
    title: str
    summary: str
    findings: list[Finding] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    watch_domains: Optional[list[str]] = None  # defaults to the context's requested domains
    depends_on_decisions: list[str] = Field(default_factory=list)
    requires_review: bool = True
    abstained: bool = False
    proposed_action: Optional[str] = None


class ApprovalRequest(BaseModel):
    reviewer: str = "demo.reviewer"
    expected_version: Optional[int] = None
    note: Optional[str] = None


class RejectRequest(BaseModel):
    reviewer: str = "demo.reviewer"
    note: Optional[str] = None


class AgentRunRequest(BaseModel):
    agent_id: str
    patient_id: str
    depends_on_decisions: list[str] = Field(default_factory=list)


class AgentRegister(BaseModel):
    agent_id: str
    name: str
    description: str = ""
    owner: str = "external"
    domains: list[str] = Field(default_factory=list)
