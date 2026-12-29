import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')

  const state = request.cookies.get('__Host-ll-mac')?.value
  if (state && /^[a-f0-9-]{36}$/i.test(state)) {
    const target = new URL('loadlight-mac://signin')
    target.searchParams.set('state', state)
    if (code) target.searchParams.set('code', code)
    const response = NextResponse.redirect(target)
    response.headers.set('Cache-Control', 'no-store')
    response.cookies.set('__Host-ll-mac', '', { httpOnly: true, secure: true, path: '/', maxAge: 0 })
    return response
  }

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      // Check if the user has completed onboarding
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('onboarding_complete')
          .eq('id', user.id)
          .maybeSingle()

        const destination = request.cookies.get('ll-connect')?.value ? '/auth/resume' : profile?.onboarding_complete ? '/dashboard' : '/onboarding'
        const response = NextResponse.redirect(`${origin}${destination}`)
        response.cookies.set('ll-guest', '', { path: '/', maxAge: 0 })
        return response
      }
    }
  }

  // Something went wrong — send back to login
  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`)
}
