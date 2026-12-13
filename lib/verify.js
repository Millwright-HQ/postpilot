// Ask the platform itself whether a published target really exists, instead of trusting our own status.
// Returns { live: true|false|null, state, url, detail }  (null = could not be determined)
import { ensureFresh } from './oauth.js';
import { isDryRun } from './env.js';

const j = async (res) => { try { return await res.json(); } catch { return {}; } };
const errMsg = (json) => json.error?.message || json.error?.code || JSON.stringify(json).slice(0, 200);

const checks = {
  async instagram(t, account) {
    const { accessToken } = await ensureFresh(account);
    const G = account.via === 'instagram' ? 'https://graph.instagram.com/v21.0' : 'https://graph.facebook.com/v21.0';
    const res = await fetch(`${G}/${t.remoteId}?fields=permalink,timestamp,media_type&access_token=${encodeURIComponent(accessToken)}`);
    const json = await j(res);
    return res.ok ? { live: true, state: 'published', url: json.permalink, detail: `posted ${json.timestamp}` } : { live: false, state: 'not found', detail: errMsg(json) };
  },
  async facebook(t, account) {
    const res = await fetch(`https://graph.facebook.com/v21.0/${t.remoteId}?fields=permalink_url,created_time&access_token=${encodeURIComponent(account.accessToken)}`);
    const json = await j(res);
    return res.ok ? { live: true, state: 'published', url: json.permalink_url, detail: `posted ${json.created_time}` } : { live: false, state: 'not found', detail: errMsg(json) };
  },
  async youtube(t, account) {
    const { accessToken } = await ensureFresh(account);
    const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${t.remoteId}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    const json = await j(res);
    const v = json.items?.[0];
    if (!res.ok) return { live: null, state: 'unknown', detail: errMsg(json) };
    if (!v) return { live: false, state: 'not found', detail: 'YouTube has no such video (deleted, or still being created)' };
    return { live: true, state: v.status.uploadStatus, url: `https://www.youtube.com/watch?v=${t.remoteId}`, detail: `privacy: ${v.status.privacyStatus} (unverified API projects are locked to private)` };
  },
  async tiktok(t, account) {
    const { accessToken } = await ensureFresh(account);
    const res = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ publish_id: t.remoteId }),
    });
    const json = await j(res);
    if (!res.ok || (json.error?.code && json.error.code !== 'ok')) return { live: null, state: 'unknown', detail: errMsg(json) };
    const st = json.data?.status; // PROCESSING_DOWNLOAD | PROCESSING_UPLOAD | SEND_TO_USER_INBOX | PUBLISH_COMPLETE | FAILED
    return { live: st === 'PUBLISH_COMPLETE' ? true : st === 'FAILED' ? false : null, state: st, detail: json.data?.fail_reason || (isDryRun() ? '' : 'TikTok posts are private until your app passes TikTok audit') };
  },
};

export async function verifyTarget(t, account) {
  if (t.status !== 'published' || !t.remoteId) return { live: false, state: t.status, detail: t.error || 'not published yet' };
  if (String(t.remoteId).startsWith('dry-run-')) return { live: false, state: 'dry-run', detail: 'DRY_RUN is on: nothing was really posted' };
  if (!account) return { live: null, state: 'unknown', detail: 'account was disconnected' };
  try {
    return await checks[t.platform](t, account);
  } catch (e) {
    return { live: null, state: 'unknown', detail: e.message };
  }
}
