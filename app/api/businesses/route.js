import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { BIZ_COOKIE, businessesOf, cookieOpts, requireUser, roleIn } from '@/lib/auth.js';
import { HttpError, fail } from '@/lib/errors.js';
import * as store from '@/lib/store.js';

export async function POST(request) {
  try {
    const user = await requireUser();
    const name = String((await request.json().catch(() => ({}))).name || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'Enter a business name');
    // Someone who owns a pre-plan (unlimited) business keeps that; everyone else's new businesses are free plan.
    const unlimited = (await businessesOf(user.id)).some((b) => roleIn(b, user.id) === 'owner' && !b.plan);
    const business = {
      id: crypto.randomUUID(), name, ownerId: user.id,
      members: [{ userId: user.id, role: 'owner' }], timezone: 'UTC', createdAt: new Date().toISOString(),
      ...(unlimited ? {} : { plan: 'free' }),
    };
    await store.putBusiness(business);
    (await cookies()).set(BIZ_COOKIE, business.id, cookieOpts(365 * 86400));
    return Response.json({ id: business.id, name }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
