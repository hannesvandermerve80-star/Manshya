import App from '@/components/manshya/App'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { PAGE_META, SITE_NAME } from '@/lib/seo'

const pages: Record<string, string> = {
  personal: 'Personal', business: 'Business', corporate: 'Corporate', borrow: 'Borrow',
  wealth: 'Wealth', insure: 'Insure', technology: 'Technology', security: 'Security',
  help: 'Help', about: 'About', leadership: 'Leadership', fx: 'FX', contact: 'Contact', apply: 'Onboarding', login: 'Login', dashboard: 'Dashboard', terms: 'Terms', privacy: 'Privacy', cookies: 'Cookies', 'responsible-ai': 'Responsible AI', 'modern-slavery-statement': 'Modern slavery statement', whistleblowing: 'Whistleblowing', status: 'Status', 'accessibility-statement': 'Accessibility statement', 'fees-and-rates': 'Fees and rates',
}
export const dynamicParams = false
export function generateStaticParams() {
  return Object.keys(pages).map(section => ({ section }))
}
export async function generateMetadata({ params }: { params: Promise<{ section: string }> }): Promise<Metadata> {
  const { section } = await params
  const m = PAGE_META[section]
  if (!m) return {}
  const title = `${m.title} \u00b7 ${SITE_NAME}`
  return { title, description: m.description, alternates: { canonical: `/${section}` }, openGraph: { title, description: m.description, url: `/${section}`, siteName: SITE_NAME, type: 'website' }, twitter: { card: 'summary_large_image', title, description: m.description }, ...(m.index === false ? { robots: { index: false, follow: false } } : {}) }
}

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params
  if (!pages[section]) notFound()
  return <App key={section} initialPage={pages[section]} />
}
