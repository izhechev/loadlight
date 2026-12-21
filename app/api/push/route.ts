import { createClient } from '@/lib/supabase/server'
import { sendPush } from '@/lib/push'

export function GET() {
  const keys = process.env.LOADLIGHT_PUSH_KEYS
  if (!keys) return new Response(null, { status: 503 })
  return Response.json({ publicKey: JSON.parse(keys).publicKey })
}

export async function POST(request: Request) {
  if (
    request.headers.get('origin') !== new URL(request.url).origin ||
    request.headers.get('content-type') !== 'application/json'
  )
    return new Response(null, { status: 403 })
  const url = (await request.json().catch(() => null))?.endpoint
  if (typeof url !== 'string' || url.length > 2048)
    return new Response(null, { status: 400 })
  const client = await createClient()
  const { data, error } = await client.rpc('ll_test_device', { url })
  if (error || !data) return new Response(null, { status: error ? 403 : 429 })
  const status = await sendPush(
    data,
    {
      title: 'LoadLight',
      body: 'Your iPhone reminders are working.',
      tag: 'test',
    },
    60,
  )
  return new Response(null, {
    status: status === 'sent' ? 204 : status === 'gone' ? 410 : 503,
  })
}
