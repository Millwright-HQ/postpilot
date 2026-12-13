import { handleMcp } from '@/lib/mcp.js';
import { baseUrl } from '@/lib/mcp-oauth.js';
import { userFromBearer } from '@/lib/tokens.js';

export const dynamic = 'force-dynamic';

// MCP endpoint (Streamable HTTP, JSON responses). Authenticated by a personal API token, not the session cookie.
export async function POST(request) {
  const user = await userFromBearer(request);
  if (!user) {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Missing or invalid API token' } }, {
      status: 401, headers: { 'WWW-Authenticate': `Bearer resource_metadata="${baseUrl(request)}/.well-known/oauth-protected-resource"` },
    });
  }
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
  const out = await handleMcp(body, user);
  return out ? Response.json(out) : new Response(null, { status: 202 });
}

export const GET = () => new Response('Method not allowed: this MCP server answers POST only', { status: 405, headers: { Allow: 'POST' } });
export const DELETE = () => new Response(null, { status: 405, headers: { Allow: 'POST' } });
