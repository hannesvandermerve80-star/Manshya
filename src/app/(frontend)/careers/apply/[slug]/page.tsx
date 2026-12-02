import type { Metadata } from 'next'
import App from '@/components/manshya/App'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Apply · Manshya Bank Careers', robots: { index: false } }
export default async function Page({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; return <App key={`apply-${slug}`} initialPage="Careers" careers={{ view: 'apply', slug }} /> }
