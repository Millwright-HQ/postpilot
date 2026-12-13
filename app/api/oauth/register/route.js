import { newClient, redirectAllowed } from '@/lib/mcp-oauth.js';

export const dynamic = 'force-dynamic';

// Dynamic client registration (RFC 7591). Public clients only; the client id is a signed blob holding its redirect URIs.
export async function POST(request) {
  const b = await request.json().catch(() => ({}));
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || !uris.every(redirectAllowed))
    return Response.json({ error: 'invalid_redirect_uri', error_description: 'Use https (or localhost) redirect URIs' }, { status: 400 });
  return Response.json({
    client_id: newClient(b.client_name, uris), client_name: b.client_name, redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, { status: 201, headers: { 'Access-Control-Allow-Origin': '*' } });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } });
