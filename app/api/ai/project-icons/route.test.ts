import { expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ access: vi.fn(), gemini: vi.fn(), groq: vi.fn() }))
vi.mock('@/lib/ai/server', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/ai/server')>(),
  getGeminiAccess: mocks.access, fetchGemini: mocks.gemini, fetchGroq: mocks.groq, recordAiCall: vi.fn(),
}))
function request(payload: unknown) {
  return new Request('https://example.test/api/ai/project-icons', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })
}
function reply(icons: unknown[]) {
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ icons }) }] } }] })
}
it('rejects extra task data before consuming quota', async () => {
  expect((await POST(request({ names: ['Music'], notes: 'private' }))).status).toBe(400)
  expect(mocks.access).not.toHaveBeenCalled()
})
it('skips AI without background access', async () => {
  mocks.access.mockResolvedValue(null)
  expect(await (await POST(request({ names: ['Music'] }))).json()).toEqual({ icons: [] })
  expect(mocks.access).toHaveBeenCalledWith('background')
  expect(mocks.gemini).not.toHaveBeenCalled()
})
it('falls back to Groq when Gemini returns an invalid motif or count', async () => {
  mocks.access.mockResolvedValue({ apiKey: 'example', groqKey: 'example' })
  mocks.gemini.mockResolvedValueOnce(reply([{ motif: 'invalid', color: 'red', accent: 'blue' }])).mockResolvedValueOnce(reply([]))
  const icons = [{ motif: 'music', color: 'purple', accent: 'blue' }]
  mocks.groq.mockResolvedValue(reply(icons))
  expect(await (await POST(request({ names: ['Music'] }))).json()).toEqual({ icons })
})
