import { cookies } from 'next/headers';
import { BIZ_COOKIE, businessesOf, cookieOpts, requireUser, roleIn } from '@/lib/auth.js';
import { HttpError, fail } from '@/lib/errors.js';
import { removeBusiness } from '@/lib/service.js';
import * as store from '@/lib/store.js';

async function ownedBusiness(id) {
  const user = await requireUser();
  const list = await businessesOf(user.id);
  const b = list.find((x) => x.id === id);
  if (!b) throw new HttpError(404, 'Business not found');
  if (roleIn(b, user.id) !== 'owner') throw new HttpError(403, 'Only the owner can do that');
  return { user, b, list };
}

export async function PATCH(request, { params }) {
  try {
    const { b } = await ownedBusiness((await params).id);
    const body = await request.json().catch(() => ({}));
    const fields = {};
    if (body.name !== undefined) {
      fields.name = String(body.name).trim().slice(0, 80);
      if (!fields.name) throw new HttpError(400, 'Enter a business name');
    }
    if (body.timezone !== undefined) {
      try { new Intl.DateTimeFormat('en', { timeZone: body.timezone }); } catch { throw new HttpError(400, 'Unknown time zone'); }
      fields.timezone = body.timezone;
    }
    await store.updateBusiness(b.id, fields);
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { b, list } = await ownedBusiness((await params).id);
    if (list.length < 2) throw new HttpError(400, 'You cannot delete your only business');
    await removeBusiness(b.id);
    const next = list.find((x) => x.id !== b.id);
    (await cookies()).set(BIZ_COOKIE, next.id, cookieOpts(365 * 86400));
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
