import { requireBusiness } from '@/lib/auth.js';
import { tiktokCreatorInfo, fail } from '@/lib/service.js';

export const dynamic = 'force-dynamic';

// Fresh TikTok creator info for the posting screen (TikTok requires fetching it each time the screen opens).
export async function GET(_req, { params }) {
  try {
    const { business } = await requireBusiness({ write: true });
    return Response.json(await tiktokCreatorInfo(business.id, (await params).id));
  } catch (e) {
    return fail(e);
  }
}
