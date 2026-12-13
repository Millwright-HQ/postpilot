// OAuth "Connect account" flows for Meta (Facebook + Instagram), Google (YouTube) and TikTok.
// Each connector builds the consent URL, then turns the returned ?code into account rows.
import crypto from 'node:crypto';
import * as store from './store.js';
import { publicBaseUrl } from './env.js';
import { sign, verify } from './session.js';

const env = (k) => process.env[k] || '';
const redirectUri = (id) => `${publicBaseUrl()}/auth/${id}/callback`;
const qs = (o) => new URLSearchParams(o).toString();
const inSeconds = (s) => new Date(Date.now() + s * 1000).toISOString();

async function http(url, opts) {
  const res = await fetch(url, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error;
    throw new Error((typeof e === 'object' ? e?.message : json.error_description || e) || `HTTP ${res.status}`);
  }
  return json;
}

const G = 'https://graph.facebook.com/v21.0';

// Business-login configurations hand back one token plus the assets the user ticked.
// Read those from debug_token (granular_scopes) instead of /me/accounts.
async function finishBusinessLogin(code, common) {
  const tok = await http(`${G}/oauth/access_token?${qs({ ...common, redirect_uri: redirectUri('meta'), code })}`);
  const dbg = await http(
    `${G}/debug_token?${qs({ input_token: tok.access_token, access_token: `${common.client_id}|${common.client_secret}` })}`
  );
  // Every asset id the user granted (scope names vary by configuration, so don't filter by name).
  const targetIds = [...new Set((dbg.data?.granular_scopes ?? []).flatMap((g) => g.target_ids ?? []))];
  const out = [];
  const seen = new Set();
  const add = (u) => {
    if (!u?.id || !u.username || seen.has(String(u.id))) return;
    seen.add(String(u.id));
    out.push({
      platform: 'instagram',
      externalId: String(u.id),
      name: `@${u.username}`,
      accessToken: tok.access_token,
      ...(tok.expires_in ? { expiresAt: inSeconds(tok.expires_in) } : {}),
    });
  };
  // 1) an id that is itself an Instagram account
  for (const id of targetIds) {
    try {
      add(await http(`${G}/${id}?${qs({ fields: 'id,username', access_token: tok.access_token })}`));
    } catch {}
  }
  // 2) an id that is a business: list its Instagram accounts
  if (!out.length) {
    for (const id of targetIds) {
      for (const edge of ['instagram_business_accounts', 'owned_instagram_accounts', 'instagram_accounts']) {
        try {
          const r = await http(`${G}/${id}/${edge}?${qs({ fields: 'id,username', limit: 50, access_token: tok.access_token })}`);
          (r.data ?? []).forEach(add);
        } catch {}
      }
    }
  }
  // 3) the system user's own view of its assets, plus the business it belongs to
  const probeLog = [];
  const probe = async (label, path, fields = 'id,username') => {
    try {
      const r = await http(`${G}/${path}${path.includes('?') ? '&' : '?'}${qs({ fields, limit: 50, access_token: tok.access_token })}`);
      probeLog.push(`${label}:ok(${(r.data ?? [r]).length})`);
      return r;
    } catch (e) {
      probeLog.push(`${label}:${String(e.message).slice(0, 60)}`);
      return null;
    }
  };
  if (!out.length) {
    const me = await probe('me', 'me', 'id,name');
    const meIg = await probe('me/instagram_accounts', 'me/instagram_accounts');
    (meIg?.data ?? []).forEach(add);
    const biz = new Set([env('META_BUSINESS_ID')].filter(Boolean));
    const mb = await probe('me.business', 'me', 'business');
    if (mb?.business?.id) biz.add(mb.business.id);
    for (const b of biz) {
      for (const edge of ['owned_instagram_accounts', 'instagram_business_accounts']) {
        const r = await probe(`${edge}`, `${b}/${edge}`);
        (r?.data ?? []).forEach(add);
      }
    }
    if (me?.id) probeLog.push(`system_user:${me.id}`);
  }
  if (!out.length) {
    // Fallback: some configurations return a token tied directly to the Instagram account.
    const d = dbg.data ?? {};
    try {
      const me = await http(`${G}/me?${qs({ fields: 'id,username', access_token: tok.access_token })}`);
      if (me.id && /instagram/.test((d.scopes ?? []).join(','))) {
        return [{
          platform: 'instagram', externalId: String(me.id), name: `@${me.username || me.id}`, accessToken: tok.access_token,
          ...(tok.expires_in ? { expiresAt: inSeconds(tok.expires_in) } : {}),
        }];
      }
    } catch {}
    // Diagnostics (no secrets): what Meta granted, so the cause is visible.
    const granted = (d.granular_scopes ?? []).map((g) => `${g.scope}:${(g.target_ids ?? []).length}`).join(',');
    console.error('meta business login returned no Instagram asset', JSON.stringify({ type: d.type, valid: d.is_valid, scopes: d.scopes, granular: d.granular_scopes, user_id: d.user_id }));
    throw new Error(
      `No Instagram account was returned (token type ${d.type ?? '?'}; scopes: ${(d.scopes ?? []).join(',') || 'none'}; granular: ${granted || 'none'}; probes: ${probeLog.join(' | ') || 'none'}). ` +
        'Check the Instagram Tester role and the login configuration.'
    );
  }
  return out;
}

