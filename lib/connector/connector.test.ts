import { expect, it, vi } from 'vitest'
import { POST } from '@/app/api/mcp/route'
import { POST as register } from '@/app/api/oauth/register/route'
import { POST as token } from '@/app/api/oauth/token/route'
import { PATCH } from '@/app/api/v1/tasks/route'
import { rpc, callback, clientId, resource } from './oauth'
vi.mock('./oauth', async (original) => ({
  ...(await original<typeof import('./oauth')>()),
  rpc: vi.fn(),
}))
const req = (body: unknown, authenticated = false) =>
  new Request(resource, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      ...(authenticated ? { authorization: 'Bearer test' } : {}),
    },
    body: JSON.stringify(body),
  })
const call = (name: string, args: unknown) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
})
it('allows tool discovery without task data', async () => {
  const response = await POST(
    req({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  )
  const { result } = await response.json()
  expect(result.tools.map((t: { name: string }) => t.name)).toEqual([
    'list_tasks',
    'add_task',
    'complete_task',
    'delete_task',
  ])
  expect(result.tools[0].annotations.readOnlyHint).toBe(true)
  expect(result.tools[3].annotations).toMatchObject({
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
  })
})
it('challenges unauthenticated calls and refuses untrusted origins', async () => {
  const request = req(call('list_tasks', {}))
  expect((await POST(request)).status).toBe(401)
  const other = req(call('list_tasks', {}), true)
  other.headers.set('origin', 'https://invalid.example')
  expect((await POST(other)).status).toBe(403)
})
it('validates writes and passes only task data to the RPC', async () => {
  vi.mocked(rpc).mockResolvedValueOnce({ id: 'created' })
  const response = await POST(
    req(call('add_task', { name: ' Лекции ', estimated_minutes: 30 }), true),
  )
  expect((await response.json()).result.structuredContent.id).toBe('created')
  expect(rpc).toHaveBeenCalledWith('add_task', 'test', {
    name: 'Лекции',
    estimated_minutes: 30,
  })
  expect(
    (await PATCH(req({ user_id: 'other', id: crypto.randomUUID() }, true)))
      .status,
  ).toBe(400)
  await expect(
    (await POST(req(call('add_task', { name: '  ' }), true)))
      .json()
      .then((x) => x.result.isError),
  ).resolves.toBe(true)
})
it('archives one task by ID through the authenticated delete tool', async () => {
  const id = crypto.randomUUID()
  const args = { id }
  vi.mocked(rpc).mockClear()
  expect((await POST(req(call('delete_task', args)))).status).toBe(401)
  const invalid = await POST(req(call('delete_task', { id: 'all' }), true))
  expect((await invalid.json()).result.isError).toBe(true)
  expect(rpc).not.toHaveBeenCalled()

  vi.mocked(rpc).mockResolvedValueOnce({ id, status: 'archived' })
  const response = await POST(req(call('delete_task', args), true))
  expect((await response.json()).result.structuredContent).toEqual({
    id,
    status: 'archived',
  })
  expect(rpc).toHaveBeenCalledExactlyOnceWith('delete_task', 'test', args)
})
it('rejects foreign redirects and resources', async () => {
  expect(
    (await register(req({ redirect_uris: [callback + '.evil'] }))).status,
  ).toBe(400)
  const p = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: 'x',
    resource: 'https://example.com',
  })
  expect(
    (await token(new Request(resource, { method: 'POST', body: p }))).status,
  ).toBe(400)
})
