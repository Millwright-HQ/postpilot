// Fetch a media file from a public https URL into PostPilot's own storage (used by the MCP create_post tool).
// Guards against SSRF: https only, every resolved address must be public, redirects are re-checked, size is capped.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { LOCAL, awsConfig } from './env.js';
import { HttpError } from './errors.js';
import { LOCAL_MEDIA_DIR, MAX_BYTES } from './service.js';

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };

function isPrivate(ip) {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function assertPublic(u) {
  if (u.protocol !== 'https:') throw new HttpError(400, 'Media URLs must use https');
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new HttpError(400, 'That media URL is not reachable');
}

export async function ingestMedia(rawUrl) {
  let url = new URL(rawUrl);
  let res;
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url);
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url); continue; }
    break;
  }
  if (!res.ok) throw new HttpError(400, `Could not download the media (HTTP ${res.status})`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = EXT[type];
  if (!ext) throw new HttpError(400, 'The URL is not a supported image or video (JPG, PNG, WebP, GIF, MP4, MOV, WebM)');
  const mediaType = type.startsWith('video/') ? 'video' : 'image';
  const max = MAX_BYTES[mediaType];

  const chunks = []; let size = 0;
  for await (const c of res.body) { size += c.length; if (size > max) throw new HttpError(400, `Media is larger than ${max / 1024 / 1024} MB`); chunks.push(c); }
  return storeBuffer(Buffer.concat(chunks), type);
}

/** Store raw bytes (already size-checked by the caller or the stream loop above) and return { key, mediaType }. */
export async function storeBuffer(body, type) {
  const ext = EXT[type];
  if (!ext) throw new HttpError(400, 'Unsupported media type (JPG, PNG, WebP, GIF, MP4, MOV, WebM)');
  const mediaType = type.startsWith('video/') ? 'video' : 'image';
  if (body.length > MAX_BYTES[mediaType]) throw new HttpError(400, `Media is larger than ${MAX_BYTES[mediaType] / 1024 / 1024} MB`);
  const key = `media/${crypto.randomUUID()}${ext}`;
  if (LOCAL) {
    fs.mkdirSync(LOCAL_MEDIA_DIR, { recursive: true });
    await fs.promises.writeFile(path.join(LOCAL_MEDIA_DIR, path.basename(key)), body);
  } else {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    await new S3Client(awsConfig()).send(new PutObjectCommand({ Bucket: process.env.MEDIA_BUCKET, Key: key, Body: body, ContentType: type }));
  }
  return { key, mediaType };
}
