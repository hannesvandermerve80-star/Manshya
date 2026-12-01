import App from '@/components/manshya/App'
import { notFound } from 'next/navigation'

const pages: Record<string, string> = {
  personal: 'Personal', business: 'Business', corporate: 'Corporate', borrow: 'Borrow',
  wealth: 'Wealth', insure: 'Insure', technology: 'Technology', security: 'Security',
  help: 'Help', about: 'About', leadership: 'Leadership', contact: 'Contact', apply: 'Onboarding', login: 'Login', dashboard: 'Dashboard', terms: 'Terms', privacy: 'Privacy', cookies: 'Cookies', 'responsible-ai': 'Responsible AI', 'modern-slavery-statement': 'Modern slavery statement', whistleblowing: 'Whistleblowing',
}
export const dynamicParams = false
export function generateStaticParams() {
  return Object.keys(pages).map(section => ({ section }))
}
export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params
  if (!pages[section]) notFound()
  return <App key={section} initialPage={pages[section]} />
}
