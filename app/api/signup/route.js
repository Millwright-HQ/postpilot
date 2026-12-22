import crypto from 'node:crypto';
import { normEmail } from '@/lib/auth.js';
import { sendVerifyEmail } from '@/lib/verify-email.js';
import { MIN_PASSWORD, hashPassword } from '@/lib/password.js';
import { signupsOpen } from '@/lib/env.js';
import { HttpError, fail } from '@/lib/errors.js';
import * as store from '@/lib/store.js';

export async function GET() {
  return Response.json({ open: signupsOpen() });
}

export async function POST(request) {
  try {
    if (!signupsOpen()) throw new HttpError(403, 'Sign-ups are not open yet');
    const b = await request.json().catch(() => ({}));
    const email = normEmail(b.email);
    const name = String(b.name || '').trim().slice(0, 80);
    const businessName = String(b.businessName || '').trim().slice(0, 80);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Enter a valid email');
    if (!name) throw new HttpError(400, 'Enter your name');
    if (!businessName) throw new HttpError(400, 'Enter a business name');
    if (b.agree !== true) throw new HttpError(400, 'Please confirm you are 18 or older and accept the Terms and Privacy Policy');
    if (String(b.password || '').length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    if (await store.getUserByEmail(email)) throw new HttpError(409, 'An account with this email already exists');

    const now = new Date().toISOString();
    const user = { id: crypto.randomUUID(), email, name, passwordHash: hashPassword(b.password), emailVerified: false, createdAt: now };
    const business = {
      id: crypto.randomUUID(), name: businessName, ownerId: user.id,
      members: [{ userId: user.id, role: 'owner' }], timezone: 'UTC', plan: 'free', createdAt: now,
    };
    await store.putUser(user);
    await store.putBusiness(business);
    // No session until the email is confirmed: the link in this mail signs them in.
    await sendVerifyEmail(user);
    return Response.json({ ok: true, verify: true }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
