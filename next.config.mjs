/** @type {import('next').NextConfig} */
// Pages are built as static files (out/). The API is a small Cloudflare Worker
// (worker/index.ts) that also serves these files. See SETUP.md.
const isDev = process.env.NODE_ENV === 'development';

const nextConfig = isDev
  ? {
      // `npm run dev`: Next serves the pages, `npm run dev:api` serves the API on :8787.
      async rewrites() {
        return [{ source: '/api/:path*', destination: 'http://127.0.0.1:8787/api/:path*' }];
      }
    }
  : { output: 'export', trailingSlash: false };

export default nextConfig;
