/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    const staticData = 'public, max-age=3600, stale-while-revalidate=604800'
    return [
      { source: '/data/:path*', headers: [{ key: 'Cache-Control', value: staticData }] },
      { source: '/geo/:path*', headers: [{ key: 'Cache-Control', value: staticData }] },
      { source: '/maplibre/:path*', headers: [{ key: 'Cache-Control', value: staticData }] },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default nextConfig
