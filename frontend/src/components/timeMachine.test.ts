import { describe, expect, it } from 'vitest'
import type { GraphEdge, GraphNode } from '../types'
import { buildSteps, graphAt, isLate } from './timeMachine'

// One patient: a medication order changed in November, a review decided on Dec 1, and a penicillin
// allergy that happened Nov 20 but only reached MedContext on Dec 5, which made the review stale.
const node = (id: string, type: string, data: Record<string, any>): GraphNode => ({ id, type, label: id, data })
const nodes: GraphNode[] = [
  node('pt', 'Patient', {}),
  node('med-v1', 'MedicationOrder', { effective_at: '2026-10-01T09:00:00Z', ingested_at: '2026-10-01T09:05:00Z' }),
  node('med-v2', 'MedicationOrder', { effective_at: '2026-11-15T09:00:00Z', ingested_at: '2026-11-15T09:05:00Z' }),
  node('allergy', 'Allergy', { effective_at: '2026-11-20T10:00:00Z', ingested_at: '2026-12-05T08:00:00Z' }),
  node('review', 'Decision', { created_at: '2026-12-01T12:00:00Z', status: 'STALE', agent_id: 'medication_review' }),
  node('chg', 'ChangeEvent', { at: '2026-12-05T08:00:00Z' }),
]
const edges: GraphEdge[] = [
  { source: 'pt', target: 'med-v1', type: 'HAS_MEDICATION_ORDER' },
  { source: 'pt', target: 'med-v2', type: 'HAS_MEDICATION_ORDER' },
  { source: 'pt', target: 'allergy', type: 'HAS_ALLERGY' },
  { source: 'med-v2', target: 'med-v1', type: 'SUPERSEDES' },
  { source: 'chg', target: 'review', type: 'INVALIDATES' },
]
const at = (t: string) => {
  const g = graphAt(nodes, edges, t)
  return { ids: g.nodes.map(n => n.id), state: g.state, status: g.nodes.find(n => n.id === 'review')?.data.status }
}

describe('time machine', () => {
  it('flags a fact that arrived more than a day after it happened', () => {
    expect(isLate(nodes.find(n => n.id === 'allergy')!)).toBe(true)
    expect(isLate(nodes.find(n => n.id === 'med-v1')!)).toBe(false)
  })

  it('shows the old medication version until the new one arrives', () => {
    expect(at('2026-11-01T00:00:00Z').ids).toContain('med-v1')
    expect(at('2026-11-01T00:00:00Z').ids).not.toContain('med-v2')
    expect(at('2026-11-16T00:00:00Z').ids).toEqual(expect.arrayContaining(['med-v2']))
    expect(at('2026-11-16T00:00:00Z').ids).not.toContain('med-v1')
  })

  it('shows the allergy as not yet known when the agent decided', () => {
    const view = at('2026-12-02T00:00:00Z')
    expect(view.state.get('allergy')).toBe('ghost')
    expect(view.status).toBe('PENDING_REVIEW')
  })

  it('marks the decision stale only once the allergy arrives', () => {
    const view = at('2026-12-06T00:00:00Z')
    expect(view.state.get('allergy')).toBe('known')
    expect(view.status).toBe('STALE')
    expect(view.ids).toContain('chg')
  })

  it('hides the decision before it was made', () => {
    expect(at('2026-11-30T00:00:00Z').ids).not.toContain('review')
  })

  it('orders steps in time, with the late arrival after the decision', () => {
    const steps = buildSteps(nodes)
    const times = steps.map(s => Date.parse(s.t))
    expect(times).toEqual([...times].sort((a, b) => a - b))
    const decided = steps.findIndex(s => s.kind === 'decision')
    const arrived = steps.findIndex(s => s.kind === 'arrival' && s.label === 'allergy arrives')
    expect(decided).toBeGreaterThanOrEqual(0)
    expect(arrived).toBeGreaterThan(decided)
  })
})
