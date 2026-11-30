/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    // Lint runs in dev/CI, not as a gate on production builds.
    ignoreDuringBuilds: true,
  },
  // Enables src/instrumentation.ts — starts the Training Calendar reminder scheduler
  experimental: {
    instrumentationHook: true,
  },
};

export default nextConfig;
