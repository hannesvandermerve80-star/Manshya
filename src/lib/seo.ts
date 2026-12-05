/** Page titles and descriptions for search results and link previews. Wording follows the site's rules: no licence claim, no unverifiable claims. */
export const SITE_NAME = 'Manshya Bank'
export const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || process.env.FIGMA_PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '')

export type PageMeta = { title: string; description: string; index?: boolean }
export const PAGE_META: Record<string, PageMeta> = {
  personal: { title: 'Personal banking', description: 'Open a Manshya account online with your ID and a selfie. Everyday banking, savings, cards and payments in one dashboard. Banking licence registration is in progress.' },
  business: { title: 'Business banking', description: 'Accounts, payments and tools for Zambian businesses, opened online. Banking licence registration is in progress.' },
  corporate: { title: 'Corporate banking', description: 'Treasury, payments and financing for larger organisations in Zambia. Banking licence registration is in progress.' },
  borrow: { title: 'Borrow', description: 'How borrowing with Manshya will work: clear terms, fees shown before you confirm, and credit subject to approval.' },
  wealth: { title: 'Wealth and savings', description: 'Savings and investment services planned for Manshya customers. Investments carry risk.' },
  insure: { title: 'Insurance', description: 'Insurance cover planned for Manshya customers, arranged through licensed partners.' },
  technology: { title: 'Technology', description: 'How Manshya is built: a digital-first bank on secure, modern technology.' },
  security: { title: 'Security', description: 'How Manshya protects your account, your money and your personal data.' },
  help: { title: 'Help and support', description: 'Answers to common questions about opening an account, fees, security and getting help from a person.' },
  about: { title: 'About Manshya Bank', description: 'Manshya Bank is a digital bank being built for Zambia by VINK Group Pty Ltd. Banking licence registration is in progress.' },
  fx: { title: 'Treasury and FX', description: 'Kwacha reference rates, a currency converter and FX quote requests from Manshya treasury. Dealing follows our banking licence.' },
  leadership: { title: 'Leadership and governance', description: 'The Board, executive management and governance of Manshya Bank.' },
  contact: { title: 'Contact us', description: 'Call +260 955 548 500 or send us a message. Our address is iMpandala Farmhouse, Shiwa Ng’andu Estate, Muchinga Province, Zambia.' },
  apply: { title: 'Open an account', description: 'Apply for a Manshya account online.', index: false },
  login: { title: 'Log in', description: 'Log in to your Manshya account.', index: false },
  dashboard: { title: 'Your dashboard', description: 'Your Manshya account.', index: false },
  terms: { title: 'Terms and conditions', description: 'The terms that apply to Manshya accounts and services.' },
  privacy: { title: 'Privacy notice', description: 'How Manshya collects, uses and protects your personal data.' },
  cookies: { title: 'Cookie notice', description: 'How Manshya uses cookies and similar technologies.' },
  'responsible-ai': { title: 'Responsible AI', description: 'How Manshya approaches the responsible use of artificial intelligence.' },
  'modern-slavery-statement': { title: 'Modern slavery statement', description: 'Manshya’s commitment to preventing modern slavery and human trafficking.' },
  whistleblowing: { title: 'Whistleblowing', description: 'How to raise a concern about wrongdoing at Manshya, and how we protect people who do.' },
}
export const PUBLIC_PATHS = ['', ...Object.entries(PAGE_META).filter(([, m]) => m.index !== false).map(([k]) => k), 'careers']
