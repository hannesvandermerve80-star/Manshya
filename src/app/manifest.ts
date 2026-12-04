import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Manshya Bank',
    short_name: 'Manshya',
    description: 'Your Manshya account on your phone: balance, payments and activity.',
    id: '/app',
    start_url: '/app?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0B1F3A',
    theme_color: '#0B1F3A',
    categories: ['finance'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [{ name: 'Send money', short_name: 'Send', url: '/app?tab=pay' }, { name: 'Activity', short_name: 'Activity', url: '/app?tab=activity' }],
  }
}
