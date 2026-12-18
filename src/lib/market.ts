/**
 * The two countries Manshya serves, for public pages and customer screens. Client-safe: no secrets.
 *
 * South African contact details come from NEXT_PUBLIC_ZA_PHONE and NEXT_PUBLIC_ZA_ADDRESS (public by design). Until they
 * are set, South African visitors see the Zambian contact details. The South African regulatory statement is neutral on
 * purpose: no South African banking licence has been granted, so the site must not claim one. Change it only when the
 * regulator's decision allows, through NEXT_PUBLIC_ZA_REGULATORY_STATEMENT.
 */
export type Market = 'ZA' | 'ZM'
export const MARKETS: Market[] = ['ZA', 'ZM']
export const MARKET_STORAGE_KEY = 'manshya-market'

const ZM_PHONE = '+260 955 548 500'
const ZM_ADDRESS = 'iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia'
// Referenced statically so Next.js inlines them into the browser bundle.
const ZA_PHONE = (process.env.NEXT_PUBLIC_ZA_PHONE ?? '').trim()
const ZA_ADDRESS = (process.env.NEXT_PUBLIC_ZA_ADDRESS ?? '').trim()
const ZA_STATEMENT = (process.env.NEXT_PUBLIC_ZA_REGULATORY_STATEMENT ?? '').trim()

export type MarketInfo = {
  code: Market
  name: string
  adjective: string
  currency: 'ZAR' | 'ZMW'
  symbol: string
  currencyName: string
  regulator: string            // one sentence, ends with a full stop
  phone: string
  tel: string                  // for tel: links
  address: string
  locale: string
  timeZone: string
  provinces: string[]
  loanRange: string | null     // null: loans not offered in this country yet
  notYet: string[]             // services not offered in this country yet
}

const telOf = (phone: string) => `+${phone.replace(/[^0-9]/g, '')}`

export const MARKET_INFO: Record<Market, MarketInfo> = {
  ZM: {
    code: 'ZM', name: 'Zambia', adjective: 'Zambian', currency: 'ZMW', symbol: 'K', currencyName: 'kwacha',
    regulator: 'Licensed by the Bank of Zambia.',
    phone: ZM_PHONE, tel: telOf(ZM_PHONE), address: ZM_ADDRESS, locale: 'en-ZM', timeZone: 'Africa/Lusaka',
    provinces: ['Central', 'Copperbelt', 'Eastern', 'Luapula', 'Lusaka', 'Muchinga', 'Northern', 'North-Western', 'Southern', 'Western'],
    loanRange: 'K500 to K500,000 over 3 to 60 months',
    notYet: [],
  },
  ZA: {
    code: 'ZA', name: 'South Africa', adjective: 'South African', currency: 'ZAR', symbol: 'R', currencyName: 'rand',
    regulator: ZA_STATEMENT || 'South African banking services are subject to regulatory approval.',
    phone: ZA_PHONE || ZM_PHONE, tel: telOf(ZA_PHONE || ZM_PHONE), address: ZA_ADDRESS || ZM_ADDRESS, locale: 'en-ZA', timeZone: 'Africa/Johannesburg',
    provinces: ['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'North West', 'Northern Cape', 'Western Cape'],
    loanRange: null,
    // Kwacha-only today (see docs/multi-currency.md): these open for rand accounts later.
    notYet: ['loans', 'debit cards', 'bill payments', 'Cash Send', 'ATM cash', 'mobile money payouts'],
  },
}

/** Both countries in one line, for places that are not country-specific (footers, legal pages). */
export const BOTH_REGULATORS = `In Zambia, Manshya is licensed by the Bank of Zambia. ${ZA_STATEMENT ? `In South Africa: ${ZA_STATEMENT}` : 'In South Africa, banking services are subject to regulatory approval.'}`

export const isMarket = (v: unknown): v is Market => v === 'ZA' || v === 'ZM'

/** A first guess from the visitor's time zone; Zambia when it says nothing either way. */
export function guessMarket(timeZone: string | undefined): Market {
  return timeZone && ['Africa/Johannesburg', 'Africa/Maseru', 'Africa/Mbabane'].includes(timeZone) ? 'ZA' : 'ZM'
}

/** "Not offered in South Africa yet: loans, debit cards …", or null when everything is offered. */
export function notYetText(m: MarketInfo): string | null {
  if (!m.notYet.length) return null
  const list = m.notYet.length > 1 ? `${m.notYet.slice(0, -1).join(', ')} and ${m.notYet[m.notYet.length - 1]}` : m.notYet[0]
  return `In ${m.name}, ${list} are not available yet. Rand accounts, savings, transfers between Manshya accounts and currency exchange are.`
}

/** Phone numbers for a page that is not country-specific: one number while both countries share it. */
export function phonesText(): string {
  return MARKET_INFO.ZA.phone === MARKET_INFO.ZM.phone ? MARKET_INFO.ZM.phone : `${MARKET_INFO.ZA.phone} (South Africa) or ${MARKET_INFO.ZM.phone} (Zambia)`
}

/** The country of an account, from its currency (an account's currency never changes). */
export const marketForCurrency = (currency: string | null | undefined): MarketInfo => MARKET_INFO[currency === 'ZAR' ? 'ZA' : 'ZM']
