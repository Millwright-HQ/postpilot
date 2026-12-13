import { cookies } from 'next/headers';
import { COOKIE } from '@/lib/session.js';
import { BIZ_COOKIE } from '@/lib/auth.js';

export async function POST() {
  const jar = await cookies();
  jar.delete(COOKIE);
  jar.delete(BIZ_COOKIE);
  return Response.json({ ok: true });
}
