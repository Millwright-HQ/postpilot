import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { startFlow } from '@/lib/oauth.js';
import { publicBaseUrl, platformAllowed } from '@/lib/env.js';
import { requireBusiness } from '@/lib/auth.js';

export async function GET(_req, { params }) {
  const { business } = await requireBusiness({ write: true });
  const id = (await params).id;
  const allowed = { meta: ['facebook', 'instagram'], instagram: ['instagram'], google: ['youtube'], tiktok: ['tiktok'] }[id] ?? [id];
  if (!allowed.some((p) => platformAllowed(business, p)))
    return NextResponse.redirect(`${publicBaseUrl()}/app?error=${encodeURIComponent("That platform isn't available on the free plan yet")}`);
  const r = startFlow(id, business.id);
  if (r.error) return NextResponse.redirect(`${publicBaseUrl()}/?error=${encodeURIComponent(r.error)}`);
  (await cookies()).set('pp_oauth', r.nonce, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/auth',
    maxAge: 600,
  });
  return NextResponse.redirect(r.url);
}
