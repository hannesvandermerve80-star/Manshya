import type { Metadata } from 'next'
import App from '@/components/manshya/App'

// The link carries a one-time token: never indexed, and never sent on to other sites.
export const metadata: Metadata = { title: 'Set your password · Manshya Bank', robots: { index: false, follow: false }, referrer: 'no-referrer' }
export default function Page() { return <App key="claim" initialPage="Claim" /> }
