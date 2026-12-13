// First run: create the owner account (and their business) from environment settings, and move any
// data created before multi-user support into that business. Runs only while there are no users.
//   ADMIN_EMAIL, ADMIN_PASSWORD   the owner's login (the password is hashed, never stored as-is)
//   ADMIN_NAME, BOOTSTRAP_BUSINESS  optional display name and business name
import crypto from 'node:crypto';
import * as store from './store.js';
import { hashPassword } from './password.js';
import { normEmail } from './auth.js';

let done = false;

export async function ensureBootstrap() {
  if (done) return;
  if (await store.anyUser()) return (done = true);
  const email = normEmail(process.env.ADMIN_EMAIL);
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;

  const userId = crypto.randomUUID();
  const businessId = crypto.randomUUID();
  const now = new Date().toISOString();
  await store.putUser({
    id: userId, email, name: process.env.ADMIN_NAME || email.split('@')[0],
    passwordHash: hashPassword(password), createdAt: now,
  });
  await store.putBusiness({
    id: businessId, name: process.env.BOOTSTRAP_BUSINESS || 'My business', ownerId: userId,
    members: [{ userId, role: 'owner' }], timezone: 'UTC', createdAt: now,
  });
  for (const a of await store.listAccounts()) if (!a.businessId) await store.updateAccount(a.id, { businessId });
  for (const p of await store.listPosts()) if (!p.businessId) await store.updatePost(p.id, { businessId });
  done = true;
}
