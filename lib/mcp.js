// A small MCP (Model Context Protocol) server over Streamable HTTP, stateless JSON responses.
// It lets Claude (Claude Code, Claude Desktop through mcp-remote, other MCP clients) manage the
// posts of the businesses a user belongs to. Auth: "Authorization: Bearer pp_..." (see lib/tokens.js).
import { businessesOf, roleIn } from './auth.js';
import { HttpError } from './errors.js';
import { ingestMedia, storeBuffer } from './media-ingest.js';
import * as store from './store.js';
import { verifyTarget } from './verify.js';
import { isDryRun } from './env.js';
import { createPost, deletePost, listPostsView, reschedulePost, retryPost, accountsOf, publicAccount, postView } from './service.js';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const biz = { type: 'string', description: 'Business id (see list_businesses). Optional: defaults to your first business.' };

const TOOLS = [
  { name: 'list_businesses', description: 'List the businesses you can post for, with your role in each.', inputSchema: { type: 'object', properties: {} }, run: async (u) => (await businessesOf(u.id)).map((b) => ({ id: b.id, name: b.name, role: roleIn(b, u.id), timezone: b.timezone })) },
  { name: 'list_accounts', description: 'List the connected social accounts (Instagram, TikTok, YouTube, Facebook) of a business. Use their ids with create_post.', inputSchema: { type: 'object', properties: { businessId: biz } },
    run: async (u, a) => { const { b } = await pick(u, a); return (await accountsOf(b.id)).map(publicAccount); } },
  { name: 'list_posts', description: 'List scheduled and published posts of a business, soonest first, with the status of each destination.',
    inputSchema: { type: 'object', properties: { businessId: biz, from: { type: 'string', description: 'ISO date/time; only posts at or after it' }, to: { type: 'string', description: 'ISO date/time; only posts before it' }, status: { type: 'string', enum: ['scheduled', 'published', 'failed'] }, limit: { type: 'number', description: 'Default 50, max 200' } } },
    run: async (u, a) => {
      const { b } = await pick(u, a);
      const from = a.from ? new Date(a.from).getTime() : -Infinity, to = a.to ? new Date(a.to).getTime() : Infinity;
      const overall = (p) => (p.targets.some((t) => t.status === 'failed') ? 'failed' : p.targets.every((t) => t.status === 'published') ? 'published' : 'scheduled');
      return (await listPostsView(b.id))
        .filter((p) => { const t = new Date(p.scheduledAt).getTime(); return t >= from && t < to && (!a.status || overall(p) === a.status); })
        .slice(0, Math.min(Number(a.limit) || 50, 200))
        .map((p) => ({ id: p.id, scheduledAt: p.scheduledAt, caption: p.caption, status: overall(p), media: p.mediaType, targets: p.targets.map((t) => ({ platform: t.platform, account: t.accountName, status: t.status, error: t.error })) }));
    } },
  { name: 'create_post', description: 'Schedule a post to one or more connected accounts. Instagram, TikTok and YouTube need an image or video: pass mediaUrl (public https link) or, for small images only, mediaBase64 + mediaContentType. Omit scheduledAt to publish right away. Afterwards call check_post (with waitSeconds) to confirm it really went live; call app_status first if you are unsure the app is live and not in dry-run mode.',
    inputSchema: { type: 'object', required: ['accountIds'], properties: { businessId: biz, mediaBase64: { type: 'string', description: 'Base64 image bytes (max about 3 MB). Prefer mediaUrl for anything larger and for video.' }, mediaContentType: { type: 'string', description: 'e.g. image/png; required with mediaBase64' }, caption: { type: 'string' }, accountIds: { type: 'array', items: { type: 'string' }, description: 'Account ids from list_accounts' }, scheduledAt: { type: 'string', description: 'When to publish, ISO 8601 with a time zone offset, e.g. 2026-12-20T18:00:00+05:30. Omit to publish now.' }, mediaUrl: { type: 'string', description: 'Public https URL of the image or video' } } },
    write: true,
    run: async (u, a) => {
      const { b } = await pick(u, a, true);
      const media = a.mediaUrl ? await ingestMedia(a.mediaUrl)
        : a.mediaBase64 ? await storeBuffer(Buffer.from(a.mediaBase64, 'base64'), String(a.mediaContentType || '').toLowerCase())
        : null;
      const p = await createPost(b.id, { caption: a.caption, accountIds: a.accountIds, scheduledAt: a.scheduledAt || new Date(Date.now() + 2000).toISOString(), mediaKey: media?.key ?? null, mediaType: media?.mediaType ?? null });
      return { id: p.id, scheduledAt: p.scheduledAt, dryRun: isDryRun(), targets: p.targets.map((t) => ({ platform: t.platform, account: t.accountName, status: t.status })), next: 'Call check_post with this id to confirm it is live.' };
    } },
  { name: 'check_post', description: 'Check what really happened to a post. Reports each destination\'s status, error and attempts (errorDetail: the platform\'s code, failed step and log id; errorLog: every failed attempt), and for published ones asks the platform itself whether the post exists (live: true/false, plus its URL). Set waitSeconds (max 45) to wait for a due post to finish publishing first. Never report a post as published unless live is true.',
    inputSchema: { type: 'object', required: ['postId'], properties: { businessId: biz, postId: { type: 'string' }, waitSeconds: { type: 'number', description: 'Wait up to this long for pending destinations to finish (default 0, max 45)' } } },
    run: async (u, a) => {
      const { b } = await pick(u, a);
      const deadline = Date.now() + Math.min(Number(a.waitSeconds) || 0, 45) * 1000;
      let p;
      for (;;) {
        p = await postView(b.id, a.postId);
        if (!p) throw new HttpError(404, 'Post not found');
        const open = p.targets.some((t) => t.status === 'scheduled' && new Date(t.runAt).getTime() <= Date.now() + 5000);
        if (!open || Date.now() > deadline) break;
        await new Promise((r) => setTimeout(r, 3000));
      }
      const targets = [];
      for (const t of p.targets) {
        const v = await verifyTarget(t, t.accountId ? await store.getAccount(t.accountId) : null);
        targets.push({ platform: t.platform, account: t.accountName, status: t.status, attempts: t.attempts, error: t.error || null, errorDetail: t.errorDetail || null, errorLog: t.errorLog || [], publishedAt: t.publishedAt || null, live: v.live, platformState: v.state, url: v.url || null, note: v.detail });
      }
      const verdict = targets.every((t) => t.live === true) ? 'all live' : targets.some((t) => t.status === 'failed') ? 'some failed' : targets.some((t) => t.status === 'scheduled') ? 'still pending' : 'not confirmed live';
      return { id: p.id, scheduledAt: p.scheduledAt, caption: p.caption, dryRun: isDryRun(), verdict, targets };
    } },
  { name: 'app_status', description: 'Health check: whether the app is really posting (dryRun false) or only simulating, and each account\'s connection and token expiry. Call this before telling the user a post went out.', inputSchema: { type: 'object', properties: { businessId: biz } },
    run: async (u, a) => { const { b } = await pick(u, a); const now = Date.now(); return { dryRun: isDryRun(), note: isDryRun() ? 'DRY_RUN is on: posts are only simulated and nothing reaches the platforms.' : 'Live: posts are really published.', accounts: (await accountsOf(b.id)).map((x) => ({ id: x.id, platform: x.platform, name: x.name, tokenExpires: x.expiresAt || null, expired: x.expiresAt ? new Date(x.expiresAt).getTime() < now : false })) }; } },
  { name: 'reschedule_post', description: 'Move a scheduled (or failed) post to a new time.', write: true,
    inputSchema: { type: 'object', required: ['postId', 'scheduledAt'], properties: { businessId: biz, postId: { type: 'string' }, scheduledAt: { type: 'string', description: 'ISO 8601 with offset' } } },
    run: async (u, a) => { const { b } = await pick(u, a, true); const p = await reschedulePost(b.id, a.postId, a.scheduledAt); return { id: p.id, scheduledAt: p.scheduledAt }; } },
  { name: 'retry_post', description: 'Retry the failed destinations of a post now.', write: true,
    inputSchema: { type: 'object', required: ['postId'], properties: { businessId: biz, postId: { type: 'string' } } },
    run: async (u, a) => { const { b } = await pick(u, a, true); const p = await retryPost(b.id, a.postId); return { id: p.id, targets: p.targets.map((t) => ({ platform: t.platform, status: t.status })) }; } },
  { name: 'delete_post', description: 'Delete a post and cancel its schedule. Posts already published stay on the platforms.', write: true,
    inputSchema: { type: 'object', required: ['postId'], properties: { businessId: biz, postId: { type: 'string' } } },
    run: async (u, a) => { const { b } = await pick(u, a, true); await deletePost(b.id, a.postId); return { deleted: a.postId }; } },
];

