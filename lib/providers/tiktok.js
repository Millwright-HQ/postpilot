// TikTok Content Posting API (Direct Post).
// NOTE: until TikTok audits your app, posts can only be PRIVATE (SELF_ONLY).
//
// Default is FILE_UPLOAD: we download the video from our own media URL and send the bytes to TikTok.
// PULL_FROM_URL would need the media host verified in the TikTok developer portal, and our media
// lives on the S3 bucket's amazonaws.com address, which we can't verify, so TikTok rejects it with
// "Please review our URL ownership verification rules". Set TIKTOK_SOURCE=PULL_FROM_URL to go back
// once media is served from a verified domain.
import { ensureFresh } from '../oauth.js';
import { PlatformError } from '../errors.js';

const MB = 1024 * 1024;
const SINGLE_CHUNK_MAX = 64 * MB; // up to 64 MB may be sent as one chunk
const CHUNK = 10 * MB; // chunk size for bigger files (TikTok allows 5–64 MB)

export const validate = (post) =>
  post.mediaType !== 'video' ? 'TikTok requires a video' : null;

async function init(accessToken, body, step) {
  const res = await fetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json.error?.code && json.error.code !== 'ok'))
    throw new PlatformError(json.error?.message || `TikTok ${step} failed (HTTP ${res.status})`, {
      platform: 'tiktok', step, httpStatus: res.status, code: json.error?.code, logId: json.error?.log_id, raw: json,
    });
  return json.data;
}

/** Split a file of `size` bytes the way TikTok expects: the last chunk absorbs the remainder. */
export function chunkPlan(size) {
  if (size <= SINGLE_CHUNK_MAX) return { chunkSize: size, count: 1 };
  return { chunkSize: CHUNK, count: Math.floor(size / CHUNK) };
}

export const PRIVACY_LEVELS = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'];

/**
 * TikTok's creator info for the posting screen: nickname, the privacy levels this creator may use,
 * which interactions they have turned off, and the longest video they may post.
 * TikTok's Direct Post guidelines require fetching this every time the posting screen opens.
 */
export async function creatorInfo(account) {
  const { accessToken } = await ensureFresh(account);
  const res = await fetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8' },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json.error?.code && json.error.code !== 'ok'))
    throw new PlatformError(json.error?.message || `TikTok creator info failed (HTTP ${res.status})`, {
      platform: 'tiktok', step: 'creator info', httpStatus: res.status, code: json.error?.code, logId: json.error?.log_id, raw: json,
    });
  const d = json.data || {};
  return {
    nickname: d.creator_nickname || null,
    username: d.creator_username || null,
    avatarUrl: d.creator_avatar_url || null,
    privacyLevelOptions: d.privacy_level_options || [],
    commentDisabled: !!d.comment_disabled,
    duetDisabled: !!d.duet_disabled,
    stitchDisabled: !!d.stitch_disabled,
    maxVideoPostDurationSec: d.max_video_post_duration_sec ?? null,
  };
}

/** post_info for the Direct Post init call, from the settings the user picked on the posting screen. */
export function postInfo(caption, s) {
  if (!s) return { title: caption.slice(0, 2200), privacy_level: process.env.TIKTOK_PRIVACY || 'PUBLIC_TO_EVERYONE' };
  return {
    title: caption.slice(0, 2200),
    privacy_level: s.privacyLevel,
    disable_comment: !s.allowComment,
    disable_duet: !s.allowDuet,
    disable_stitch: !s.allowStitch,
    brand_organic_toggle: !!(s.discloseCommercial && s.yourBrand),
    brand_content_toggle: !!(s.discloseCommercial && s.brandedContent),
  };
}

/** Checks the TikTok settings from the posting screen; returns a clean copy or throws a message. */
export function cleanSettings(s) {
  if (!s || typeof s !== 'object') throw new Error('Choose who can view the TikTok video');
  const out = {
    privacyLevel: String(s.privacyLevel || ''),
    allowComment: !!s.allowComment,
    allowDuet: !!s.allowDuet,
    allowStitch: !!s.allowStitch,
    discloseCommercial: !!s.discloseCommercial,
    yourBrand: !!s.yourBrand,
    brandedContent: !!s.brandedContent,
  };
  if (!PRIVACY_LEVELS.includes(out.privacyLevel)) throw new Error('Choose who can view the TikTok video');
  if (out.discloseCommercial && !out.yourBrand && !out.brandedContent)
    throw new Error('You need to indicate if your content promotes yourself, a third party, or both.');
  if (out.brandedContent && out.discloseCommercial && out.privacyLevel === 'SELF_ONLY')
    throw new Error('Branded content visibility cannot be set to private.');
  if (!out.discloseCommercial) { out.yourBrand = false; out.brandedContent = false; }
  return out;
}

export async function publish({ caption, mediaUrl, tiktok }, account) {
  const { accessToken } = await ensureFresh(account);
  const post_info = postInfo(caption, tiktok);

  if (process.env.TIKTOK_SOURCE === 'PULL_FROM_URL') {
    const data = await init(accessToken, { post_info, source_info: { source: 'PULL_FROM_URL', video_url: mediaUrl } }, 'init (PULL_FROM_URL)');
    return { id: data.publish_id };
  }

  const src = await fetch(mediaUrl);
  if (!src.ok)
    throw new PlatformError(`Could not read media (${src.status})`, { platform: 'tiktok', step: 'read media', httpStatus: src.status });
  const bytes = Buffer.from(await src.arrayBuffer());
  const type = (src.headers.get('content-type') || 'video/mp4').split(';')[0].trim();
  const size = bytes.length;
  const { chunkSize, count } = chunkPlan(size);

  const data = await init(accessToken, {
    post_info,
    source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunkSize, total_chunk_count: count },
  }, 'init (FILE_UPLOAD)');

  for (let i = 0; i < count; i++) {
    const start = i * chunkSize;
    const end = i === count - 1 ? size : start + chunkSize; // exclusive
    const up = await fetch(data.upload_url, {
      method: 'PUT',
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start),
        'Content-Range': `bytes ${start}-${end - 1}/${size}`,
      },
      body: bytes.subarray(start, end),
    });
    if (up.status !== 201 && up.status !== 206) {
      const raw = await up.text();
      throw new PlatformError(`TikTok upload failed on chunk ${i + 1}/${count} (HTTP ${up.status})`, {
        platform: 'tiktok', step: `upload chunk ${i + 1}/${count}`, httpStatus: up.status, raw,
      });
    }
  }
  return { id: data.publish_id };
}
