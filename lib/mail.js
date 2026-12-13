// Transactional email through Resend's HTTP API (https://resend.com), so there is nothing to install.
// Set RESEND_API_KEY and MAIL_FROM (a sender on a domain you verified with Resend), e.g. "PostPilot <hello@yourdomain.com>".
// Without them (or in local mode) the message is only logged, so dev works with no email setup.
import { LOCAL } from './env.js';

export async function sendMail({ to, subject, text }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from || LOCAL) {
    console.log(`[mail not sent: ${LOCAL ? 'local mode' : 'RESEND_API_KEY / MAIL_FROM not set'}] to=${to} subject="${subject}"\n${text}`);
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return true;
  } catch (e) {
    console.error('sendMail failed:', e.message);
    return false;
  }
}
