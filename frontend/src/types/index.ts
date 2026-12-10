export type Fact = {
  id: string; resource_type: string; domain: string; display?: string; code?: string; code_system?: string
  value?: string; unit?: string; status?: string; verification_status?: string; effective_at?: string
  valid_to?: string; source_system: string; extraction?: string; version?: number; active?: boolean
  interpretation?: string; reported?: boolean; reason?: string
}
export type Finding = { severity: 'info' | 'warning' | 'critical'; text: string; evidence_ids: string[] }
export type DecisionStatus = 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'STALE' | 'REJECTED' | 'SUPERSEDED'
export type Decision = {
  id: string; patient_id: string; patient_name?: string; agent_id: string; run_id: string; context_id: string
  context_revision: number; title: string; summary: string; findings: Finding[]; status: DecisionStatus
  version: number; created_at: string; updated_at: string; stale_reason?: string; requires_review: boolean
  abstained: boolean; proposed_action?: string; watch_domains: string[]; evidence_ids: string[]
  depends_on_decisions?: string[]; downstream_decisions?: string[]; superseded_by?: string | null; supersedes?: string | null
  approvals?: { id: string; reviewer: string; outcome: string; at: string; decision_version: number; context_revision: number; note?: string }[]
  invalidated_by?: { id: string; summary: string; at: string; revision: number }[]
  freshness?: { fresh: boolean; changes_since_context: { id: string; summary: string; revision: number }[] }
  context?: { context_id: string; graph_revision: number; include: string[]; fact_ids: string[]; task: string }
}
export type Patient = {
  id: string; name: string; gender?: string; birth_date?: string; mrn?: string; facts?: number
  stale_decisions?: number; pending_decisions?: number; identifiers?: string[]
}
export type ContextPackage = {
  context_id: string; patient_id: string; agent_id: string; task: string; graph_revision: number
  as_of?: string; known_at?: string; patient: Patient; facts: Fact[]
  relationships: { source: string; type: string; target: string; target_display?: string }[]
  source_references: { fact_id: string; source_record_id: string; source_system: string; resource_type: string; resource_id: string }[]
  conflicts: { domain: string; concept: string; fact_ids: string[]; assertions: Record<string, string>[]; note: string }[]
  missing_information: { domain: string; required_for_safety: boolean; note: string }[]
  dependency_scopes: { patient_id: string; domain: string; resource_types: string[]; predicate: string }[]
  previous_decisions: { id: string; agent_id: string; title: string; status: DecisionStatus; created_at: string }[]
  retrieval_latency_ms: number; token_estimate: number; full_chart_token_estimate: number
}
export type ChangeEvent = {
  id: string; patient_id: string; resource_type: string; domain: string; fact_id: string; kind: string
  revision: number; at: string; source_system: string; summary: string; invalidated: string[]
}
export type GraphNode = { id: string; type: string; label: string; data: Record<string, any> }
export type GraphEdge = { source: string; target: string; type: string }
export type Scenario = { id: string; title: string; patient_id: string; source_system: string; description: string }
export type AgentRun = {
  id: string; agent_id: string; patient_id: string; model?: string; latency_ms?: number
  input_tokens?: number; output_tokens?: number; trace: { tool: string; args: Record<string, any>; result_chars: number; at: string }[]
}
export type WhatIfImpact = {
  decision_id: string; agent_id: string; patient_id: string; kind: 'direct' | 'downstream'; reason?: string
  before: { title: string; critical: string[] }
  after: { title: string; critical: string[]; proposed_action?: string } | null
  after_error?: string
}
export type WhatIfResult = {
  would_create: number; would_update: number; unchanged: number; rejected: any[]; review_items: any[]
  would_be_revision: number; invalidated: WhatIfImpact[]; persisted: false
}
export type IngestReport = {
  source_system: string; received: number; created: number; updated: number; unchanged: number
  rejected: any[]; review_items: any[]; change_events: string[]; invalidated_decisions: string[]; graph_revision: number
}

export interface DecisionRef { id: string; agent_id: string; status: DecisionStatus }
export interface SearchHit {
  id: string; patient_id: string; patient_name: string; label: string; domain: string; display: string
  value: string | null; unit: string | null; status: string | null; effective_at: string | null; version: number
  score: number; source_system: string; source_id: string; series_count: number
  used_by: DecisionRef[]; watched_by: DecisionRef[]
}
export interface SearchResponse { query: string; patient_id: string | null; k: number; results: SearchHit[]; latency_ms: number; index: string; embedding: string }
export interface CypherResult { query_type: string; columns: string[]; rows: Record<string, any>[]; row_count: number; truncated: boolean; elapsed_ms: number }
