import { NextRequest, NextResponse } from 'next/server'

// Start Google in the system authentication session. The verifier stays in the Mac web view.
export function GET(request: NextRequest) {
  const challenge = request.nextUrl.searchParams.get('challenge')
  const state = request.nextUrl.searchParams.get('state')
  if (!challenge || !/^[\w-]{43}$/.test(challenge) || !state || !/^[a-f0-9-]{36}$/i.test(state)) {
    return new NextResponse('Invalid sign-in request', { status: 400 })
  }
  const url = new URL('/auth/v1/authorize', process.env.NEXT_PUBLIC_SUPABASE_URL!)
  url.search = new URLSearchParams({
    provider: 'google', redirect_to: 'https://loadlight.vercel.app/auth/callback',
    code_challenge: challenge, code_challenge_method: 's256',
  }).toString()
  const response = NextResponse.redirect(url)
  response.headers.set('Cache-Control', 'no-store')
  response.cookies.set('__Host-ll-mac', state, {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 300,
  })
  return response
}
