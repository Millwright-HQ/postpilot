/** @type {import('next').NextConfig} */
export default {
  // The UI is a static page in /public; serve it at / and /login.
  async rewrites() {
    return [
      { source: '/', destination: '/app.html' },
      { source: '/login', destination: '/login.html' },
      { source: '/signup', destination: '/signup.html' },
      { source: '/forgot', destination: '/forgot.html' },
      { source: '/reset', destination: '/reset.html' },
      { source: '/privacy', destination: '/privacy.html' },
      { source: '/terms', destination: '/terms.html' },
    ];
  },
};
