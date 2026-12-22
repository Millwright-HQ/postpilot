import { saveAccount } from '@/lib/oauth.js';
import { fail, HttpError } from '@/lib/service.js';
import { requireBusiness } from '@/lib/auth.js';
import { platformAllowed } from '@/lib/env.js';

const GF = 'https://graph.facebook.com/v21.0';
const qs = (o) => new URLSearchParams(o).toString();
const getJson = async (url) => {
  const res = await fetch(url);
  const j = await res.json().catch(() => ({}));
  return { ok: res.ok && !j.error, j, err: j.error?.message || String(res.status) };
};

// Connect Instagram with a pasted access token. Two kinds are accepted:
//  1. an Instagram-login token (graph.instagram.com), or
//  2. a Facebook-side token, e.g. a business system-user token that has the Instagram
//     account assigned (graph.facebook.com). Optionally pass igUserId; otherwise the
//     account is discovered from the token's granted assets.
// Sits behind the owner session (see proxy.js). The token is verified before saving.
export async function POST(request) {
  try {
    const { business } = await requireBusiness({ write: true });
    if (!platformAllowed(business, 'instagram')) throw new HttpError(403, "Instagram isn't available on the free plan yet");
    const body = await request.json();
    const token = String(body.accessToken || '').trim();
    const igUserId = String(body.igUserId || '').trim();
    if (!token) throw new HttpError(400, 'Paste the Instagram access token');

    // 1) Instagram-login token
    const ig = await getJson(`https://graph.instagram.com/v21.0/me?${qs({ fields: 'user_id,username', access_token: token })}`);
    if (ig.ok) {
      await saveAccount({
        businessId: business.id,
        platform: 'instagram',
        via: 'instagram',
        externalId: String(ig.j.user_id || ig.j.id),
        name: `@${ig.j.username}`,
        accessToken: token,
        expiresAt: new Date(Date.now() + 60 * 86400_000).toISOString(),
      });
      return Response.json({ name: `@${ig.j.username}` }, { status: 201 });
    }

    // 2) Facebook-side token: work out which Instagram account(s) it can use
    const candidates = new Set(igUserId ? [igUserId] : []);
    const dbg = await getJson(`${GF}/debug_token?${qs({ input_token: token, access_token: token })}`);
    for (const g of dbg.j?.data?.granular_scopes || []) (g.target_ids || []).forEach((id) => candidates.add(String(id)));

    const found = [];
    const tried = [];
    for (const id of candidates) {
      const r = await getJson(`${GF}/${id}?${qs({ fields: 'id,username', access_token: token })}`);
      if (r.ok && r.j.username) found.push(r.j);
      else tried.push(`${id}: ${r.err}`);
    }
    if (!found.length) {
      const scopes = (dbg.j?.data?.scopes || []).join(',') || 'none';
      throw new HttpError(
        400,
        `Token not usable. Instagram login said: ${ig.err}. As a Facebook-side token it exposed no Instagram account ` +
          `(type ${dbg.j?.data?.type || '?'}; scopes: ${scopes}; ${candidates.size ? tried.join(' | ') : 'no assets granted - assign the Instagram account to the system user'}).`
      );
    }
    // No expiresAt: system-user tokens don't expire, so there is nothing to refresh.
    const names = [];
    for (const a of found) {
      await saveAccount({ businessId: business.id, platform: 'instagram', externalId: String(a.id), name: `@${a.username}`, accessToken: token });
      names.push(`@${a.username}`);
    }
    return Response.json({ name: names.join(', ') }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
