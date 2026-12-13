import { baseUrl } from '@/lib/mcp-oauth.js';

export const dynamic = 'force-dynamic';

// Served at /.well-known/oauth-protected-resource[/api/mcp] (see next.config.mjs).
export const GET = (request) => {
  const base = baseUrl(request);
  return Response.json({ resource: `${base}/api/mcp`, authorization_servers: [base], bearer_methods_supported: ['header'], resource_name: 'PostPilot' }, { headers: { 'Access-Control-Allow-Origin': '*' } });
};
