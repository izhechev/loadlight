import { clients, json } from '@/lib/connector/oauth'
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const client = clients.find((c) => c.redirect === body?.redirect_uris?.[0])
  if (
    !Array.isArray(body?.redirect_uris) ||
    body.redirect_uris.length !== 1 ||
    !client
  )
    return json({ error: 'invalid_redirect_uri' }, 400)
  return json(
    {
      client_id: client.id,
      redirect_uris: [client.redirect],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: 'tasks',
    },
    201,
  )
}
