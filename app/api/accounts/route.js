import { connectorInfo } from '@/lib/oauth.js';
import { freePlatforms, isFree } from '@/lib/env.js';
import { requireBusiness } from '@/lib/auth.js';
import { publicAccount, accountsOf, fail } from '@/lib/service.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { business, role } = await requireBusiness();
    const accounts = (await accountsOf(business.id)).map(publicAccount).sort((a, b) => a.name.localeCompare(b.name));
    const conn = { meta: ['facebook', 'instagram'], instagram: ['instagram'], google: ['youtube'], tiktok: ['tiktok'] };
    const connectors = isFree(business)
      ? connectorInfo().filter((c) => (conn[c.id] ?? [c.id]).some((p) => freePlatforms().includes(p)))
      : connectorInfo();
    return Response.json({ accounts, connectors, role, plan: business.plan ?? null, igToken: !isFree(business) || freePlatforms().includes('instagram') });
  } catch (e) {
    return fail(e);
  }
}
