import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from './route'

const auth = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn(), getUser: vi.fn() }))
const profile = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: profile }) }) }),
  }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  auth.exchangeCodeForSession.mockResolvedValue({ error: null })
  auth.getUser.mockResolvedValue({ data: { user: { id: 'test' } } })
})

const origin = 'https://loadlight.vercel.app'
const request = (query: string) => new NextRequest(origin + '/auth/callback?' + query)

it.each([
  [null, '/onboarding'],
  [{ onboarding_complete: false }, '/onboarding'],
  [{ onboarding_complete: true }, '/dashboard'],
])('routes a verified user with profile %j and exits guest mode', async (data, path) => {
  profile.mockResolvedValue({ data })
  const response = await GET(request('code=example'))
  expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('example')
  expect(response.headers.get('location')).toBe(origin + path)
  expect(response.cookies.get('ll-guest')?.maxAge).toBe(0)
})

it('preserves guest mode on cancellation', async () => {
  const response = await GET(request('error=access_denied'))
  expect(response.headers.get('location')).toBe(origin + '/login?error=auth_callback_failed')
  expect(response.cookies.has('ll-guest')).toBe(false)
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled()
})

it('returns to login after an expired code', async () => {
  auth.exchangeCodeForSession.mockResolvedValue({ error: { message: 'expired' } })
  const response = await GET(request('code=expired'))
  expect(response.headers.get('location')).toBe(origin + '/login?error=auth_callback_failed')
  expect(auth.getUser).not.toHaveBeenCalled()
})

it('resumes a pending consent request after login',async()=>{
  profile.mockResolvedValue({data:{onboarding_complete:true}})
  const req=request('code=example')
  req.cookies.set('ll-connect','pending')
  expect((await GET(req)).headers.get('location')).toBe(origin+'/auth/resume')
})
