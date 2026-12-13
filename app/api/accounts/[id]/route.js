import { requireBusiness } from '@/lib/auth.js';
import { disconnectAccount, fail } from '@/lib/service.js';

export async function DELETE(_req, { params }) {
  try {
    const { business } = await requireBusiness({ write: true });
    await disconnectAccount(business.id, (await params).id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
