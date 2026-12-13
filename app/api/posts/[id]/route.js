import { requireBusiness } from '@/lib/auth.js';
import { reschedulePost, deletePost, fail } from '@/lib/service.js';

export async function PATCH(request, { params }) {
  try {
    const { business } = await requireBusiness({ write: true });
    const { scheduledAt } = await request.json();
    return Response.json(await reschedulePost(business.id, (await params).id, scheduledAt));
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { business } = await requireBusiness({ write: true });
    await deletePost(business.id, (await params).id);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
