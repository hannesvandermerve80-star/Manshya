import type { Metadata } from 'next'
import App from '@/components/manshya/App'
export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Job description · Manshya Bank Careers' }
export default async function Page({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; return <App key={`job-${slug}`} initialPage="Careers" careers={{ view: 'job', slug }} /> }
