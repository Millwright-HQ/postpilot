import { requireBusiness } from '@/lib/auth.js';
import { retryPost, fail } from '@/lib/service.js';

export async function POST(_req, { params }) {
  try {
    const { business } = await requireBusiness({ write: true });
    return Response.json(await retryPost(business.id, (await params).id));
  } catch (e) {
    return fail(e);
  }
}