const connectors = {
  meta: {
    label: 'Facebook & Instagram',
    needs: ['META_APP_ID', 'META_APP_SECRET'],
    // With META_CONFIG_ID set (a Facebook Login for Business configuration, e.g. the "Instagram API
    // (Unified Login)" one from the Meta dashboard) the dialog takes config_id instead of scope.
    authUrl: (state) =>
      `https://www.facebook.com/v21.0/dialog/oauth?${qs(
        env('META_CONFIG_ID')
          ? {
              client_id: env('META_APP_ID'),
              redirect_uri: redirectUri('meta'),
              state,
              config_id: env('META_CONFIG_ID'),
              response_type: 'code',
              override_default_response_type: 'true',
            }
          : {
              client_id: env('META_APP_ID'),
              redirect_uri: redirectUri('meta'),
              state,
              scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish',
            }
      )}`,
    async finish(code) {
      const common = { client_id: env('META_APP_ID'), client_secret: env('META_APP_SECRET') };
      if (env('META_CONFIG_ID')) return finishBusinessLogin(code, common);
      const short = await http(`${G}/oauth/access_token?${qs({ ...common, redirect_uri: redirectUri('meta'), code })}`);
      const long = await http(
        `${G}/oauth/access_token?${qs({ ...common, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token })}`
      );
      // Page tokens obtained from a long-lived user token don't expire.
      const pages = await http(
        `${G}/me/accounts?${qs({
          fields: 'id,name,access_token,instagram_business_account{id,username}',
          limit: 100,
          access_token: long.access_token,
        })}`
      );
      if (!pages.data?.length)
        throw new Error('No Facebook Pages found. Tick your Page in the Facebook dialog and try again.');
      const out = [];
      for (const p of pages.data) {
        out.push({ platform: 'facebook', externalId: p.id, name: p.name, accessToken: p.access_token });
        const ig = p.instagram_business_account;
        if (ig) out.push({ platform: 'instagram', externalId: ig.id, name: `@${ig.username}`, accessToken: p.access_token });
      }
      return out;
    },
  },

  // Instagram API with Instagram Login: no Facebook account or Page needed.
  // Uses its own app ID/secret (Meta dashboard -> Instagram -> API setup with Instagram login).
  // Tokens last 60 days and are renewed with themselves (no separate refresh token).
  instagram: {
    label: 'Instagram (direct login)',
    needs: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
    refreshBeforeMs: 30 * 86400_000, // renew once <30 days remain (needs token >24h old)
    authUrl: (state) =>
      `https://www.instagram.com/oauth/authorize?${qs({
        client_id: env('INSTAGRAM_APP_ID'),
        redirect_uri: redirectUri('instagram'),
        response_type: 'code',
        scope: 'instagram_business_basic,instagram_business_content_publish',
        state,
      })}`,
    async finish(code) {
      const raw = await http('https://api.instagram.com/oauth/access_token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: env('INSTAGRAM_APP_ID'),
          client_secret: env('INSTAGRAM_APP_SECRET'),
          grant_type: 'authorization_code',
          redirect_uri: redirectUri('instagram'),
          code: String(code).replace(/#_$/, ''), // Instagram appends "#_" to the code
        }),
      });
      const short = raw.data?.[0] ?? raw; // response shape differs between API versions
      const long = await http(
        `https://graph.instagram.com/access_token?${qs({
          grant_type: 'ig_exchange_token',
          client_secret: env('INSTAGRAM_APP_SECRET'),
          access_token: short.access_token,
        })}`
      );
      const me = await http(
        `https://graph.instagram.com/v21.0/me?${qs({ fields: 'user_id,username', access_token: long.access_token })}`
      );
      return [{
        platform: 'instagram',
        via: 'instagram',
        externalId: String(me.user_id || short.user_id || me.id),
        name: `@${me.username}`,
        accessToken: long.access_token,
        expiresAt: inSeconds(long.expires_in),
      }];
    },
    refresh: (acct) =>
      http(
        `https://graph.instagram.com/refresh_access_token?${qs({ grant_type: 'ig_refresh_token', access_token: acct.accessToken })}`
      ).then((t) => ({ accessToken: t.access_token, expiresAt: inSeconds(t.expires_in) })),
  },

  google: {
    label: 'YouTube',
    needs: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    authUrl: (state) =>
      `https://accounts.google.com/o/oauth2/v2/auth?${qs({
        client_id: env('GOOGLE_CLIENT_ID'),
        redirect_uri: redirectUri('google'),
        response_type: 'code',
        scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
        access_type: 'offline', // gives us a refresh token
        prompt: 'consent', // ...every time, even on reconnect
        state,
      })}`,
    async finish(code) {
      const tok = await http('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: env('GOOGLE_CLIENT_ID'),
          client_secret: env('GOOGLE_CLIENT_SECRET'),
          redirect_uri: redirectUri('google'),
          grant_type: 'authorization_code',
        }),
      });
      const ch = await http('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
        headers: { Authorization: `Bearer ${tok.access_token}` },
      });
      const channel = ch.items?.[0];
      if (!channel) throw new Error('That Google account has no YouTube channel.');
      return [{
        platform: 'youtube',
        externalId: channel.id,
        name: channel.snippet.title,
        accessToken: tok.access_token,
        refreshToken: tok.refresh_token,
        expiresAt: inSeconds(tok.expires_in),
      }];
    },
    refresh: (acct) =>
      http('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          client_id: env('GOOGLE_CLIENT_ID'),
          client_secret: env('GOOGLE_CLIENT_SECRET'),
          refresh_token: acct.refreshToken,
          grant_type: 'refresh_token',
        }),
      }).then((t) => ({ accessToken: t.access_token, expiresAt: inSeconds(t.expires_in) })),
  },

  tiktok: {
    label: 'TikTok',
    needs: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
    authUrl: (state) =>
      `https://www.tiktok.com/v2/auth/authorize/?${qs({
        client_key: env('TIKTOK_CLIENT_KEY'),
        scope: 'user.info.basic,video.publish',
        response_type: 'code',
        redirect_uri: redirectUri('tiktok'),
        state,
      })}`,
    async finish(code) {
      const tok = await http('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_key: env('TIKTOK_CLIENT_KEY'),
          client_secret: env('TIKTOK_CLIENT_SECRET'),
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri('tiktok'),
        }),
      });
      let name = 'TikTok account';
      try {
        const u = await http('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name', {
          headers: { Authorization: `Bearer ${tok.access_token}` },
        });
        name = u.data?.user?.display_name || name;
      } catch {}
      return [{
        platform: 'tiktok',
        externalId: tok.open_id,
        name,
        accessToken: tok.access_token,
        refreshToken: tok.refresh_token,
        expiresAt: inSeconds(tok.expires_in),
      }];
    },
    refresh: (acct) =>
      http('https://open.tiktokapis.com/v2/oauth/token/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_key: env('TIKTOK_CLIENT_KEY'),
          client_secret: env('TIKTOK_CLIENT_SECRET'),
          grant_type: 'refresh_token',
          refresh_token: acct.refreshToken,
        }),
      }).then((t) => ({
        accessToken: t.access_token,
        refreshToken: t.refresh_token, // TikTok may rotate it
        expiresAt: inSeconds(t.expires_in),
      })),
  },
};

