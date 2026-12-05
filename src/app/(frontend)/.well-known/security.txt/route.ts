import { siteUrl } from '@/lib/seo'

export const dynamic = 'force-dynamic'

/** RFC 9116 security contact file, so researchers know how to reach us. The expiry is always about a year ahead. */
export function GET() {
  const expires = new Date(Date.now() + 330 * 24 * 60 * 60 * 1000).toISOString()
  const body = [
    'Contact: tel:+260955548500',
    `Contact: ${siteUrl()}/security`,
    `Expires: ${expires}`,
    'Preferred-Languages: en',
    `Canonical: ${siteUrl()}/.well-known/security.txt`,
    '',
  ].join('\n')
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
