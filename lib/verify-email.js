// Email confirmation for public sign-ups: a signed, 24-hour link tied to the user id.
import { sign } from './session.js';
import { publicBaseUrl } from './env.js';
import { sendMail } from './mail.js';
import * as store from './store.js';

const RESEND_GAP_MS = 2 * 60_000; // at most one confirmation mail per user every 2 minutes

export async function sendVerifyEmail(user) {
  if (user.verifySentAt && Date.now() - new Date(user.verifySentAt).getTime() < RESEND_GAP_MS) return false;
  await store.updateUser(user.id, { verifySentAt: new Date().toISOString() });
  const token = sign({ k: 'verify', uid: user.id, exp: Date.now() + 24 * 3600_000 });
  return sendMail({
    to: user.email,
    subject: 'Confirm your PostPilot email',
    text: `Hi ${user.name || 'there'},\n\nOpen this link to confirm your email and finish creating your PostPilot account (valid for 24 hours):\n\n${publicBaseUrl()}/api/verify?token=${token}\n\nIf you did not sign up, ignore this email and nothing will happen.`,
  });
}
