import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { tools, bearer, execute, type Op } from '@/lib/connector/tasks'
import { issuer, json, unauthorized } from '@/lib/connector/oauth'

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  if (
    origin &&
    origin !== issuer &&
    origin !== 'https://chatgpt.com' &&
    origin !== 'https://claude.ai'
  )
    return json({ error: 'Forbidden' }, 403)
  const token = bearer(req)
  // Challenge during the initial handshake so clients can start OAuth before the first tool call.
  if (!token) return unauthorized()
  const body = await req.json().catch(() => null)
  if (!body || Array.isArray(body))
    return json({ error: 'Invalid request' }, 400)
  let expired = false
  const server = new McpServer({ name: 'LoadLight', version: '1.0.0' })
  for (const name of Object.keys(tools) as Op[]) {
    const { description, schema } = tools[name]
    server.registerTool(
      name,
      {
        description,
        inputSchema: schema.shape,
        annotations: {
          readOnlyHint:
            name === 'list_tasks' ||
            name === 'preview_todoist_import' ||
            name === 'preview_todoist_sync',
          destructiveHint:
            name === 'complete_task' ||
            name === 'delete_task' ||
            name === 'sync_todoist_tasks' ||
            name === 'set_task_reminder' ||
            name === 'reschedule_task' ||
            name === 'complete_recurring_task',
          openWorldHint: false,
          idempotentHint: name !== 'add_task',
        },
        _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['tasks'] }] },
      },
      async (args: unknown) => {
        const result = await execute(name, token, args)
        if (!result) {
          expired = true
          return {
            isError: true,
            content: [{ type: 'text' as const, text: 'Reconnect LoadLight.' }],
          }
        }
        return {
          isError: !!result.error,
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          structuredContent: result,
        }
      },
    )
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  const response = await transport.handleRequest(req, { parsedBody: body })
  if (expired) return unauthorized()
  response.headers.set('Cache-Control', 'no-store')
  return response
}
export function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
