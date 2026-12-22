import { cookies } from 'next/headers';
import { COOKIE, newSession } from '@/lib/session.js';
import { BIZ_COOKIE, cookieOpts, normEmail, businessesOf } from '@/lib/auth.js';
import { ensureBootstrap } from '@/lib/bootstrap.js';
import { DUMMY_HASH, verifyPassword } from '@/lib/password.js';
import * as store from '@/lib/store.js';
import { sendVerifyEmail } from '@/lib/verify-email.js';

// naive brute-force brake: failed attempts per email slow down (per server instance)
const failures = new Map();

export async function POST(request) {
  const { email, password } = await request.json().catch(() => ({}));
  const e = normEmail(email);
  await ensureBootstrap();
  const n = failures.get(e) ?? 0;
  if (n >= 5) await new Promise((r) => setTimeout(r, Math.min(n, 10) * 500));

  const user = e ? await store.getUserByEmail(e) : null;
  const ok = verifyPassword(password ?? '', user?.passwordHash ?? DUMMY_HASH) && !!user;
  if (!ok) {
    failures.set(e, n + 1);
    return Response.json({ error: 'Wrong email or password' }, { status: 401 });
  }
  failures.delete(e);
  if (user.emailVerified === false) {
    await sendVerifyEmail(user);
    return Response.json({ error: 'Confirm your email first. Check your inbox for our link (we send a new one at most every 2 minutes).' }, { status: 403 });
  }
  const jar = await cookies();
  jar.set(COOKIE, newSession(user.id), cookieOpts(30 * 86400));
  const first = (await businessesOf(user.id))[0];
  if (first) jar.set(BIZ_COOKIE, first.id, cookieOpts(365 * 86400));
  return Response.json({ ok: true });
}
