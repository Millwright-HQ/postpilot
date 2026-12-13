// OAuth 2.1 for MCP clients such as claude.ai custom connectors: dynamic client registration, authorization code + PKCE,
// refresh tokens. Fully stateless: clients, codes and tokens are HMAC-signed (lib/session.js), so there is nothing to store.
// A token is tied to the user's current password hash, so changing the password revokes every connector.
import crypto from 'node:crypto';
import { sign, verify } from './session.js';
import { fingerprint } from './resettoken.js';
import * as store from './store.js';

export const ACCESS_TTL = 60 * 60 * 1000;
export const REFRESH_TTL = 90 * 86_400_000;

export function baseUrl(request) {
  const h = request.headers;
  const host = h.get('x-forwarded-host') || h.get('host');
  const proto = h.get('x-forwarded-proto') || (host?.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

export const redirectAllowed = (uri) => {
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname));
  } catch { return false; }
};

export const clientFor = (clientId) => {
  const c = verify(clientId);
  return c && c.k === 'cid' ? c : null;
};
export const newClient = (name, redirectUris) =>
  sign({ k: 'cid', name: String(name || 'MCP client').slice(0, 80), ru: redirectUris, exp: Date.now() + 5 * 365 * 86_400_000, n: crypto.randomUUID() });

export const pkceOk = (verifier, challenge) =>
  !!verifier && crypto.createHash('sha256').update(verifier).digest('base64url') === challenge;

export const issueTokens = (user) => {
  const fp = fingerprint(user.passwordHash);
  return {
    access_token: sign({ k: 'mcp', uid: user.id, fp, exp: Date.now() + ACCESS_TTL }),
    refresh_token: sign({ k: 'mcpr', uid: user.id, fp, exp: Date.now() + REFRESH_TTL }),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL / 1000,
  };
};

export async function userFromSigned(token, kind) {
  const p = verify(token);
  if (!p || p.k !== kind) return null;
  const user = await store.getUser(p.uid);
  return user && fingerprint(user.passwordHash) === p.fp ? user : null;
}
