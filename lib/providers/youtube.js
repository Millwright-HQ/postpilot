// YouTube Data API v3 resumable upload.
// NOTE: videos uploaded by unverified API projects are locked to private.
// The video is downloaded from its public media URL, then uploaded (buffered in memory).
import { ensureFresh } from '../oauth.js';
import { PlatformError } from '../errors.js';

const ytCode = (j) => j?.error?.errors?.[0]?.reason || j?.error?.status || (j?.error?.code != null ? String(j.error.code) : null);

export const validate = (post) =>
  post.mediaType !== 'video' ? 'YouTube requires a video' : null;

export async function publish({ caption, mediaUrl }, account) {
  const { accessToken } = await ensureFresh(account);
  const title = (caption.split('\n')[0] || 'Untitled').slice(0, 100);

  const src = await fetch(mediaUrl);
  if (!src.ok)
    throw new PlatformError(`Could not read media (${src.status})`, { platform: 'youtube', step: 'read media', httpStatus: src.status });
  const bytes = Buffer.from(await src.arrayBuffer());
  const type = src.headers.get('content-type') || 'video/mp4';

  const init = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': type,
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: JSON.stringify({
        snippet: { title, description: caption },
        status: { privacyStatus: process.env.YT_PRIVACY || 'public', selfDeclaredMadeForKids: false },
      }),
    }
  );
  if (!init.ok) {
    const raw = await init.text();
    let j = null; try { j = JSON.parse(raw); } catch {}
    throw new PlatformError(j?.error?.message || `YouTube init failed (HTTP ${init.status})`, {
      platform: 'youtube', step: 'init upload', httpStatus: init.status, code: ytCode(j), raw,
    });
  }

  const up = await fetch(init.headers.get('location'), {
    method: 'PUT',
    headers: { 'Content-Type': type, 'Content-Length': String(bytes.length) },
    body: bytes,
  });
  const json = await up.json().catch(() => ({}));
  if (!up.ok)
    throw new PlatformError(json.error?.message || `YouTube upload failed (HTTP ${up.status})`, {
      platform: 'youtube', step: 'upload video', httpStatus: up.status, code: ytCode(json), raw: json,
    });
  return { id: json.id };
}
