import { clients, json, resource, rpc } from '@/lib/connector/oauth'
export async function POST(req: Request) {
  const p = new URLSearchParams(await req.text())
  const op = p.get('grant_type')
  const code = op === 'authorization_code'
  const token = p.get(code ? 'code' : 'refresh_token')
  const client = clients.find((c) => c.id === p.get('client_id'))
  if (
    !client ||
    !token ||
    (!code && op !== 'refresh_token') ||
    (code && p.get('redirect_uri') !== client.redirect) ||
    (p.has('resource') && p.get('resource') !== resource) ||
    (p.has('scope') && p.get('scope') !== 'tasks')
  )
    return json({ error: 'invalid_request' }, 400)
  try {
    const data = await rpc(op, token, {
      client_id: client.id,
      verifier: p.get('code_verifier'),
    })
    return data ? json(data) : json({ error: 'invalid_grant' }, 400)
  } catch {
    return json({ error: 'temporarily_unavailable' }, 503)
  }
}
