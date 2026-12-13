import { baseUrl } from '@/lib/mcp-oauth.js';

export const dynamic = 'force-dynamic';
const cors = { 'Access-Control-Allow-Origin': '*' };

// Served at /.well-known/oauth-authorization-server (see next.config.mjs).
export function GET(request) {
  const base = baseUrl(request);
  return Response.json({
    issuer: base,
    authorization_endpoint: `${base}/api/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  }, { headers: cors });
}
