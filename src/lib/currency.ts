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

/**
 * Ledger currencies: account currencies (above) plus cash-only currencies that ATMs can hold and pay out (foreign
 * banknotes). No customer account is held in a cash-only currency; the bank books them only for physical cash and its
 * foreign-exchange position. Adding a currency: one entry here (ISO code, name, symbol, banknotes) and in CASH_ONLY.
 * Paying out a currency other than the country's own needs exchange-control approval: see src/lib/atm-fx.ts.
 */
export const CASH_ONLY = ['USD', 'EUR', 'GBP', 'CHF'] as const
export type CashOnlyCurrency = (typeof CASH_ONLY)[number]
export type LedgerCurrency = Currency | CashOnlyCurrency
export const ledgerCurrencies: readonly LedgerCurrency[] = [...currencies, ...CASH_ONLY]
export const isLedgerCurrency = (v: unknown): v is LedgerCurrency => typeof v === 'string' && (ledgerCurrencies as readonly string[]).includes(v)
export const isCashOnly = (v: unknown): v is CashOnlyCurrency => typeof v === 'string' && (CASH_ONLY as readonly string[]).includes(v)

/**
 * Banknotes each currency's ATMs can dispense, largest first, in major units. Coins are not dispensed. Notes that are
 * legal tender but not normally put in dispensers (EUR 500, CHF 1000, USD 1 and 2) are left out.
 */
export const LEDGER_CURRENCY_INFO: Record<LedgerCurrency, { name: string; symbol: string; minorUnits: 2; notes: readonly number[] }> = {
  ZMW: { name: 'Zambian kwacha', symbol: 'K', minorUnits: 2, notes: [200, 100, 50, 20, 10] },
  ZAR: { name: 'South African rand', symbol: 'R', minorUnits: 2, notes: [200, 100, 50, 20, 10] },
  USD: { name: 'US dollar', symbol: 'US$', minorUnits: 2, notes: [100, 50, 20, 10, 5] },
  EUR: { name: 'Euro', symbol: '€', minorUnits: 2, notes: [200, 100, 50, 20, 10, 5] },
  GBP: { name: 'British pound', symbol: '£', minorUnits: 2, notes: [50, 20, 10, 5] },
  CHF: { name: 'Swiss franc', symbol: 'CHF', minorUnits: 2, notes: [200, 100, 50, 20, 10] },
}

/** Format an amount in minor units of any ledger currency: "US$ 100.00", "€ 50.00". */
export const formatLedgerAmount = (minor: number, currency: LedgerCurrency) =>
  `${LEDGER_CURRENCY_INFO[currency].symbol} ${(minor / 100).toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
