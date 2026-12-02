import type { Metadata } from 'next'
import App from '@/components/manshya/App'
export const metadata: Metadata = { title: 'Track your application · Manshya Bank Careers', robots: { index: false } }
export default function Page() { return <App key="track" initialPage="Careers" careers={{ view: 'track' }} /> }
