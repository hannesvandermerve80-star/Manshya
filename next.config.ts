import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const makePublicPreviewURL = (() => {
  const publicURL = process.env.FIGMA_PUBLIC_URL
  if (!publicURL) return undefined

  try {
    return new URL(publicURL)
  } catch {
    return undefined
  }
})()

const isDev = process.env.NODE_ENV === 'development'
// The Figma Make preview shows the site inside a frame, so framing is only blocked outside it.
const allowFraming = isDev || process.env.FIGMA === '1'
const googleTags = 'https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com'
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js writes small inline scripts into each page, so scripts cannot be restricted to files alone.
  `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval' " : ''}${googleTags}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${googleTags}`,
  "font-src 'self' data:",
  `connect-src 'self' ${googleTags}${isDev ? ' ws: wss:' : ''}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  allowFraming ? '' : "frame-ancestors 'none'",
  isDev ? '' : 'upgrade-insecure-requests',
].filter(Boolean).join('; ')
const noStore = [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }, { key: 'X-Content-Type-Options', value: 'nosniff' }]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), bluetooth=(), serial=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=()' },
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
        { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
        { key: 'X-DNS-Prefetch-Control', value: 'off' },
        ...(allowFraming ? [] : [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }]),
      ],
    }, { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    { source: '/app', headers: [{ key: 'Cache-Control', value: 'private, no-store' }] },
    // Anything that carries account, application or staff data is never stored by browsers or shared caches.
    ...['/banking/:path*', '/app-api/:path*', '/whatsapp-api/:path*', '/careers-api/:path*', '/staff/:path*', '/claim-account/:path*', '/admin/:path*'].map(source => ({ source, headers: noStore })),
    ...['application-documents', 'applications', 'users', 'support-requests', 'job-applications', 'job-application-documents', 'careers-audit', 'vacancies', 'whatsapp-sessions'].map(collection => ({
      source: `/api/${collection}/:path*`,
      headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
      ],
    }))]
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    root: path.resolve(dirname),
  },
  output: 'standalone',
  images: {
    loader: 'custom',
    loaderFile: './figma-image-loader.ts',
  },
  // Do not deliver a build with TypeScript errors.
  typescript: {
    ignoreBuildErrors: false,
  },
  // `next dev` serves the Make preview at a per-sandbox cross-origin host. Next
  // blocks its dev resources (`/_next/*`, HMR WebSocket, internal endpoints)
  // unless the origin is listed here, and a blocked HMR socket stalls Turbopack
  // so the Payload `/admin` panel renders blank in the preview iframe.
  // Dev-only - ignored by `next build`.
  //
  // Next.js compares the Origin hostname without its port for dev resources.
  allowedDevOrigins: makePublicPreviewURL ? [makePublicPreviewURL.hostname] : [],
  // Prerender source maps add ~100 MB per static build worker
  enablePrerenderSourceMaps: false,
  experimental: {
    // Caps static build workers (~250-380 MB each) to lower `next build` peak memory
    cpus: 2,
    // Payload Admin uses Next Server Actions. In the Make preview proxy, the
    // browser origin is the public sandbox host while `x-forwarded-host` points
    // at the local dev server. Allow only that exact platform-provisioned host.
    serverActions: {
      allowedOrigins: makePublicPreviewURL ? [makePublicPreviewURL.host] : [],
    },
  },
  env: {
    // Only inline a site URL that was actually configured. A hard-coded
    // localhost fallback would be baked into the bundle and make the origin
    // check in request-security.ts reject every POST from the real domain.
    ...(process.env.FIGMA_PUBLIC_URL || process.env.NEXT_PUBLIC_SITE_URL
      ? { NEXT_PUBLIC_SITE_URL: (process.env.FIGMA_PUBLIC_URL || process.env.NEXT_PUBLIC_SITE_URL) as string }
      : {}),
    // NOTE: Do not add FIGMA_OAUTH_CLIENT_SECRET, FIGMA_CONTENT_API_ACCESS_KEY,
    // or any other credential here. Values placed in `env` are inlined into
    // the JavaScript bundle by Next.js at build time and become readable by
    // anyone who can load the app's client assets. Server-side code
    // (payload.config.ts, route handlers, server components) can still read
    // these values from `process.env.*` without declaring them here. Only
    // public, non-secret values that explicitly need to be available in
    // browser code should be added - and those should use the `NEXT_PUBLIC_*`
    // naming convention.
    FIGMA_CONTENT_API_CONTENT_SYSTEM_ID: process.env.FIGMA_CONTENT_API_CONTENT_SYSTEM_ID,
    FIGMA_CONTENT_API_URL: process.env.FIGMA_CONTENT_API_URL,
    FIGMA_OAUTH_CLIENT_ID: process.env.FIGMA_OAUTH_CLIENT_ID,
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
