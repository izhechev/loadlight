import { expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as start } from '@/app/auth/mac/route'
import { GET as callback } from '@/app/auth/callback/route'
import { macAlerts } from './mac'
import type { Task } from './data/tasks'

const now = new Date('2030-01-04T07:00').getTime()
const task = { id: 'one', name: 'Study', status: 'active', startDate: '2030-01-04T09:00:00+00:00', deadline: '2030-01-04T09:00', estimatedMinutes: 240 } as Task

it('deduplicates starts and deadlines and respects local time and overrides', () => {
  const alerts = macAlerts([{ ...task, reminderMinutes: 17 }], 15, 'beast', now, true)
  expect(alerts).toHaveLength(1)
  expect(alerts[0].fire).toBe(new Date('2030-01-04T08:43').getTime())
  expect(macAlerts([task], 15, 'average', now, true).map(a => a.title)).toEqual(['Heavy day ahead', 'Study'])
  expect(macAlerts([task], 15, 'average', now, false)[0].fire).toBe(new Date('2030-01-04T08:45').getTime())
})
it('skips disabled, snoozed, completed, inbox, past and date-only events', () => {
  for (const change of [{ reminderMinutes: 0 }, { snoozedUntil: now + 86400000 }, { status: 'completed' as const }, { inbox: true },
    { startDate: '2030-01-04T00:00:00Z', deadline: '2030-01-04T23:59:59.999Z' }, { startDate: '2030-01-04', deadline: '2030-01-02T09:00' }]) {
    expect(macAlerts([{ ...task, ...change }],15,'average',now,false)).toEqual([])
  }
})
it('keeps the Google callback fixed and passes the code back to the Mac session only', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://example.supabase.co')
  try {
    const state = crypto.randomUUID()
    const base = 'https://loadlight.vercel.app/auth/'
    expect(start(new NextRequest(base+'mac?state=bad')).status).toBe(400)
    const result = start(new NextRequest(base+'mac?state='+state+'&challenge='+'a'.repeat(43)))
    const url = new URL(result.headers.get('location')!)
    expect(url.searchParams.get('redirect_to')).toBe(base+'callback')
    expect(url.searchParams.get('code_challenge_method')).toBe('s256')
    expect(result.cookies.get('__Host-ll-mac')?.httpOnly).toBe(true)
    const response = await callback(new NextRequest(base+'callback?code=example', { headers: { cookie:'__Host-ll-mac='+state } }))
    expect(response.headers.get('location')).toBe('loadlight-mac://signin?state='+state+'&code=example')
    expect(response.cookies.get('__Host-ll-mac')?.maxAge).toBe(0)
  } finally { vi.unstubAllEnvs() }
})
