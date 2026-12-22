import { expect, it, vi } from 'vitest'
import { POST } from './route'
const { rpc, send } = vi.hoisted(() => ({ rpc: vi.fn(), send: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ rpc }) }))
vi.mock('@/lib/push', () => ({ sendPush: send }))
const origin = 'https://loadlight.vercel.app'
const testPhone = (source = origin) => POST(new Request(origin + '/api/push', {
  method: 'POST', headers: { origin: source, 'content-type': 'application/json' },
  body: JSON.stringify({ registeredPhone: true, endpoint: 'ignored' }),
}))
it('requires a same-origin request and a single registered device outside cooldown', async () => {
  expect((await testPhone('https://example.com')).status).toBe(403)
  for (const [data, status] of [[{ count: 0 }, 404], [{ count: 2 }, 409], [null, 429]]) {
    rpc.mockResolvedValueOnce({ data })
    expect((await testPhone()).status).toBe(status)
  }
  expect(send).not.toHaveBeenCalled()
})
it('uses only the signed-in device and reports provider acceptance', async () => {
  const sub = { endpoint: 'https://web.push.apple.com/test' }
  rpc.mockResolvedValueOnce({ data: sub })
  send.mockResolvedValueOnce('sent')
  expect((await testPhone()).status).toBe(204)
  expect(rpc).toHaveBeenLastCalledWith('ll_test_iphone')
  expect(send).toHaveBeenCalledWith(sub, expect.objectContaining({ tag: 'test' }), 300)
})
