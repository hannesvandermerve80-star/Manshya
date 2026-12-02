import type { Metadata } from 'next'
import App from '@/components/manshya/App'
export const metadata: Metadata = { title: 'Careers at Manshya Bank', description: 'Build your future and shape the future of banking. Browse vacancies at Manshya Bank.' }
export default function Page() { return <App key="careers" initialPage="Careers" careers={{ view: 'home' }} /> }
