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
  const body = await request.json().catch(() => null)
  const remote = body?.registeredPhone === true
  const url = remote ? '' : body?.endpoint
  if (typeof url !== 'string' || url.length > 2048)
    return new Response(null, { status: 400 })
  const client = await createClient()
  const { data, error } = remote
    ? await client.rpc('ll_test_iphone')
    : await client.rpc('ll_test_device', { url })
  if (remote && data?.count !== undefined)
    return new Response(null, { status: data.count ? 409 : 404 })
  if (error || !data) return new Response(null, { status: error ? 403 : 429 })
  const status = await sendPush(
    data,
    {
      title: 'LoadLight',
      body: 'Test notification from LoadLight',
      tag: 'test',
    },
    300,
  )
  return new Response(null, {
    status: status === 'sent' ? 204 : status === 'gone' ? 410 : 503,
  })
}
