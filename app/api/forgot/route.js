import { sign } from '@/lib/session.js';
import { fingerprint } from '@/lib/resettoken.js';
import { normEmail } from '@/lib/auth.js';
import { publicBaseUrl } from '@/lib/env.js';
import { sendMail } from '@/lib/mail.js';
import * as store from '@/lib/store.js';

export async function POST(request) {
  const { email } = await request.json().catch(() => ({}));
  const user = await store.getUserByEmail(normEmail(email));
  if (user) {
    const token = sign({ k: 'reset', uid: user.id, fp: fingerprint(user.passwordHash), exp: Date.now() + 3600_000 });
    await sendMail({
      to: user.email,
      subject: 'Reset your PostPilot password',
      text: `Open this link to choose a new password (valid for 1 hour):\n\n${publicBaseUrl()}/reset?token=${token}\n\nIf you did not ask for this, ignore this email.`,
    });
  }
  // Same answer either way, so the form cannot be used to find out who has an account.
  return Response.json({ ok: true });
}
