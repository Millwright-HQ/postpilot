import { requireUser } from '@/lib/auth.js';
import { fail } from '@/lib/errors.js';
import { createToken, listTokens, revokeToken } from '@/lib/tokens.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json({ tokens: listTokens(await requireUser()) });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(request) {
  try {
    const user = await requireUser();
    const { name } = await request.json().catch(() => ({}));
    return Response.json(await createToken(user, name), { status: 201 });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(request) {
  try {
    const user = await requireUser();
    await revokeToken(user, new URL(request.url).searchParams.get('id'));
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
