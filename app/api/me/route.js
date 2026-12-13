import { cookies } from 'next/headers';
import { BIZ_COOKIE, businessesOf, requireUser, roleIn } from '@/lib/auth.js';
import { isDryRun } from '@/lib/env.js';
import { fail } from '@/lib/errors.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const list = await businessesOf(user.id);
    const wanted = (await cookies()).get(BIZ_COOKIE)?.value;
    const active = list.find((b) => b.id === wanted) ?? list[0];
    return Response.json({
      user: { id: user.id, name: user.name, email: user.email },
      businesses: list.map((b) => ({ id: b.id, name: b.name, timezone: b.timezone, role: roleIn(b, user.id) })),
      activeBusinessId: active?.id ?? null,
      dryRun: isDryRun(),
    });
  } catch (e) {
    return fail(e);
  }
}
