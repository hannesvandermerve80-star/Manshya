import type { ReactNode } from 'react'

export type Screen =
  | 'home'
  | 'transact'
  | 'accounts'
  | 'cards'
  | 'save'
  | 'loans'
  | 'insurance'
  | 'payments'
  | 'rewards'
  | 'business'
  | 'more'
  | 'profile'

export type IconName =
  | Screen
  | 'bell'
  | 'search'
  | 'sun'
  | 'moon'
  | 'menu'
  | 'arrow'
  | 'eye'
  | 'eyeOff'
  | 'copy'
  | 'send'
  | 'receive'
  | 'phone'
  | 'data'
  | 'scan'
  | 'cash'
  | 'receipt'
  | 'statement'
  | 'lock'
  | 'globe'
  | 'support'
  | 'security'
  | 'chart'
  | 'plus'
  | 'calendar'
  | 'check'
  | 'close'
  | 'filter'
  | 'download'
  | 'users'
  | 'building'
  | 'car'
  | 'education'
  | 'wallet'
  | 'settings'

const paths: Record<IconName, ReactNode> = {
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v11h14V10M9 21v-7h6v7" />
    </>
  ),
  transact: (
    <>
      <path d="M7 7h14l-3-3M17 17H3l3 3" />
      <path d="M21 7l-4 4M3 17l4-4" />
    </>
  ),
  accounts: (
    <>
      <rect x="3" y="5" width="18" height="15" rx="3" />
      <path d="M3 10h18M7 15h4" />
    </>
  ),
  cards: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 10h18M7 15h3" />
    </>
  ),
  save: (
    <>
      <path d="M5 9a7 7 0 1 1-1 8" />
      <path d="M5 4v5h5M12 8v8M9 11h5.5a1.5 1.5 0 0 1 0 3H9" />
    </>
  ),
  loans: (
    <>
      <path d="M3 10h18M5 10V7l7-4 7 4v3M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18" />
    </>
  ),
  insurance: (
    <>
      <path d="M12 3 4 6v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6Z" />
      <path d="m9 12 2 2 4-5" />
    </>
  ),
  payments: (
    <>
      <path d="M4 7h16M6 4v6M18 4v6" />
      <rect x="3" y="7" width="18" height="14" rx="2" />
      <path d="M7 13h4M7 17h8" />
    </>
  ),
  rewards: (
    <>
      <path d="m12 3 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.3-4.5 2.3.9-5-3.6-3.5 5-.7Z" />
      <path d="M8 18v3l4-2 4 2v-3" />
    </>
  ),
  business: (
    <>
      <rect x="4" y="8" width="16" height="12" rx="2" />
      <path d="M9 8V5h6v3M4 13h16M10 13v2h4v-2" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="5" r="1.5" />
      <circle cx="12" cy="5" r="1.5" />
      <circle cx="19" cy="5" r="1.5" />
      <circle cx="5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="19" cy="12" r="1.5" />
      <circle cx="5" cy="19" r="1.5" />
      <circle cx="12" cy="19" r="1.5" />
      <circle cx="19" cy="19" r="1.5" />
    </>
  ),
  profile: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 15.2A8 8 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  arrow: (
    <>
      <path d="M5 12h14" />
      <path d="m14 7 5 5-5 5" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  eyeOff: (
    <>
      <path d="m3 3 18 18" />
      <path d="M10.6 6.2A10.4 10.4 0 0 1 12 6c6.5 0 10 6 10 6a18 18 0 0 1-2.2 3M6.7 6.7C3.7 8.5 2 12 2 12s3.5 6 10 6a10 10 0 0 0 4.2-.9" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="11" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2" />
    </>
  ),
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </>
  ),
  receive: (
    <>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5M4 20h16" />
    </>
  ),
  phone: (
    <>
      <path d="M7 3h10v18H7Z" />
      <path d="M10 17h4" />
    </>
  ),
  data: (
    <>
      <path d="M5 12.6a10 10 0 0 1 14 0M8 16a6 6 0 0 1 8 0M11 19.4a2 2 0 0 1 2 0" />
      <path d="M3 9a14 14 0 0 1 18 0" />
    </>
  ),
  scan: (
    <>
      <path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" />
      <rect x="8" y="8" width="8" height="8" rx="1" />
    </>
  ),
  cash: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <circle cx="12" cy="12.5" r="3" />
      <path d="M7 9H5v2M17 16h2v-2" />
    </>
  ),
  receipt: (
    <>
      <path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2Z" />
      <path d="M8 8h8M8 12h6" />
    </>
  ),
  statement: (
    <>
      <path d="M6 2h9l4 4v16H6Z" />
      <path d="M14 2v5h5M9 12h6M9 16h6" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" />
    </>
  ),
  support: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M4.5 8.5h3v7h-3M16.5 8.5h3v7h-3M19.5 15.5A4.5 4.5 0 0 1 15 20h-2" />
    </>
  ),
  security: (
    <>
      <path d="M12 3 4 6v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6Z" />
      <path d="M9 12h6M12 9v6" />
    </>
  ),
  chart: (
    <>
      <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  filter: <path d="M4 5h16l-6 7v6l-4 2v-8Z" />,
  download: (
    <>
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5M4 20h16" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.9" />
    </>
  ),
  building: (
    <>
      <path d="M4 21V5l8-3 8 3v16M9 21v-4h6v4M8 7h2M14 7h2M8 11h2M14 11h2" />
    </>
  ),
  car: (
    <>
      <path d="m5 11 2-5h10l2 5" />
      <rect x="3" y="10" width="18" height="8" rx="2" />
      <path d="M6 18v2M18 18v2M7 14h.01M17 14h.01" />
    </>
  ),
  education: (
    <>
      <path d="m2 9 10-5 10 5-10 5Z" />
      <path d="M6 11v5c3 3 9 3 12 0v-5M22 9v6" />
    </>
  ),
  wallet: (
    <>
      <path d="M3 6h16a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2Z" />
      <path d="M3 9V6a2 2 0 0 1 2-2h12M16 13h5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19 15.5l2 1-2 3-2-1a8 8 0 0 1-3 1.5v2h-4v-2a8 8 0 0 1-3-1.5l-2 1-2-3 2-1a8 8 0 0 1 0-3l-2-1 2-3 2 1A8 8 0 0 1 10 8V6h4v2a8 8 0 0 1 3 1.5l2-1 2 3-2 1a8 8 0 0 1 0 3Z" />
    </>
  ),
}

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}

