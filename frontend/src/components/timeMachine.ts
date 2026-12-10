import type { GraphEdge, GraphNode } from '../types'

/**
 * Time machine: replay a patient graph through time on both of MedContext's time axes.
 *
 * - clinical time: when something happened to the patient (effective_at)
 * - knowledge time: when MedContext learned it (ingested_at), decided (created_at) or changed (at)
 *
 * A fact that has happened but has not yet been received is a "ghost": it was true for the
 * patient, but no agent could have seen it. That gap is exactly what makes old decisions stale.
 */

export type Step = { t: string; kind: 'clinical' | 'arrival' | 'decision' | 'change'; label?: string }
export type NodeState = 'known' | 'ghost'

const LATE_MS = 24 * 3600 * 1000
const ms = (s?: string | null) => (s ? Date.parse(s) : NaN)
/** When a fact enters the story: when it happened, or when it was recorded if it is scheduled for later. */
const clinicalAt = (n: GraphNode): string | undefined => {
  const c = n.data.effective_at || n.data.valid_from || n.data.ingested_at
  return c && n.data.ingested_at && ms(c) > ms(n.data.ingested_at) ? n.data.ingested_at : c
}
const isFact = (n: GraphNode) => !!n.data.ingested_at && n.type !== 'Decision' && n.type !== 'ChangeEvent'

/** True when the system learned of a fact more than a day after it happened. */
export const isLate = (n: GraphNode) => isFact(n) && ms(n.data.ingested_at) - ms(clinicalAt(n)) > LATE_MS

export function buildSteps(nodes: GraphNode[]): Step[] {
  const steps = new Map<string, Step>()
  const add = (s: Step) => { if (s.t && !steps.has(s.t + s.kind)) steps.set(s.t + s.kind, s) }
  for (const n of nodes) {
    if (isFact(n)) {
      const c = clinicalAt(n)
      if (c) add({ t: `${c.slice(0, 10)}T23:59:59Z`, kind: 'clinical' })
      if (isLate(n)) add({ t: n.data.ingested_at, kind: 'arrival', label: `${n.label} arrives` })
    } else if (n.type === 'Decision' && n.data.created_at) {
      add({ t: n.data.created_at, kind: 'decision', label: `${n.data.agent_id} decides` })
    } else if (n.type === 'ChangeEvent' && n.data.at) {
      add({ t: n.data.at, kind: 'change', label: n.label })
    }
  }
  return [...steps.values()].sort((a, b) => ms(a.t) - ms(b.t) || order(a) - order(b))
}
const order = (s: Step) => ({ clinical: 0, arrival: 1, change: 2, decision: 3 })[s.kind]

/** The graph as it stood at time t, plus which visible facts were not yet known. */
export function graphAt(nodes: GraphNode[], edges: GraphEdge[], t: string) {
  const T = ms(t)
  const state = new Map<string, NodeState>()
  const supersededAt = new Map<string, number>()
  for (const e of edges) {
    if (e.type !== 'SUPERSEDES') continue
    const newer = nodes.find(n => n.id === e.source)
    const at = newer && (newer.type === 'Decision' ? ms(newer.data.created_at) : ms(newer.data.ingested_at))
    if (at && !Number.isNaN(at)) supersededAt.set(e.target, at)
  }
  const staleAt = new Map<string, number>()
  for (const e of edges) {
    if (e.type !== 'INVALIDATES') continue
    const c = nodes.find(n => n.id === e.source)
    const at = ms(c?.data.at)
    if (!Number.isNaN(at)) staleAt.set(e.target, Math.min(staleAt.get(e.target) ?? Infinity, at))
  }

  const facts: GraphNode[] = []
  const out: GraphNode[] = []
  for (const n of nodes) {
    if (n.type === 'Patient') { out.push(n); state.set(n.id, 'known'); continue }
    if (isFact(n)) {
      if (ms(clinicalAt(n)) > T) continue
      const gone = n.data.superseded_at ? ms(n.data.superseded_at) : supersededAt.get(n.id)
      if (gone !== undefined && gone <= T) continue
      state.set(n.id, ms(n.data.ingested_at) <= T ? 'known' : 'ghost')
      facts.push(n)
    } else if (n.type === 'Decision') {
      if (!(ms(n.data.created_at) <= T)) continue
      const gone = supersededAt.get(n.id)
      if (gone !== undefined && gone <= T) continue
      const stale = (staleAt.get(n.id) ?? Infinity) <= T
      const status = stale ? 'STALE' : ['STALE', 'SUPERSEDED'].includes(n.data.status) ? 'PENDING_REVIEW' : n.data.status
      out.push({ ...n, data: { ...n.data, status } })
      state.set(n.id, 'known')
    } else if (n.type === 'ChangeEvent') {
      if (ms(n.data.at) <= T) { out.push(n); state.set(n.id, 'known') }
    }
  }
  out.push(...compact(facts, state))
  // Scopes and shared drug concepts appear with whatever links to them.
  const ids = new Set(out.map(n => n.id))
  for (const n of nodes) {
    if (n.type !== 'DependencyScope' && n.type !== 'Medication') continue
    if (edges.some(e => e.target === n.id && ids.has(e.source))) { out.push(n); state.set(n.id, 'known') }
  }
  const keep = new Set(out.map(n => n.id))
  return { nodes: out, edges: edges.filter(e => keep.has(e.source) && keep.has(e.target)), state }
}

/** Latest reading per lab and latest three encounters, like the current view. Ghosts always show. */
function compact(facts: GraphNode[], state: Map<string, NodeState>) {
  const sorted = [...facts].sort((a, b) => ms(clinicalAt(b)) - ms(clinicalAt(a)))
  const seen = new Set<string>()
  let enc = 0
  return sorted.filter(f => {
    if (state.get(f.id) === 'ghost') return true
    if (f.type === 'Observation') { if (seen.has(f.label)) return false; seen.add(f.label) }
    if (f.type === 'Encounter' && ++enc > 3) return false
    return true
  })
}
