import { cookies } from 'next/headers';
import { BIZ_COOKIE, businessesOf, cookieOpts, requireUser } from '@/lib/auth.js';
import { HttpError, fail } from '@/lib/errors.js';

export async function POST(request) {
  try {
    const user = await requireUser();
    const { id } = await request.json().catch(() => ({}));
    if (!(await businessesOf(user.id)).some((b) => b.id === id)) throw new HttpError(404, 'Business not found');
    (await cookies()).set(BIZ_COOKIE, id, cookieOpts(365 * 86400));
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
