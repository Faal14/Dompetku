import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:8000';

const nextConfig: NextConfig = {
  // Meneruskan /api/* ke backend Python, jadi tidak perlu mengatur CORS.
  async rewrites() {
    return [{ source: '/api/:path*', destination: API_URL + '/api/:path*' }];
  },
};

export default nextConfig;