// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/Toast'
import { ApiError } from '../services/api'
import type { Decision } from '../types'
import DecisionDetail from './DecisionDetail'

const mocks = vi.hoisted(() => ({ decision: vi.fn(), approve: vi.fn(), reject: vi.fn(), revalidate: vi.fn() }))
vi.mock('../services/api', async importOriginal => {
  const real = await importOriginal<typeof import('../services/api')>()
  return { ...real, api: { ...real.api, ...mocks } }
})

const decision = (over: Partial<Decision> = {}): Decision => ({
  id: 'dec_v1', patient_id: 'pt-maria', agent_id: 'medication_review', run_id: 'run_1', context_id: 'ctx_1',
  context_revision: 2, title: 'Medication review: no critical discrepancies documented', summary: 'Reviewed 3 medications',
  findings: [], status: 'PENDING_REVIEW', version: 1, created_at: '2026-12-09T10:00:00Z', updated_at: '2026-12-09T10:00:00Z',
  requires_review: true, abstained: false, watch_domains: ['allergies', 'medications'], evidence_ids: [],
  freshness: { fresh: true, changes_since_context: [] }, ...over,
})
const stale = () => decision({
  status: 'STALE', stale_reason: 'added AllergyIntolerance: Penicillin allergy',
  freshness: { fresh: false, changes_since_context: [{ id: 'chg_1', summary: 'added AllergyIntolerance: Penicillin allergy', revision: 3 }] },
})

function show(id = 'dec_v1') {
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={[`/app/decisions/${id}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes><Route path="/app/decisions/:id" element={<DecisionDetail />} /></Routes>
      </MemoryRouter>
    </ToastProvider>,
  )
}

beforeEach(() => Object.values(mocks).forEach(m => m.mockReset()))
afterEach(cleanup)

describe('decision page', () => {
  it('shows why a stale decision is blocked and offers a re-run', async () => {
    mocks.decision.mockResolvedValue(stale())
    show()
    expect(await screen.findByText(/Approval blocked: patient context changed/)).toBeTruthy()
    expect(screen.getByText(/Penicillin allergy/, { selector: 'li' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Re-evaluate/ })).toBeTruthy()
    expect(screen.getByText('Outdated')).toBeTruthy()
  })

  it('shows no block or re-run for a fresh pending decision', async () => {
    mocks.decision.mockResolvedValue(decision())
    show()
    expect(await screen.findByText('Fresh')).toBeTruthy()
    expect(screen.queryByText(/Approval blocked/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Re-evaluate/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Approve/ })).toBeTruthy()
  })

  it('surfaces a 409 from Approve as a blocked approval', async () => {
    mocks.decision.mockResolvedValue(decision())
    mocks.approve.mockRejectedValue(new ApiError(409, { reason: 'status_stale' }))
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }))
    await waitFor(() => expect(mocks.approve).toHaveBeenCalledWith('dec_v1', 1))
    expect(await screen.findByText(/Approval blocked: patient context changed/)).toBeTruthy()
    expect(await screen.findByText('status_stale')).toBeTruthy()
  })

  it('opens the new version after a re-run', async () => {
    const v2 = decision({ id: 'dec_v2', version: 2, title: 'Medication review: 1 critical discrepancy', context_revision: 3 })
    mocks.decision.mockImplementation(async (id: string) => (id === 'dec_v2' ? v2 : stale()))
    mocks.revalidate.mockResolvedValue({ previous: stale(), decision: v2 })
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Re-evaluate/ }))
    expect(await screen.findByText('Medication review: 1 critical discrepancy')).toBeTruthy()
    expect(mocks.decision).toHaveBeenLastCalledWith('dec_v2')
  })

  it('offers no actions on an approved decision', async () => {
    mocks.decision.mockResolvedValue(decision({ status: 'APPROVED' }))
    show()
    await screen.findByText('Fresh')
    expect(screen.queryByRole('button', { name: /Approve|Reject|Re-evaluate/ })).toBeNull()
  })
})
