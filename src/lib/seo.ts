/** Page titles and descriptions for search results and link previews. Wording follows the site's rules: no unverifiable claims. */
export const SITE_NAME = 'Manshya Bank'
export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || process.env.FIGMA_PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '')

export type PageMeta = { title: string; description: string; index?: boolean }
export const PAGE_META: Record<string, PageMeta> = {
  personal: { title: 'Personal banking', description: 'Open a Manshya account online with your ID and a selfie. Everyday banking, savings, cards and payments in one dashboard, for customers in South Africa and Zambia.' },
  business: { title: 'Business banking', description: 'Business accounts, transfers, bill payments, FX quotes and loan applications for businesses in South Africa and Zambia.' },
  corporate: { title: 'Corporate banking', description: 'Treasury, payments and financing for larger organisations in South Africa and Zambia.' },
  borrow: { title: 'Borrow', description: 'Apply for a Manshya loan online. Every application is reviewed by our team and the full cost is shown in writing before you accept. Credit is subject to approval.' },
  wealth: { title: 'Savings', description: 'Named savings accounts with goals and fixed-deposit locks at Manshya. Manshya does not offer investment products today.' },
  insure: { title: 'Insurance', description: 'Ask Manshya for a quote on life, health, home, vehicle, travel or business insurance. Cover is provided by the insurer; Manshya acts as an intermediary.' },
  technology: { title: 'Technology', description: 'The technology behind Manshya: app lock and passkeys, alerts, the installable app and safety checks, described plainly.' },
  security: { title: 'Security', description: 'How Manshya protects your account, your money and your personal data.' },
  help: { title: 'Help and support', description: 'Answers to common questions about opening an account, fees, security and getting help from a person.' },
  about: { title: 'About Manshya Bank', description: 'Manshya Bank is a digital bank for South Africa and Zambia, run by VINK Group Pty Ltd. Licensed by the Bank of Zambia in Zambia; South African banking services are subject to regulatory approval.' },
  fx: { title: 'Treasury and FX', description: 'Rand and kwacha reference rates, a currency converter and FX quote requests from Manshya treasury. Our treasury team confirms every deal directly.' },
  leadership: { title: 'Leadership and governance', description: 'The Board, executive management and governance of Manshya Bank.' },
  contact: { title: 'Contact us', description: 'Call us or send us a message. Contact details for South Africa and Zambia, and our address at Shiwa Ng’andu Estate, Muchinga Province, Zambia.' },
  apply: { title: 'Open an account', description: 'Apply for a Manshya account online.', index: false },
  login: { title: 'Log in', description: 'Log in to your Manshya account.', index: false },
  dashboard: { title: 'Your dashboard', description: 'Your Manshya account.', index: false },
  terms: { title: 'Terms and conditions', description: 'The terms that apply to Manshya accounts and services.' },
  privacy: { title: 'Privacy notice', description: 'How Manshya collects, uses and protects your personal data.' },
  cookies: { title: 'Cookie notice', description: 'How Manshya uses cookies and similar technologies.' },
  'responsible-ai': { title: 'Responsible AI', description: 'How Manshya approaches the responsible use of artificial intelligence.' },
  'modern-slavery-statement': { title: 'Modern slavery statement', description: 'Manshya’s commitment to preventing modern slavery and human trafficking.' },
  status: { title: 'Service status', description: 'Live checks of the Manshya website, accounts, money services and exchange rates.' },
  'accessibility-statement': { title: 'Accessibility statement', description: 'What Manshya does for accessibility, what we have not done yet, and how to tell us about a problem.' },
  'fees-and-rates': { title: 'Fees and rates', description: 'What Manshya charges, what it does not charge automatically, and where you see the exact amount before you agree.' },
  whistleblowing: { title: 'Whistleblowing', description: 'How to raise a concern about wrongdoing at Manshya, and how we protect people who do.' },
}
export const PUBLIC_PATHS = ['', ...Object.entries(PAGE_META).filter(([, m]) => m.index !== false).map(([k]) => k), 'careers']
