// App-level operations used by the API routes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './store.js';
import { providers } from './providers/index.js';
import { cleanSettings, creatorInfo } from './providers/tiktok.js';
import { scheduleTarget, unschedule } from './scheduling.js';
import { LOCAL, awsConfig, mediaBaseUrl, freePostsPerMonth, isFree, platformAllowed } from './env.js';
import { HttpError, fail } from './errors.js';

export { HttpError, fail };

export const publicAccount = (a) => ({
  id: a.id,
  platform: a.platform,
  name: a.name,
  needsReconnect: !!a.expiresAt && !a.refreshToken && new Date(a.expiresAt) < new Date(),
});

export const accountsOf = async (businessId) => (await store.listAccounts()).filter((a) => a.businessId === businessId);

// Throws 404 unless the post belongs to the business (so one business can never touch another's posts).
async function ownPost(businessId, id) {
  const post = await store.getPost(id);
  if (!post || post.businessId !== businessId) throw new HttpError(404, 'Post not found');
  return post;
}

export async function listPostsView(businessId) {
  const [posts, targets, accounts] = await Promise.all([store.listPosts(), store.listTargets(), accountsOf(businessId)]);
  const names = Object.fromEntries(accounts.map((a) => [a.id, a.name]));
  return posts
    .filter((p) => p.businessId === businessId)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((p) => ({
      ...p,
      mediaUrl: p.mediaKey ? `${mediaBaseUrl()}/${p.mediaKey}` : null,
      targets: targets
        .filter((t) => t.postId === p.id)
        .map(({ scheduleName, claimedAt, ...t }) => ({ ...t, accountName: names[t.accountId] ?? null })),
    }));
}

export async function postView(businessId, id) {
  return (await listPostsView(businessId)).find((p) => p.id === id);
}

export async function createPost(businessId, { caption = '', accountIds = [], scheduledAt, mediaKey = null, mediaType = null, tiktok = undefined }) {
  caption = String(caption).trim();
  const when = new Date(scheduledAt);
  if (isNaN(when)) throw new HttpError(400, 'Invalid date');
  if (!accountIds.length) throw new HttpError(400, 'Pick at least one account');
  if (mediaKey && !/^media\/[\w.-]+$/.test(mediaKey)) throw new HttpError(400, 'Bad media key');
  if (mediaKey && !['image', 'video'].includes(mediaType)) throw new HttpError(400, 'Media must be an image or video');
  if (!mediaKey) mediaType = null;

  const accounts = await Promise.all(accountIds.map((id) => store.getAccount(id)));
  if (accounts.some((a) => !a || a.businessId !== businessId)) throw new HttpError(400, 'Unknown account');
  const business = await store.getBusiness(businessId);
  for (const a of accounts)
    if (!platformAllowed(business, a.platform)) throw new HttpError(403, `${a.name}: this platform isn't available on the free plan yet`);
  if (isFree(business)) {
    const month = when.toISOString().slice(0, 7);
    const used = (await store.listPosts()).filter((p) => p.businessId === businessId && p.scheduledAt.slice(0, 7) === month).length;
    if (used >= freePostsPerMonth())
      throw new HttpError(429, `The free plan allows ${freePostsPerMonth()} posts a month, and ${month} is full.`);
  }
  for (const a of accounts) {
    const err = providers[a.platform].validate({ caption, mediaType });
    if (err) throw new HttpError(400, `${a.name}: ${err}`);
  }
  // Settings from TikTok's required posting screen. Posts made without the screen (e.g. over MCP) carry none
  // and fall back to the TIKTOK_PRIVACY default in the provider.
  let tiktokSettings = null;
  if (tiktok !== undefined && tiktok !== null && accounts.some((a) => a.platform === 'tiktok')) {
    try { tiktokSettings = cleanSettings(tiktok); } catch (e) { throw new HttpError(400, e.message); }
  }

  const runAt = when.toISOString();
  const postId = crypto.randomUUID();
  await store.putPost({ id: postId, businessId, caption, mediaKey, mediaType, scheduledAt: runAt, createdAt: new Date().toISOString(), ...(tiktokSettings && { tiktok: tiktokSettings }) });
  for (const a of accounts) {
    const target = {
      id: crypto.randomUUID(), postId, accountId: a.id, platform: a.platform,
      status: 'scheduled', runAt, attempts: 0,
    };
    await store.putTarget(target);
    try {
      const scheduleName = await scheduleTarget(target);
      if (scheduleName) await store.updateTarget(target.id, { scheduleName });
    } catch (e) {
      // not fatal: the hourly sweep still publishes it, just late
      console.error('schedule creation failed:', e.message);
    }
  }
  return postView(businessId, postId);
}

