import { siteUrl } from '@/lib/seo'

export const dynamic = 'force-dynamic'

/** Crawler rules: public pages are open; admin, account, application and API paths are kept out of search results. */
export function GET() {
  const body = ['User-agent: *', 'Allow: /', ...['/admin', '/api/', '/staff', '/banking/', '/careers-api/', '/careers/apply/', '/careers/track-application', '/apply', '/login', '/dashboard'].map(p => `Disallow: ${p}`), '', `Sitemap: ${siteUrl()}/sitemap.xml`, ''].join('\n')
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
