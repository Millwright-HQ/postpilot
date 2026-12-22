import { cookies } from 'next/headers';
import { BIZ_COOKIE, businessesOf, requireUser, roleIn } from '@/lib/auth.js';
import { COOKIE } from '@/lib/session.js';
import { verifyPassword } from '@/lib/password.js';
import { HttpError } from '@/lib/errors.js';
import { removeBusiness } from '@/lib/service.js';
import * as store from '@/lib/store.js';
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
      plan: active?.plan ?? null,
    });
  } catch (e) {
    return fail(e);
  }
}

// Delete my account: removes every business I own alone (its accounts, tokens, posts and media),
// takes me out of businesses others own, then deletes my user record and API tokens.
// Refuses while I own a business that has other members, so nobody loses a shared business by surprise.
export async function DELETE(request) {
  try {
    const user = await requireUser();
    const { password } = await request.json().catch(() => ({}));
    if (!verifyPassword(password ?? '', user.passwordHash)) throw new HttpError(403, 'Wrong password');
    const list = await businessesOf(user.id);
    const shared = list.filter((b) => roleIn(b, user.id) === 'owner' && b.members.length > 1);
    if (shared.length)
      throw new HttpError(409, `You own ${shared.map((b) => b.name).join(', ')}, which other people use. Remove them or delete that business first.`);
    for (const b of list) {
      if (roleIn(b, user.id) === 'owner') await removeBusiness(b.id);
      else await store.updateBusiness(b.id, { members: b.members.filter((m) => m.userId !== user.id) });
    }
    await store.deleteUser(user.id);
    const jar = await cookies();
    jar.delete(COOKIE);
    jar.delete(BIZ_COOKIE);
    return new Response(null, { status: 204 });
  } catch (e) {
    return fail(e);
  }
}
