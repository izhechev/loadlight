import { NextRequest } from 'next/server'
import { expect, it } from 'vitest'
import { callback, clientId, issuer, resource } from '@/lib/connector/oauth'
import { GET } from './route'

it.each([callback, 'https://other.invalid'])(
  'resumes only a validated request for %s',
  (redirect_uri) => {
    const req = new NextRequest(issuer + '/auth/resume')
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri,
      resource,
      state: 'one+two/three',
      response_type: 'code',
      code_challenge_method: 'S256',
      code_challenge: 'a'.repeat(43),
      scope: 'tasks',
    })
    req.cookies.set('ll-connect', params.toString())
    const response = GET(req)
    const target = new URL(response.headers.get('location')!)
    expect(target.origin + target.pathname).toBe(issuer + '/connect')
    expect(target.searchParams.get('state')).toBe(
      redirect_uri === callback ? 'one+two/three' : null,
    )
    expect(response.cookies.get('ll-connect')?.value).toBe('')
  },
)
