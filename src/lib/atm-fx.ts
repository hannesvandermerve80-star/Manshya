import { APIError, type Payload, type PayloadRequest } from 'payload'
import { JURISDICTION_INFO, type Currency, type Jurisdiction, type LedgerCurrency, ledgerCurrencies } from './currency'
import { atmFeeOf, cashQuote, rateMaxAgeHours, type CashQuote } from './fx-rates'

/**
 * Cash in a chosen currency at an ATM: which banknote currencies a country may pay out, the ATM fee, and the full
 * quote the customer sees before approving. Read-only: nothing here moves money.
 *
 * Rules:
 *  - A country's own currency is always allowed. Any other needs an approved "switch on" in cash currency permissions
 *    (exchange-control approval recorded), and the newest approved decision wins.
 *  - Converting needs an approved customer rate from the account currency to the banknote currency, no older than
 *    FX_RATE_MAX_AGE_HOURS. Without one the currency is not offered: never an expired or unapproved rate.
 *  - The ATM fee is the newest approved fee for the country, banknote currency and account currency (none: no fee).
 */
type Req = Partial<PayloadRequest> | undefined
const r = (req: Req) => req as PayloadRequest

export async function cashCurrencyAllowed(payload: Payload, req: Req, country: Jurisdiction, currency: LedgerCurrency): Promise<boolean> {
  if (currency === JURISDICTION_INFO[country].homeCurrency) return true
  const latest = (await payload.find({ collection: 'cash-currency-permissions', req: r(req), depth: 0, limit: 1, overrideAccess: true, sort: '-decidedAt', where: { and: [{ country: { equals: country } }, { currency: { equals: currency } }, { status: { equals: 'approved' } }] } })).docs[0]
  return latest?.action === 'enable'
}

export async function allowedCashCurrencies(payload: Payload, req: Req, country: Jurisdiction): Promise<LedgerCurrency[]> {
  const out: LedgerCurrency[] = []
  for (const c of ledgerCurrencies) if (await cashCurrencyAllowed(payload, req, country, c)) out.push(c)
  return out
}

export async function atmFeeFor(payload: Payload, req: Req, key: { country: Jurisdiction; cashCurrency: LedgerCurrency; accountCurrency: Currency }) {
  const fee = (await payload.find({ collection: 'atm-fees', req: r(req), depth: 0, limit: 1, overrideAccess: true, sort: '-decidedAt', where: { and: [{ country: { equals: key.country } }, { cashCurrency: { equals: key.cashCurrency } }, { accountCurrency: { equals: key.accountCurrency } }, { status: { equals: 'approved' } }] } })).docs[0]
  return fee ? { fixed: fee.fixed ?? 0, bps: fee.bps ?? 0, reference: fee.reference ?? String(fee.id) } : null
}

export async function approvedCashRate(payload: Payload, req: Req, from: Currency, to: LedgerCurrency) {
  const since = new Date(Date.now() - rateMaxAgeHours() * 3_600_000).toISOString()
  return (await payload.find({ collection: 'fx-rates', req: r(req), depth: 0, limit: 1, overrideAccess: true, sort: '-decidedAt', where: { and: [{ from: { equals: from } }, { to: { equals: to } }, { status: { equals: 'approved' } }, { decidedAt: { greater_than_equal: since } }] } })).docs[0] ?? null
}

export type AtmCashQuote = CashQuote & { country: Jurisdiction; rateReference: string | null; feeReference: string | null; converted: boolean }

/**
 * The full quote for `cashAmount` (minor units of `cashCurrency`) from an account in `accountCurrency` at an ATM in
 * `country`. Throws a customer-readable 409 when the currency is not offered there or no approved rate is in force.
 */
export async function quoteAtmCash(payload: Payload, req: Req, input: { country: Jurisdiction; accountCurrency: Currency; cashCurrency: LedgerCurrency; cashAmount: number }): Promise<AtmCashQuote> {
  const { country, accountCurrency, cashCurrency, cashAmount } = input
  if (!(await cashCurrencyAllowed(payload, req, country, cashCurrency))) throw new APIError(`${cashCurrency} cash is not available at ATMs in ${JURISDICTION_INFO[country].country}.`, 409)
  const fee = await atmFeeFor(payload, req, { country, cashCurrency, accountCurrency })
  if (cashCurrency === accountCurrency) {
    const atmFee = atmFeeOf(fee, cashAmount)
    return { from: accountCurrency, to: cashCurrency, rate: '1', inverseRate: '1', cashAmount, cost: cashAmount, fxFee: 0, atmFee, debitAmount: cashAmount + atmFee, country, rateReference: null, feeReference: fee?.reference ?? null, converted: false }
  }
  const rate = await approvedCashRate(payload, req, accountCurrency, cashCurrency)
  if (!rate) throw new APIError(`${cashCurrency} cash is not available right now. Choose another currency or try again later.`, 409)
  const terms = { from: accountCurrency, to: cashCurrency, rate: rate.rate, feeBps: rate.feeBps ?? 0, feeMinimum: rate.feeMinimum ?? 0 }
  // The ATM fee is a percentage of the cost of the notes in the account currency (before fees).
  const base = cashQuote(terms, cashAmount, 0)
  const q = cashQuote(terms, cashAmount, atmFeeOf(fee, base.cost))
  return { ...q, country, rateReference: rate.reference ?? String(rate.id), feeReference: fee?.reference ?? null, converted: true }
}
