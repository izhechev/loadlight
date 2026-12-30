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
it('allows authenticated tool discovery without task data', async () => {
  const response = await POST(
    req({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, true),
  )
  const { result } = await response.json()
  expect(result.tools.map((t: { name: string }) => t.name)).toEqual([
    'list_tasks',
    'add_task',
    'complete_task',
    'delete_task',
    'preview_todoist_import',
    'import_todoist_tasks',
    'preview_todoist_sync',
    'sync_todoist_tasks',
    'set_task_reminder',
    'reschedule_task',
    'complete_recurring_task',
  ])
  expect(result.tools[4].annotations.readOnlyHint).toBe(true)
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

it.each(['initialize', 'tools/list'])(
  'starts OAuth on anonymous %s',
  async (method) => {
    const response = await POST(req({ jsonrpc: '2.0', id: 1, method }))
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain(
      '.well-known/oauth-protected-resource/api/mcp',
    )
  },
)
it('challenges expired credentials without retrying the tool', async () => {
  vi.mocked(rpc).mockResolvedValueOnce(null)
  expect((await POST(req(call('list_tasks', {}), true))).status).toBe(401)
})

it('runs add, list, complete and list again through the MCP transport', async () => {
  const id = crypto.randomUUID()
  const task = { name: 'Temporary connector check', estimated_minutes: 5 }
  const run = async (name: string, args: unknown) => {
    const response = await POST(req(call(name, args), true))
    expect(response.status).toBe(200)
    return (await response.json()).result.structuredContent
  }
  vi.mocked(rpc)
    .mockResolvedValueOnce({ id, status: 'active' })
    .mockResolvedValueOnce({ tasks: [{ id, ...task }] })
    .mockResolvedValueOnce({ id, status: 'completed' })
    .mockResolvedValueOnce({ tasks: [] })
  expect((await run('add_task', task)).id).toBe(id)
  expect((await run('list_tasks', {})).tasks[0].id).toBe(id)
  expect((await run('complete_task', { id })).status).toBe('completed')
  expect((await run('list_tasks', {})).tasks).toEqual([])
})

it('previews Todoist tasks without inventing deadlines or executing imports', async () => {
  const tasks = [
    {
      todoist_id: 'A1',
      name: 'Morning walk',
      start_date: '2027-01-03T08:30',
      description: 'Park',
      labels: ['outside'],
      priority: 2,
      project: 'Life',
      section: 'Fitness',
      parent_id: 'Z9',
      recurring: 'weekly',
      repeat_rule: 'every Sunday',
    },
  ]
  vi.mocked(rpc)
    .mockClear()
    .mockResolvedValueOnce({ results: [{ status: 'ready' }] })
  const response = await POST(
    req(call('preview_todoist_import', { tasks }), true),
  )
  expect(
    (await response.json()).result.structuredContent.results[0].status,
  ).toBe('ready')
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    'preview_todoist_import',
    'test',
    { tasks },
  )
})
it('refuses imports without source IDs and oversized batches', async () => {
  vi.mocked(rpc).mockClear()
  for (const tasks of [
    [{ name: 'missing' }],
    Array(51).fill({ name: 'x', todoist_id: '1' }),
  ]) {
    expect(
      (
        await (
          await POST(req(call('import_todoist_tasks', { tasks }), true))
        ).json()
      ).result.isError,
    ).toBe(true)
  }
  expect(rpc).not.toHaveBeenCalled()
})
it('previews moved schedules and matching alerts without creating tasks', async () => {
  const tasks = [
    {
      todoist_id: 'a',
      name: 'Review',
      repeat_rule: 'every mon,fri',
      start_date: '2027-01-01T11:00',
      deadline: '2027-01-01T11:00',
    },
  ]
  vi.mocked(rpc)
    .mockClear()
    .mockResolvedValueOnce({ results: [{ todoist_id: 'a', status: 'ready' }] })
  const r = await POST(req(call('preview_todoist_import', { tasks }), true))
  expect((await r.json()).result.structuredContent.results[0]).toMatchObject({
    next_scheduled: '2027-01-04T11:00',
    alerts: ['2027-01-01T11:00'],
  })
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    'preview_todoist_import',
    'test',
    { tasks: [{ ...tasks[0], recurring: 'weekly' }] },
  )
})

it('requires a prior schedule and refuses unrelated writes on sync', async () => {
  const item = { todoist_id: 'a', due_date: '2026-12-23T09:00:00Z' }
  for (const invalid of [
    item,
    { ...item, expected_start: null, deadline: null },
  ]) {
    const response = await POST(
      req(
        call('sync_todoist_tasks', {
          time_zone: 'Europe/Sofia',
          schedules: [invalid],
        }),
        true,
      ),
    )
    expect((await response.json()).result.isError).toBe(true)
  }
  const input = {
    time_zone: 'Europe/Sofia',
    schedules: [{ ...item, expected_start: null }],
  }
  for (const name of ['preview_todoist_sync', 'sync_todoist_tasks']) {
    vi.mocked(rpc).mockResolvedValueOnce({ results: [] })
    await POST(req(call(name, input), true))
    expect(rpc).toHaveBeenLastCalledWith(name, 'test', input)
  }
})

it('sets custom, off and default reminders via MCP and rejects invalid leads', async () => {
  const id = crypto.randomUUID()
  for (const reminder_minutes of [1, 23, 10080, 0, null]) {
    const input = { id, reminder_minutes }
    vi.mocked(rpc).mockResolvedValueOnce(input)
    const result = await POST(req(call('set_task_reminder', input), true))
    expect((await result.json()).result.structuredContent).toEqual(input)
    expect(rpc).toHaveBeenLastCalledWith('set_task_reminder', 'test', input)
  }
  for (const reminder_minutes of [undefined, -1, 55.5, 10081]) {
    const result = await POST(
      req(call('set_task_reminder', { id, reminder_minutes }), true),
    )
    expect((await result.json()).result.isError).toBe(true)
  }
  const input = {
    name: 'Exam',
    start_date: '2027-01-03T08:30',
    reminder_minutes: 42,
  }
  vi.mocked(rpc).mockResolvedValueOnce({ id })
  await POST(req(call('add_task', input), true))
  expect(rpc).toHaveBeenLastCalledWith('add_task', 'test', input)
})

it.each([
  ['chill', 120],
  ['average', 240],
  ['beast', 360],
] as const)(
  'reports %s days at the inclusive limit across pages',
  async (mode, threshold) => {
    for (const gap of [0, 1]) {
      const candidates = [
        {
          name: 'Scheduled and due',
          start_date: '2027-01-02T09:00:00Z',
          deadline: '2027-01-02',
          estimated_minutes: threshold - 30 - gap,
        },
        { name: 'Overdue', deadline: '2027-01-01' },
        { name: 'Tomorrow', start_date: '2027-01-03' },
      ]
      const input = { time_zone: 'Europe/Sofia' }
      vi.mocked(rpc).mockResolvedValueOnce({
        tasks: [],
        workload_input: { ...input, date: '2027-01-02', mode, candidates },
      })
      const response = await POST(req(call('list_tasks', input), true))
      const result = (await response.json()).result.structuredContent
      expect(result.daily_workload).toMatchObject({
        task_count: 2,
        minutes: threshold - gap,
        heavy: !gap,
        threshold_minutes: threshold,
        assumed_30_minutes: 1,
      })
      expect(result.workload_input).toBeUndefined()
      expect(rpc).toHaveBeenLastCalledWith('list_tasks', 'test', input)
    }
  },
)

it('reschedules with original timestamps and only requested edits', async () => {
  const base = {
    id: crypto.randomUUID(),
    expected_start: '2027-01-03T08:30:00+00:00',
    expected_deadline: null,
  }
  for (const change of [
    { start_date: '2027-01-04T08:30' },
    { deadline: '2027-01-05' },
    { start_date: null },
  ]) {
    const input = { ...base, ...change }
    vi.mocked(rpc).mockResolvedValueOnce({ id: base.id })
    const response = await POST(req(call('reschedule_task', input), true))
    expect((await response.json()).result.structuredContent.id).toBe(base.id)
    expect(rpc).toHaveBeenLastCalledWith('reschedule_task', 'test', input)
  }
  vi.mocked(rpc).mockClear()
  for (const change of [
    {},
    { deadline: '2027-02-29' },
    { start_date: '2027-01-04T08:30Z' },
    { deadline: null, expected_start: undefined },
    { start_date: '2027-01-04T08:30+02:00' },
  ]) {
    const response = await POST(
      req(call('reschedule_task', { ...base, ...change }), true),
    )
    expect((await response.json()).result.isError).toBe(true)
  }
  expect(rpc).not.toHaveBeenCalled()
})

it('calculates the next repeat on the server and stops on a replay', async () => {
  const args = {
    id: crypto.randomUUID(),
    expected_start: '2030-01-03T22:00:00+00:00',
    expected_deadline: null,
    time_zone: 'Europe/Sofia',
  }
  const current = {
    anchor: args.expected_start,
    wall_now: '2030-01-03T21:59:00Z',
    cadence: 'daily',
    snapshot: { cadence: 'daily' },
  }
  vi.mocked(rpc)
    .mockResolvedValueOnce(current)
    .mockResolvedValueOnce({ status: 'completed' })
  const run = async () =>
    (
      await (
        await POST(req(call('complete_recurring_task', args), true))
      ).json()
    ).result.structuredContent
  expect(await run()).toEqual({ status: 'completed' })
  expect(rpc).toHaveBeenLastCalledWith('complete_recurring_task', 'test', {
    ...args,
    snapshot: current.snapshot,
    next: '2030-01-04T22:00:00.000Z',
  })
  vi.mocked(rpc).mockResolvedValueOnce({ status: 'already_completed' })
  expect(await run()).toEqual({ status: 'already_completed' })
  expect(rpc).toHaveBeenLastCalledWith('read_occurrence', 'test', args)
  vi.mocked(rpc).mockResolvedValueOnce({ ...current, rule: 'unsupported' })
  expect((await run()).error).toMatch(/Unsupported/)
  expect(rpc).toHaveBeenLastCalledWith('read_occurrence', 'test', args)
})

it('binds Claude authorization and token exchange to its exact callback', async () => {
  const { authParams, claudeCallback, claudeId } = await import('./oauth')
  const registration = await register(req({ redirect_uris: [claudeCallback] }))
  expect(await registration.json()).toMatchObject({
    client_id: claudeId,
    redirect_uris: [claudeCallback],
  })
  const params = {
    client_id: claudeId,
    redirect_uri: claudeCallback,
    state: 'test',
    response_type: 'code',
    code_challenge: 'a'.repeat(43),
    code_challenge_method: 'S256',
  }
  expect(authParams.safeParse(params).success).toBe(true)
  expect(
    authParams.safeParse({ ...params, redirect_uri: callback }).success,
  ).toBe(false)
  expect(authParams.safeParse({ ...params, client_id: clientId }).success).toBe(
    false,
  )
  const exchange = (redirect_uri: string) =>
    token(
      new Request(resource, {
        method: 'POST',
        body: new URLSearchParams({
          client_id: claudeId,
          grant_type: 'authorization_code',
          code: 'test',
          code_verifier: 'b'.repeat(43),
          redirect_uri,
        }),
      }),
    )
  vi.mocked(rpc).mockClear()
  expect((await exchange(callback)).status).toBe(400)
  expect(rpc).not.toHaveBeenCalled()
  vi.mocked(rpc).mockResolvedValueOnce({ access_token: 'test' })
  expect((await exchange(claudeCallback)).status).toBe(200)
  expect(rpc).toHaveBeenCalledWith('authorization_code', 'test', {
    client_id: claudeId,
    verifier: 'b'.repeat(43),
  })
})