export async function reschedulePost(businessId, id, scheduledAt) {
  await ownPost(businessId, id);
  const when = new Date(scheduledAt);
  if (isNaN(when)) throw new HttpError(400, 'Invalid date');
  const runAt = when.toISOString();
  await store.updatePost(id, { scheduledAt: runAt });
  for (const t of await store.targetsByPost(id)) {
    if (!['scheduled', 'failed'].includes(t.status)) continue;
    await unschedule(t.scheduleName);
    const next = { ...t, runAt, attempts: 0, status: 'scheduled' };
    const scheduleName = await scheduleTarget(next).catch(() => null);
    await store.updateTarget(t.id, { runAt, attempts: 0, error: null, errorDetail: null, status: 'scheduled', scheduleName: scheduleName ?? null });
  }
  return postView(businessId, id);
}

export async function retryPost(businessId, id) {
  await ownPost(businessId, id);
  const runAt = new Date().toISOString();
  for (const t of await store.targetsByPost(id)) {
    if (t.status !== 'failed') continue;
    const next = { ...t, runAt, attempts: 0, status: 'scheduled' };
    const scheduleName = await scheduleTarget(next).catch(() => null);
    await store.updateTarget(t.id, { status: 'scheduled', runAt, attempts: 0, error: null, errorDetail: null, scheduleName: scheduleName ?? null });
  }
  return postView(businessId, id);
}

export async function deletePost(businessId, id) {
  const post = await ownPost(businessId, id);
  for (const t of await store.targetsByPost(id)) await unschedule(t.scheduleName);
  await store.deletePost(id);
  if (post?.mediaKey) await deleteMedia(post.mediaKey).catch(() => {});
}

/** TikTok creator info for the posting screen, for one of the business's TikTok accounts. */
export async function tiktokCreatorInfo(businessId, id) {
  const acct = await store.getAccount(id);
  if (!acct || acct.businessId !== businessId || acct.platform !== 'tiktok') throw new HttpError(404, 'TikTok account not found');
  try {
    return await creatorInfo(acct);
  } catch (e) {
    throw new HttpError(502, e.message);
  }
}

export async function disconnectAccount(businessId, id) {
  const acct = await store.getAccount(id);
  if (!acct || acct.businessId !== businessId) throw new HttpError(404, 'Account not found');
  for (const t of await store.listTargets()) {
    if (t.accountId === id && t.status === 'scheduled') {
      await unschedule(t.scheduleName);
      await store.updateTarget(t.id, { status: 'failed', error: 'Account disconnected' });
    }
  }
  await store.deleteAccount(id);
}

// ---- media ----
export const LOCAL_MEDIA_DIR = path.resolve('data/media');

// Size caps: images are small; video is capped because the publisher Lambda buffers a whole video in memory (YouTube).
export const MAX_BYTES = { image: 30 * 1024 * 1024, video: 500 * 1024 * 1024 };
const ALLOWED = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|quicktime|webm|x-m4v))$/;

export async function createUpload({ filename = '', contentType = '', size = 0 }) {
  const type = contentType.startsWith('video/') ? 'video' : contentType.startsWith('image/') ? 'image' : null;
  if (!type || !ALLOWED.test(contentType)) throw new HttpError(400, 'Use a JPG, PNG, WebP or GIF image, or an MP4, MOV or WebM video');
  size = Number(size) || 0;
  if (size <= 0) throw new HttpError(400, 'Unknown file size');
  if (size > MAX_BYTES[type])
    throw new HttpError(400, `${type === 'video' ? 'Videos' : 'Images'} can be at most ${MAX_BYTES[type] / 1024 / 1024} MB`);
  const ext = (path.extname(filename).toLowerCase().replace(/[^.\w]/g, '') || '').slice(0, 8);
  const key = `media/${crypto.randomUUID()}${ext}`;
  if (LOCAL) return { key, mediaType: type, uploadUrl: `/api/local-upload?key=${encodeURIComponent(key)}` };

  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const uploadUrl = await getSignedUrl(
    new S3Client(awsConfig()),
    new PutObjectCommand({ Bucket: process.env.MEDIA_BUCKET, Key: key, ContentType: contentType, ContentLength: size }),
    { expiresIn: 900 }
  );
  return { key, mediaType: type, uploadUrl };
}

async function deleteMedia(key) {
  if (LOCAL) return fs.promises.unlink(path.join(LOCAL_MEDIA_DIR, path.basename(key)));
  const { S3Client, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  await new S3Client(awsConfig()).send(new DeleteObjectCommand({ Bucket: process.env.MEDIA_BUCKET, Key: key }));
}


// Remove a whole business: its accounts (cancelling their queued posts) and its posts.
export async function removeBusiness(businessId) {
  for (const a of await accountsOf(businessId)) await disconnectAccount(businessId, a.id);
  for (const p of (await store.listPosts()).filter((p) => p.businessId === businessId)) await deletePost(businessId, p.id);
  await store.deleteBusiness(businessId);
}
