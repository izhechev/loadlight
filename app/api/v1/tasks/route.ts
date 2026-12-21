import { bearer, execute, type Op } from '@/lib/connector/tasks'
import { json, unauthorized } from '@/lib/connector/oauth'
async function handle(req: Request, op: Op) {
  const token = bearer(req)
  if (!token) return unauthorized()
  const offset = new URL(req.url).searchParams.get('offset')
  const args =
    op === 'list_tasks'
      ? { offset: Number(offset) }
      : await req.json().catch(() => null)
  try {
    const data = await execute(op, token, args)
    return data
      ? json(data, data.error ? 400 : op === 'add_task' ? 201 : 200)
      : unauthorized()
  } catch {
    return json({ error: 'Service unavailable' }, 503)
  }
}
export const GET = (req: Request) => handle(req, 'list_tasks')
export const POST = (req: Request) => handle(req, 'add_task')
export const PATCH = (req: Request) => handle(req, 'complete_task')
