import type { Metadata } from 'next'
import App from '@/components/manshya/App'
import { getPayloadClient } from '@/lib/payload'
import { effectiveStatus, findVacancy } from '@/lib/careers-server'
import { siteUrl } from '@/lib/seo'
export const dynamic = 'force-dynamic'

async function load(slug: string) { try { return await findVacancy(await getPayloadClient(), slug) } catch { return null } }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const v = await load(slug)
  if (!v) return { title: 'Vacancy \u00b7 Manshya Bank Careers', robots: { index: false } }
  const title = `${v.title} \u00b7 Careers at Manshya Bank`
  return { title, description: v.summary, alternates: { canonical: `/careers/jobs/${slug}` }, openGraph: { title, description: v.summary, type: 'website', url: `/careers/jobs/${slug}` }, robots: v.demonstration || effectiveStatus(v) !== 'open' ? { index: false } : undefined }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const v = await load(slug)
  const ld = v && !v.demonstration && effectiveStatus(v) === 'open' ? {
    '@context': 'https://schema.org', '@type': 'JobPosting', title: v.title, description: v.summary, identifier: { '@type': 'PropertyValue', name: 'Manshya Bank', value: v.reference },
    datePosted: String((v as unknown as { createdAt?: string }).createdAt ?? '').slice(0, 10) || undefined, validThrough: v.closingDate ?? undefined,
    employmentType: v.employmentType === 'Part-time' ? 'PART_TIME' : v.employmentType === 'Contract' ? 'CONTRACTOR' : 'FULL_TIME',
    hiringOrganization: { '@type': 'Organization', name: 'Manshya Bank (VINK Group Pty Ltd)', sameAs: siteUrl() },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: 'ZM', addressLocality: v.location } }, url: `${siteUrl()}/careers/jobs/${slug}`,
  } : null
  return <>
    {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />}
    <App key={`job-${slug}`} initialPage="Careers" careers={{ view: 'job', slug }} />
  </>
}
