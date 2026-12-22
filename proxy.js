import { NextResponse } from 'next/server';
import { COOKIE, validSession } from '@/lib/session.js';

// Everything requires a signed-in user except the sign-in, sign-up, email-confirm and password pages/endpoints,
// the public website (/, /features, /pricing, /contact, /site/*), the public privacy/terms pages
// (Meta and TikTok must be able to fetch them) and static assets.
// (Local-dev media is public on purpose: it mimics S3 URLs that platforms fetch.)
export function proxy(request) {
  const { pathname } = request.nextUrl;
  if (validSession(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  // Signed-out visitors to the home page get the public website; signed-in users get the app.
  if (pathname === '/') return NextResponse.rewrite(new URL('/site/index.html', request.url));

  if (pathname.startsWith('/api/')) return Response.json({ error: 'Not logged in' }, { status: 401 });
  return NextResponse.redirect(new URL('/login', request.url));
}

export const config = {
  matcher: ['/((?!login|signup|forgot|reset|api/login|api/signup|api/forgot|api/reset|api/verify|api/mcp|api/oauth|\\.well-known|privacy|terms|pricing|features|contact|site/|media/|_next/|favicon).*)'],
};
