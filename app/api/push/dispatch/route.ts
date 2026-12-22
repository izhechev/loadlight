import { createClient } from '@supabase/supabase-js'
import type webpush from 'web-push'
import { sendPush } from '@/lib/push'
import { z } from 'zod'

interface Delivery {
  endpoint: string
  keys: webpush.PushSubscription['keys']
  receipt: string
  name: string
  kind: 'start' | 'deadline'
  instant: string
  zone: string
  task: string
}

export async function POST(request: Request) {
  const ticket = z
    .uuid()
    .safeParse((await request.json().catch(() => null))?.ticket)
  if (!ticket.success) return new Response(null, { status: 403 })
  const config = process.env.LOADLIGHT_PUSH_KEYS
  if (!config) return new Response(null, { status: 503 })
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  const { data, error } = await db.rpc('ll_claim_push', { ticket: ticket.data })
  if (!data) return new Response(null, { status: error ? 503 : 403 })
  const results = await Promise.all(
    (data as Delivery[]).map(
      async ({ endpoint, keys, receipt, name, instant, zone, task, kind }) => {
        try {
          const due = new Date(instant)
          const ttl = Math.floor((due.getTime() - Date.now()) / 1000)
          if (ttl < 1) return { receipt }
          const body =
            (kind === 'start' ? 'Starts ' : 'Due ') +
            due.toLocaleString('en-GB', {
              timeZone: zone,
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })
          const status = await sendPush(
            { endpoint, keys },
            { title: name.slice(0, 200), body, tag: task + '-' + instant },
            ttl,
          )
          return status === 'retry'
            ? null
            : { receipt, gone: status === 'gone' }
        } catch {
          return null
        }
      },
    ),
  )
  const finished = await db.rpc('ll_finish_push', {
    results: results.filter(Boolean),
  })
  return new Response(null, { status: finished.error ? 503 : 204 })
}
