import type { Metadata, Viewport } from 'next'
import MobileApp from '@/components/manshya/MobileApp'

export const metadata: Metadata = {
  title: 'Your Manshya account',
  description: 'Your Manshya accounts, payments, savings and loans.',
  robots: { index: false, follow: false },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Manshya', statusBarStyle: 'black-translucent' },
}
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#3821a8' }, { media: '(prefers-color-scheme: dark)', color: '#0d1122' }], width: 'device-width', initialScale: 1, viewportFit: 'cover' }
export default function Page() { return <MobileApp /> }
