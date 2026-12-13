import { connectorInfo } from '@/lib/oauth.js';
import { requireBusiness } from '@/lib/auth.js';
import { publicAccount, accountsOf, fail } from '@/lib/service.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { business, role } = await requireBusiness();
    const accounts = (await accountsOf(business.id)).map(publicAccount).sort((a, b) => a.name.localeCompare(b.name));
    return Response.json({ accounts, connectors: connectorInfo(), role });
  } catch (e) {
    return fail(e);
  }
}