const connectorFor = { facebook: 'meta', instagram: 'meta', youtube: 'google', tiktok: 'tiktok' };
const connectorOf = (a) => (a.via === 'instagram' ? 'instagram' : connectorFor[a.platform]);

/** Providers call this before using an account: refreshes expiring tokens and saves them. */
export async function ensureFresh(account) {
  const c = connectors[connectorOf(account)];
  if (!c?.refresh || !account.expiresAt) return account;
  if (new Date(account.expiresAt).getTime() - Date.now() > (c.refreshBeforeMs ?? 120_000)) return account;
  // Instagram renews with its own access token; the others need a stored refresh token
  if (!account.refreshToken && !c.refreshBeforeMs) throw new Error(`${account.name}: session expired, reconnect the account`);
  try {
    const fresh = await c.refresh(account);
    const updated = { ...account, ...fresh };
    await store.updateAccount(account.id, fresh);
    return updated;
  } catch (e) {
    throw new Error(`${account.name}: token refresh failed (${e.message}). Reconnect the account.`);
  }
}

export function connectorInfo() {
  return Object.entries(connectors).map(([id, c]) => ({
    id,
    label: c.label,
    configured: c.needs.every((k) => env(k)),
    missing: c.needs.filter((k) => !env(k)),
    redirectUri: redirectUri(id),
  }));
}

