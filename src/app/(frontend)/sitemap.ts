import type { MetadataRoute } from 'next'
import { getPayloadClient } from '@/lib/payload'
import { PUBLIC_PATHS, siteUrl } from '@/lib/seo'
import { effectiveStatus } from '@/lib/careers-server'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl()
  const pages: MetadataRoute.Sitemap = PUBLIC_PATHS.map(p => ({ url: `${base}/${p}`, changeFrequency: 'monthly', priority: p === '' ? 1 : 0.7 }))
  try {
    const payload = await getPayloadClient()
    const rows = await payload.find({ collection: 'vacancies', overrideAccess: true, depth: 0, limit: 500, where: { and: [{ status: { equals: 'open' } }, { demonstration: { not_equals: true } }] } })
    for (const v of rows.docs) if (effectiveStatus(v) === 'open') pages.push({ url: `${base}/careers/jobs/${v.slug}`, changeFrequency: 'weekly', priority: 0.5, lastModified: v.updatedAt })
  } catch { /* the sitemap still lists the fixed pages */ }
  return pages
}
