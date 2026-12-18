import App from '@/components/manshya/App'
import { siteUrl } from '@/lib/seo'

export default function HomePage() {
  // Organisation details for search engines. States only what is true: it says nothing about a banking licence.
  const ld = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Manshya Bank', legalName: 'VINK Group Pty Ltd', url: siteUrl(), logo: `${siteUrl()}/icon-512.png`, telephone: '+260955548500',
    address: { '@type': 'PostalAddress', streetAddress: 'iMpandala Farmhouse, Shiwa Ng\u2019andu Estate, Off Great North Road', addressLocality: 'Shiwa Ng\u2019andu District', addressRegion: 'Muchinga Province', addressCountry: 'ZM' }, areaServed: [{ '@type': 'Country', name: 'South Africa' }, { '@type': 'Country', name: 'Zambia' }] }
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
    <App initialPage="Home" />
  </>
}
