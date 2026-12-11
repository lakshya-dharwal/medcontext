import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from './api'

const respond = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

afterEach(() => vi.unstubAllGlobals())

describe('api client', () => {
  it('sends the reviewer and the expected version when approving', async () => {
    const fetchMock = respond(200, { id: 'dec_1', status: 'APPROVED' })
    vi.stubGlobal('fetch', fetchMock)
    await api.approve('dec_1', 2)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/v1/decisions/dec_1/approve')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ reviewer: 'demo.reviewer', expected_version: 2 })
  })

  it('raises ApiError with the server body when an approval is blocked', async () => {
    vi.stubGlobal('fetch', respond(409, { reason: 'status_stale' }))
    const err = await api.approve('dec_1', 1).catch(e => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(409)
    expect(err.body).toEqual({ reason: 'status_stale' })
  })
})