async function pick(user, args, write = false) {
  const list = await businessesOf(user.id);
  if (!list.length) throw new HttpError(403, 'You do not belong to a business yet');
  const b = args.businessId ? list.find((x) => x.id === args.businessId) : list[0];
  if (!b) throw new HttpError(404, 'Unknown businessId. Call list_businesses first.');
  if (write && roleIn(b, user.id) === 'viewer') throw new HttpError(403, 'Viewers cannot change anything');
  return { b };
}

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const err = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

async function handleOne(msg, user) {
  const { id, method, params = {} } = msg;
  if (id === undefined) return null; // notification
  switch (method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'postpilot', version: '1.0.0' },
        instructions: 'PostPilot schedules social posts. Call list_businesses and list_accounts first, then create_post. Times need an explicit UTC offset.',
      });
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: TOOLS.map(({ run, write, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return err(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const out = await tool.run(user, params.arguments ?? {});
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
      } catch (e) {
        return ok(id, { isError: true, content: [{ type: 'text', text: e.message || 'Error' }] });
      }
    }
    default:
      return err(id, -32601, `Method not found: ${method}`);
  }
}

export async function handleMcp(body, user) {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleOne(m, user)))).filter(Boolean);
    return out.length ? out : null;
  }
  return handleOne(body, user);
}
