import type { ChangeEvent, ContextPackage, CypherResult, Decision, GraphEdge, GraphNode, IngestReport, Patient, Scenario, SearchResponse, WhatIfResult, AgentRun } from '../types'

export class ApiError extends Error {
  constructor(public status: number, public body: any) { super(`HTTP ${status}`) }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init })
  const body = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, body)
  return body as T
}
const post = <T,>(path: string, data?: unknown) => req<T>(path, { method: 'POST', body: JSON.stringify(data ?? {}) })

export const api = {
  health: () => req<{ ok: boolean; revision: number; graph_path: string; last_bookmark: string | null; transactions: { committed: number; rolled_back: number } }>('/v1/health'),
  search: (q: string, patient_id?: string, k = 8) => req<SearchResponse>(`/v1/search?${new URLSearchParams({ q, k: String(k), ...(patient_id ? { patient_id } : {}) })}`),
  cypher: (query: string, limit = 100) => post<CypherResult>('/v1/graph/query', { query, limit }),
  patients: (q?: string) => req<Patient[]>(`/v1/patients${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  patient: (id: string) => req<{ patient: Patient; context: ContextPackage; decisions: Decision[] }>(`/v1/patients/${id}`),
  graph: (id: string, history = false) => req<{ nodes: GraphNode[]; edges: GraphEdge[] }>(`/v1/patients/${id}/graph?history=${history}`),
  timeline: (id: string) => req<{ facts: any[]; changes: ChangeEvent[] }>(`/v1/patients/${id}/timeline`),
  source: (factId: string) => req<any>(`/v1/facts/${factId}/source`),
  context: (body: any) => post<ContextPackage>('/v1/context/retrieve', body),
  agents: () => req<any[]>('/v1/agents'),
  runAgent: (agent_id: string, patient_id: string, depends_on_decisions: string[] = []) =>
    post<{ run_id: string; context: ContextPackage; decision: Decision }>('/v1/agents/run', { agent_id, patient_id, depends_on_decisions }),
  run: (id: string) => req<AgentRun>(`/v1/runs/${id}`),
  claudeStatus: () => req<{ available: boolean; model: string; reason?: string }>('/v1/agents/claude/status'),
  agentMemory: (id: string) => req<{ episodic: any[]; decisions: Decision[] }>(`/v1/agents/${id}/memory`),
  decisions: (params: Record<string, string> = {}) => req<Decision[]>(`/v1/decisions?${new URLSearchParams(params)}`),
  decision: (id: string) => req<Decision>(`/v1/decisions/${id}`),
  approve: (id: string, expected_version?: number) => post<Decision>(`/v1/decisions/${id}/approve`, { reviewer: 'demo.reviewer', expected_version }),
  reject: (id: string) => post<Decision>(`/v1/decisions/${id}/reject`, { reviewer: 'demo.reviewer' }),
  revalidate: (id: string) => post<{ previous: Decision; decision: Decision }>(`/v1/decisions/${id}/revalidate`),
  events: (patient_id?: string) => req<ChangeEvent[]>(`/v1/events${patient_id ? `?patient_id=${patient_id}` : ''}`),
  scenarios: () => req<Scenario[]>('/v1/demo/scenarios'),
  applyScenario: (id: string) => post<IngestReport>(`/v1/demo/scenarios/${id}/apply`),
  whatIf: (body: { scenario_id?: string; resources?: any[] }) => post<WhatIfResult>('/v1/what-if', body),
  ingestFhir: (resource: any) => post<IngestReport>('/v1/ingest/fhir', resource),
  reset: () => post<any>('/v1/demo/reset'),
  metrics: () => req<any>('/v1/metrics'),
  integrations: () => req<any[]>('/v1/integrations'),
  salesforceSync: () => post<IngestReport>('/v1/integrations/salesforce/sync'),
  reviewItems: () => req<any[]>('/v1/review-items'),
  evaluation: () => post<any>('/v1/eval/run?iterations=40'),
}
