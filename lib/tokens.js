// Personal API tokens: let tools such as Claude (via MCP) act as a user without their password.
// Only a SHA-256 hash is stored; the plaintext is shown once, when the token is created.
import crypto from 'node:crypto';
import * as store from './store.js';
import { userFromSigned } from './mcp-oauth.js';

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');

export async function createToken(user, name) {
  const token = 'pp_' + crypto.randomBytes(32).toString('base64url');
  const entry = { id: crypto.randomUUID(), name: String(name || 'Token').trim().slice(0, 60) || 'Token', hash: hash(token), createdAt: new Date().toISOString() };
  await store.updateUser(user.id, { apiTokens: [...(user.apiTokens ?? []), entry] });
  return { token, id: entry.id };
}

export const listTokens = (user) => (user.apiTokens ?? []).map(({ hash, ...t }) => t);

export async function revokeToken(user, id) {
  await store.updateUser(user.id, { apiTokens: (user.apiTokens ?? []).filter((t) => t.id !== id) });
}

// Resolve a "Bearer pp_..." header to its user (a scan is fine at this scale; add an index before thousands of users).
export async function userFromBearer(request) {
  const auth = request.headers.get('authorization') || '';
  const oa = /^Bearer\s+([\w-]+\.[\w-]+)$/.exec(auth); // OAuth access token (claude.ai connector)
  if (oa) return userFromSigned(oa[1], 'mcp');
  const m = /^Bearer\s+(pp_[\w-]{20,})$/.exec(auth);
  if (!m) return null;
  const h = hash(m[1]);
  for (const u of await store.listUsers()) {
    const t = (u.apiTokens ?? []).find((x) => x.hash === h);
    if (t) return u;
  }
  return null;
}
