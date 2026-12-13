import { verify } from '@/lib/session.js';
import { MIN_PASSWORD, hashPassword } from '@/lib/password.js';
import { HttpError, fail } from '@/lib/errors.js';
import { fingerprint } from '@/lib/resettoken.js';
import * as store from '@/lib/store.js';

export async function POST(request) {
  try {
    const { token, password } = await request.json().catch(() => ({}));
    const t = verify(token);
    const user = t?.k === 'reset' ? await store.getUser(t.uid) : null;
    if (!user || t.fp !== fingerprint(user.passwordHash)) throw new HttpError(400, 'This reset link is invalid or has expired');
    if (String(password || '').length < MIN_PASSWORD) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    await store.updateUser(user.id, { passwordHash: hashPassword(password) });
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
