import { saveAccount } from '@/lib/oauth.js';
import { fail, HttpError } from '@/lib/service.js';

// Connect Instagram with a token generated in the Meta dashboard
// (app -> Instagram use case -> "Generate access tokens" -> Generate token).
// Sits behind the owner session (see proxy.js). The token is verified with Instagram before saving.
export async function POST(request) {
  try {
    const { accessToken } = await request.json();
    const token = String(accessToken || '').trim();
    if (!token) throw new HttpError(400, 'Paste the Instagram access token');

    const res = await fetch(
      `https://graph.instagram.com/v21.0/me?${new URLSearchParams({ fields: 'user_id,username', access_token: token })}`
    );
    const me = await res.json().catch(() => ({}));
    if (!res.ok || me.error) throw new HttpError(400, `Instagram rejected the token: ${me.error?.message || res.status}`);

    // Dashboard tokens are long-lived (60 days); PostPilot renews them automatically before they expire.
    await saveAccount({
      platform: 'instagram',
      via: 'instagram',
      externalId: String(me.user_id || me.id),
      name: `@${me.username}`,
      accessToken: token,
      expiresAt: new Date(Date.now() + 60 * 86400_000).toISOString(),
    });
    return Response.json({ name: `@${me.username}` }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
}
