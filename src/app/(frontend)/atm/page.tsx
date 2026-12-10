import type { Metadata, Viewport } from 'next'
import AtmKiosk from '@/components/atm/AtmKiosk'

export const metadata: Metadata = { title: 'Manshya ATM', description: 'Manshya ATM customer screen.', robots: { index: false, follow: false } }
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0B1F3A' }
export default function Page() { return <AtmKiosk /> }
