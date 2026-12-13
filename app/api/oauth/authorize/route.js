import { cookies } from 'next/headers';
import { COOKIE, sessionUid, sign, verify } from '@/lib/session.js';
import { clientFor } from '@/lib/mcp-oauth.js';
import * as store from '@/lib/store.js';

export const dynamic = 'force-dynamic';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (body, status = 200) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect to PostPilot</title><link rel="icon" href="/favicon.svg">
<style>body{font:16px system-ui,sans-serif;background:#F4F1EA;color:#0E1B2C;display:grid;place-items:center;min-height:100vh;margin:0}@media(prefers-color-scheme:dark){body{background:#0A1420;color:#EAF0F7}.c{background:#111E2E!important;border-color:#22344A!important}}
.c{background:#fff;border:1px solid #E2DDD0;border-radius:18px;padding:32px;max-width:420px;width:calc(100% - 32px)}h1{font-size:22px;margin:0 0 8px}p{color:#6B7A8C;line-height:1.5}ul{color:#6B7A8C;padding-left:18px}.r{display:flex;gap:10px;margin-top:22px}
button{flex:1;height:44px;border-radius:12px;border:1px solid #C9C3B3;background:transparent;color:inherit;font:600 15px system-ui;cursor:pointer}button.p{background:#FF5A36;border-color:#FF5A36;color:#fff}</style><div class="c">${body}</div>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' } });

function back(ru, params) {
  const u = new URL(ru);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  return Response.redirect(u, 302);
}

// Step 1: validate the request, require sign-in, show the consent screen.
export async function GET(request) {
  const url = new URL(request.url), q = url.searchParams;
  const client = clientFor(q.get('client_id'));
  const ru = q.get('redirect_uri');
  if (!client || !client.ru.includes(ru)) return page('<h1>Invalid request</h1><p>This connection request is not valid. Start again from Claude.</p>', 400);
  if (q.get('response_type') !== 'code' || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge'))
    return back(ru, { error: 'invalid_request', error_description: 'PKCE S256 is required', state: q.get('state') });

  const uid = sessionUid((await cookies()).get(COOKIE)?.value);
  if (!uid) return Response.redirect(new URL('/login?next=' + encodeURIComponent(url.pathname + url.search), url), 302);
  const user = await store.getUser(uid);
  if (!user) return Response.redirect(new URL('/login', url), 302);

  const req = sign({ k: 'areq', uid, cid: q.get('client_id'), ru, cc: q.get('code_challenge'), st: q.get('state'), exp: Date.now() + 10 * 60_000 });
  return page(`<h1>Connect ${esc(client.name)}?</h1>
<p>Signed in as <b>${esc(user.email)}</b>. If you continue, ${esc(client.name)} will be able to:</p>
<ul><li>see your businesses, connected accounts and posts</li><li>create, reschedule, retry and delete posts</li><li>check whether posts really went live</li></ul>
<p>It never sees your password or your social account tokens. You can cut it off any time by changing your password.</p>
<form method="post"><input type="hidden" name="req" value="${esc(req)}"><div class="r"><button name="d" value="deny">Cancel</button><button class="p" name="d" value="allow">Allow</button></div></form>`);
}

// Step 2: the user pressed Allow or Cancel.
export async function POST(request) {
  const f = await request.formData();
  const r = verify(String(f.get('req') || ''));
  if (!r || r.k !== 'areq') return page('<h1>Expired</h1><p>This request expired. Start again from Claude.</p>', 400);
  const uid = sessionUid((await cookies()).get(COOKIE)?.value);
  if (!uid || uid !== r.uid) return page('<h1>Not signed in</h1><p>Sign in and start again from Claude.</p>', 401);
  if (f.get('d') !== 'allow') return back(r.ru, { error: 'access_denied', state: r.st });
  const code = sign({ k: 'code', uid, cid: r.cid, ru: r.ru, cc: r.cc, exp: Date.now() + 5 * 60_000 });
  return back(r.ru, { code, state: r.st });
}
