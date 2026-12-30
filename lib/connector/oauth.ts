import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'

export const issuer = 'https://loadlight.vercel.app'
export const resource = issuer + '/api/mcp'
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
export const clientId = 'loadlight-chatgpt'
export const claudeCallback = 'https://claude.ai/api/mcp/auth_callback'
export const claudeId = 'loadlight-claude'
export const clients = [
  { id: clientId, redirect: callback, name: 'ChatGPT' },
  { id: claudeId, redirect: claudeCallback, name: 'Claude' },
]
export const authParams = z
  .object({
    client_id: z.enum([clientId, claudeId]),
    redirect_uri: z.enum([callback, claudeCallback]),
    response_type: z.literal('code'),
    code_challenge_method: z.literal('S256'),
    code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    state: z.string().min(1).max(2048),
    scope: z.literal('tasks').optional(),
    resource: z.literal(resource).optional(),
  })
  .refine((p) =>
    clients.some((c) => c.id === p.client_id && c.redirect === p.redirect_uri),
  )
export const metadata = {
  resource,
  authorization_servers: [issuer],
  scopes_supported: ['tasks'],
}
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}
export function unauthorized() {
  return new Response(null, {
    status: 401,
    headers: {
      'WWW-Authenticate':
        'Bearer resource_metadata="' +
        issuer +
        '/.well-known/oauth-protected-resource/api/mcp", scope="tasks"',
      'Cache-Control': 'no-store',
    },
  })
}
export async function rpc(op: string, credential: string, args: unknown = {}) {
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  )
  const { data, error } = await db.rpc('ll_connector', { op, credential, args })
  if (error) throw new Error('Connector unavailable')
  return data
}
