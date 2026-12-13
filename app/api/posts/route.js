import { requireBusiness } from '@/lib/auth.js';
import { listPostsView, createPost, fail } from '@/lib/service.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { business } = await requireBusiness();
    return Response.json(await listPostsView(business.id));
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request) {
  try {
    const { business } = await requireBusiness({ write: true });
    return Response.json(await createPost(business.id, await request.json()), { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