/** Insert or update an account, keyed by (platform, externalId). */
export async function saveAccount(a) {
  const existing = (await store.listAccounts()).find(
    (x) => x.businessId === a.businessId && x.platform === a.platform && x.externalId === a.externalId
  );
  if (existing) {
    const { refreshToken, ...rest } = a;
    await store.updateAccount(existing.id, { ...rest, ...(refreshToken ? { refreshToken } : {}) });
    return existing.id;
  }
  const id = crypto.randomUUID();
  await store.putAccount({ id, createdAt: new Date().toISOString(), ...a });
  return id;
}

// ---- stateless CSRF protection: signed state + matching nonce cookie ----
export function startFlow(id, businessId) {
  const c = connectors[id];
  if (!c) return { error: 'Unknown connector' };
  if (!c.needs.every((k) => env(k))) return { error: `Set ${c.needs.join(' and ')} in the environment first` };
  const nonce = crypto.randomBytes(16).toString('hex');
  const state = sign({ k: 'oauth', id, b: businessId, n: nonce, exp: Date.now() + 600_000 });
  return { url: c.authUrl(state), nonce };
}

export async function finishFlow(id, { code, state, error, errorDescription }, nonceCookie) {
  const c = connectors[id];
  const st = verify(state);
  if (!c || !st || st.k !== 'oauth' || !st.b || st.id !== id || !nonceCookie || st.n !== nonceCookie)
    throw new Error('Login session expired, please try again');
  if (error) throw new Error(errorDescription || error);
  const accounts = await c.finish(code);
  for (const a of accounts) await saveAccount({ ...a, businessId: st.b });
  return accounts.map((a) => a.name);
}
