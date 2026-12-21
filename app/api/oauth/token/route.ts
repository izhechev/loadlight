import { callback, clientId, json, resource, rpc } from '@/lib/connector/oauth'
export async function POST(req: Request) {
  const p = new URLSearchParams(await req.text())
  const op = p.get('grant_type')
  const code = op === 'authorization_code'
  const token = p.get(code ? 'code' : 'refresh_token')
  if (
    p.get('client_id') !== clientId ||
    !token ||
    (!code && op !== 'refresh_token') ||
    (code && p.get('redirect_uri') !== callback) ||
    (p.has('resource') && p.get('resource') !== resource) ||
    (p.has('scope') && p.get('scope') !== 'tasks')
  )
    return json({ error: 'invalid_request' }, 400)
  try {
    const data = await rpc(op, token, { verifier: p.get('code_verifier') })
    return data ? json(data) : json({ error: 'invalid_grant' }, 400)
  } catch {
    return json({ error: 'temporarily_unavailable' }, 503)
  }
}
