// Password hashing with scrypt (built in, no dependency). Format: s1$<salt>$<hash>.
import crypto from 'node:crypto';

export const MIN_PASSWORD = 8;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `s1$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPassword(password, stored) {
  const [v, s, h] = String(stored || '').split('$');
  if (v !== 's1' || !s || !h) return false;
  const want = Buffer.from(h, 'base64url');
  const got = crypto.scryptSync(String(password), Buffer.from(s, 'base64url'), want.length);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// A throwaway hash so unknown emails cost the same time as wrong passwords.
export const DUMMY_HASH = hashPassword('not-a-real-password');
