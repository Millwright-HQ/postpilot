import { verify } from '@/lib/session.js';
import { issueTokens, pkceOk, userFromSigned } from '@/lib/mcp-oauth.js';
import * as store from '@/lib/store.js';

export const dynamic = 'force-dynamic';
const H = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
const bad = (error, description) => Response.json({ error, error_description: description }, { status: 400, headers: H });

export async function POST(request) {
  const raw = await request.text();
  const p = request.headers.get('content-type')?.includes('json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw));

  if (p.grant_type === 'authorization_code') {
    const c = verify(p.code);
    if (!c || c.k !== 'code') return bad('invalid_grant', 'Code is invalid or expired');
    if (c.ru !== p.redirect_uri || c.cid !== p.client_id) return bad('invalid_grant', 'Redirect or client mismatch');
    if (!pkceOk(p.code_verifier, c.cc)) return bad('invalid_grant', 'PKCE verification failed');
    const user = await store.getUser(c.uid);
    if (!user) return bad('invalid_grant', 'Unknown user');
    return Response.json(issueTokens(user), { headers: H });
  }
  if (p.grant_type === 'refresh_token') {
    const user = await userFromSigned(p.refresh_token, 'mcpr');
    if (!user) return bad('invalid_grant', 'Refresh token is invalid, expired or revoked');
    return Response.json(issueTokens(user), { headers: H });
  }
  return bad('unsupported_grant_type', 'Use authorization_code or refresh_token');
}

export const OPTIONS = () => new Response(null, { status: 204, headers: { ...H, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } });
