import { NextResponse, type NextRequest } from 'next/server'
import { authParams } from '@/lib/connector/oauth'

export function GET(req: NextRequest) {
  const saved = req.cookies.get('ll-connect')?.value
  const parsed = authParams.safeParse(
    Object.fromEntries(new URLSearchParams(saved)),
  )
  const target = new URL('/connect', req.url)
  if (parsed.success)
    target.search = new URLSearchParams(parsed.data).toString()
  else target.searchParams.set('failed', '1')
  const response = NextResponse.redirect(target)
  response.headers.set('Cache-Control', 'no-store')
  response.cookies.delete('ll-connect')
  return response
}
