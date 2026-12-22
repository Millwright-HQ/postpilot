/** @type {import('next').NextConfig} */
export default {
  // The UI is a static page in /public; serve it at / and /login.
  async rewrites() {
    return [
      { source: '/', destination: '/app.html' },
      { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/metadata' },
      { source: '/.well-known/oauth-authorization-server/:path*', destination: '/api/oauth/metadata' },
      { source: '/.well-known/oauth-protected-resource', destination: '/api/oauth/resource' },
      { source: '/.well-known/oauth-protected-resource/:path*', destination: '/api/oauth/resource' },
      { source: '/app', destination: '/app.html' },
      { source: '/features', destination: '/site/features.html' },
      { source: '/pricing', destination: '/site/pricing.html' },
      { source: '/contact', destination: '/site/contact.html' },
      { source: '/login', destination: '/login.html' },
      { source: '/signup', destination: '/signup.html' },
      { source: '/forgot', destination: '/forgot.html' },
      { source: '/reset', destination: '/reset.html' },
      { source: '/privacy', destination: '/privacy.html' },
      { source: '/terms', destination: '/terms.html' },
    ];
  },
};
