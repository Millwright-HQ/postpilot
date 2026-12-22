import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE, newSession, verify } from '@/lib/session.js';
import { BIZ_COOKIE, cookieOpts, businessesOf } from '@/lib/auth.js';
import { publicBaseUrl } from '@/lib/env.js';
import * as store from '@/lib/store.js';

export const dynamic = 'force-dynamic';

// The link from the confirmation email: marks the email confirmed and signs the user in.
export async function GET(request) {
  const st = verify(new URL(request.url).searchParams.get('token') || '');
  const user = st?.k === 'verify' && st.exp > Date.now() ? await store.getUser(st.uid) : null;
  if (!user) return NextResponse.redirect(`${publicBaseUrl()}/login?error=${encodeURIComponent('That confirmation link is invalid or expired. Sign in to get a new one.')}`);
  if (user.emailVerified === false) await store.updateUser(user.id, { emailVerified: true, emailVerifiedAt: new Date().toISOString() });
  const jar = await cookies();
  jar.set(COOKIE, newSession(user.id), cookieOpts(30 * 86400));
  const first = (await businessesOf(user.id))[0];
  if (first) jar.set(BIZ_COOKIE, first.id, cookieOpts(365 * 86400));
  return NextResponse.redirect(`${publicBaseUrl()}/app`);
}
