import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

const probe = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ limit: () => ({ abortSignal: probe }) }) }),
  }),
}))

afterEach(() => {
  probe.mockReset()
  vi.restoreAllMocks()
})

describe('database health', () => {
  it.each([0, 503])('retries transient status %i once', async status => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    probe.mockResolvedValueOnce({ status, error: { code: '' } }).mockResolvedValueOnce({ error: null })
    expect(await (await GET()).json()).toMatchObject({ status: 'ok', attempts: 2 })
  })
  it('does not hide a rejected login or leak a database message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    probe.mockResolvedValue({ status: 401, error: { code: 'PGRST301', message: 'private' } })
    const body = await (await GET()).json()
    expect(body).toMatchObject({ status: 'degraded', attempts: 1 })
    expect(JSON.stringify([body, warn.mock.calls])).not.toContain('private')
  })
  it('keeps reporting repeated outages', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    probe.mockResolvedValue({ status: 503, error: { code: 'unavailable' } })
    expect(await (await GET()).json()).toMatchObject({ db: 'degraded', attempts: 2 })
  })
})
