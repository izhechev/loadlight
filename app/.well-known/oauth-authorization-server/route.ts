import { issuer } from '@/lib/connector/oauth'
export function GET() {
  return Response.json({
    issuer,
    authorization_endpoint: issuer + '/connect',
    token_endpoint: issuer + '/api/oauth/token',
    registration_endpoint: issuer + '/api/oauth/register',
    scopes_supported: ['tasks'],
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
  })
}
