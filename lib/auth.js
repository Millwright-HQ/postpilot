// Who is calling, and which business are they working in. Used by every API route.
import { cookies } from 'next/headers';
import { COOKIE, sessionUid } from './session.js';
import { HttpError } from './errors.js';
import * as store from './store.js';

export const BIZ_COOKIE = 'pp_biz';
export const cookieOpts = (maxAge) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge,
});

export const normEmail = (e) => String(e || '').trim().toLowerCase();

export async function requireUser() {
  const uid = sessionUid((await cookies()).get(COOKIE)?.value);
  const user = uid ? await store.getUser(uid) : null;
  if (!user) throw new HttpError(401, 'Not logged in');
  // Only public sign-ups carry emailVerified:false; older users have no flag and are treated as verified.
  if (user.emailVerified === false) throw new HttpError(403, 'Confirm your email first');
  return user;
}

export const roleIn = (business, userId) => business.members?.find((m) => m.userId === userId)?.role ?? null;

export async function businessesOf(userId) {
  return (await store.listBusinesses()).filter((b) => roleIn(b, userId));
}

// The business the user is currently working in (cookie), falling back to their first one.
// `write: true` rejects viewers. `owner: true` demands the owner role.
export async function requireBusiness({ write = false, owner = false } = {}) {
  const user = await requireUser();
  const list = await businessesOf(user.id);
  if (!list.length) throw new HttpError(403, 'You do not belong to a business yet');
  const wanted = (await cookies()).get(BIZ_COOKIE)?.value;
  const business = list.find((b) => b.id === wanted) ?? list[0];
  const role = roleIn(business, user.id);
  if (owner && role !== 'owner') throw new HttpError(403, 'Only the owner can do that');
  if (write && role === 'viewer') throw new HttpError(403, 'Viewers cannot change anything');
  return { user, business, role };
}
