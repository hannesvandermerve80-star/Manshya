/**
 * Currencies and jurisdictions. Manshya books South African rand and Zambian kwacha separately: every account has one
 * currency for life, every journal is in one currency, and the two are never added together. Amounts are integers in
 * the currency's minor unit (cents, ngwee).
 */
export const currencies = ['ZMW', 'ZAR'] as const
export type Currency = (typeof currencies)[number]
export const jurisdictions = ['ZM', 'ZA'] as const
export type Jurisdiction = (typeof jurisdictions)[number]

export const CURRENCY_INFO: Record<Currency, { name: string; symbol: string; minorUnits: 2; jurisdiction: Jurisdiction; locale: string }> = {
  ZMW: { name: 'Zambian kwacha', symbol: 'K', minorUnits: 2, jurisdiction: 'ZM', locale: 'en-ZM' },
  ZAR: { name: 'South African rand', symbol: 'R', minorUnits: 2, jurisdiction: 'ZA', locale: 'en-ZA' },
}
export const JURISDICTION_INFO: Record<Jurisdiction, { country: string; homeCurrency: Currency; timeZone: string }> = {
  ZM: { country: 'Zambia', homeCurrency: 'ZMW', timeZone: 'Africa/Lusaka' },
  ZA: { country: 'South Africa', homeCurrency: 'ZAR', timeZone: 'Africa/Johannesburg' },
}

export const isCurrency = (v: unknown): v is Currency => typeof v === 'string' && (currencies as readonly string[]).includes(v)
export const isJurisdiction = (v: unknown): v is Jurisdiction => typeof v === 'string' && (jurisdictions as readonly string[]).includes(v)
/** Records made before currencies existed are kwacha. */
export const currencyOf = (v: unknown): Currency => (isCurrency(v) ? v : 'ZMW')
export const jurisdictionOf = (v: unknown): Jurisdiction => (isJurisdiction(v) ? v : 'ZM')

/**
 * Which currencies a customer of each jurisdiction may open accounts in. Holding a foreign-currency account is subject
 * to each country's exchange control rules: set ACCOUNT_CURRENCIES_ZM / ACCOUNT_CURRENCIES_ZA (comma separated) to what
 * legal counsel and the regulators allow. Default: the home currency only.
 */
export function allowedCurrencies(j: Jurisdiction, env: Record<string, string | undefined> = process.env): Currency[] {
  const raw = env[`ACCOUNT_CURRENCIES_${j}`]
  const list = (raw ?? JURISDICTION_INFO[j].homeCurrency).split(',').map(s => s.trim().toUpperCase()).filter(isCurrency)
  return list.length ? [...new Set(list)] : [JURISDICTION_INFO[j].homeCurrency]
}

/**
 * Services that move physical cash or depend on Zambian partners (kwacha notes in ATMs and tellers, cash codes, mobile
 * money, Zambian billers, loans and cards in this release) are kwacha only. Rand accounts take deposits by bank
 * transfer, send and receive transfers (also across currencies), pay out to a bank account and earn interest.
 */
export const kwachaOnlyServices = ['cash', 'atm', 'cash-code', 'mobile-money', 'bill-payment', 'loan', 'card', 'teller'] as const
export type CurrencyService = (typeof kwachaOnlyServices)[number]
export function serviceCurrencyProblem(service: CurrencyService, currency: unknown): string | null {
  return currencyOf(currency) === 'ZMW' ? null : 'This service is available for kwacha accounts only.'
}

/** Format an amount in minor units: "K 1,250.50", "R 1,250.50". */
export const formatAmount = (minor: number, currency: unknown = 'ZMW') => {
  const c = currencyOf(currency)
  return `${CURRENCY_INFO[c].symbol} ${(minor / 100).toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** A money setting from the environment, in major units, per currency: NAME_ZMW or NAME_ZAR, else the default given for that currency. */
export function moneySetting(name: string, currency: Currency, defaults: Record<Currency, number>, env: Record<string, string | undefined> = process.env) {
  const n = Number(env[`${name}_${currency}`])
  return Math.round((Number.isFinite(n) && n > 0 ? n : defaults[currency]) * 100)
}
