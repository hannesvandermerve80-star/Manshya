import type { Payload } from 'payload'
import { trialBalance } from './gl'
import { ledgerCurrencies, type LedgerCurrency } from './currency'
import { cashFlow, exposure, liquidity } from './treasury'

export const TREASURY_REPORT_ROLES = ['super-admin', 'treasury', 'finance', 'audit', 'compliance'] as const
/** Minimum liquidity ratio (liquid assets ÷ deposits and payables, %), per currency: TREASURY_MIN_LIQUIDITY_PCT_ZMW etc. */
export const minimumLiquidityPct = (c: LedgerCurrency) => { const n = Number(process.env[`TREASURY_MIN_LIQUIDITY_PCT_${c}`] ?? process.env.TREASURY_MIN_LIQUIDITY_PCT); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 20 }

/** Everything the treasury page needs: balances per currency, latest approved rates, rate history, cash flow, pending transfers. */
export async function loadTreasury(payload: Payload, start: Date, end: Date) {
  const balances = {} as Record<LedgerCurrency, Record<string, number>>
  for (const c of ledgerCurrencies) balances[c] = Object.fromEntries((await trialBalance(payload, undefined, c)).rows.map(r => [r.code, r.balance]))
  const rates = (await payload.find({ collection: 'fx-rates', depth: 0, limit: 500, pagination: false, overrideAccess: true, sort: '-decidedAt', where: { status: { equals: 'approved' } }, select: { from: true, to: true, rate: true, source: true, decidedAt: true, reference: true } })).docs as { from: string; to: string; rate: string; source?: string; decidedAt?: string; reference?: string }[]
  const latestFromZmw: Partial<Record<LedgerCurrency, string>> = {}
  for (const r of rates) if (r.from === 'ZMW' && !latestFromZmw[r.to as LedgerCurrency]) latestFromZmw[r.to as LedgerCurrency] = r.rate
  // A currency quoted only the other way (e.g. 1 ZAR = x ZMW): use the inverse of its latest approved rate.
  for (const r of rates) if (r.to === 'ZMW' && r.from !== 'ZMW' && !latestFromZmw[r.from as LedgerCurrency] && Number(r.rate) > 0) latestFromZmw[r.from as LedgerCurrency] = (1 / Number(r.rate)).toFixed(8)
  const journals = (await payload.find({ collection: 'journal-entries', depth: 0, limit: 100_001, pagination: false, overrideAccess: true, select: { currency: true, createdAt: true, lines: true }, where: { and: [{ createdAt: { greater_than_equal: start.toISOString() } }, { createdAt: { less_than: end.toISOString() } }] } })).docs as { currency?: string; createdAt: string; lines: { code: string; debit?: number; credit?: number }[] }[]
  const pending = (await payload.find({ collection: 'treasury-transfers', depth: 0, limit: 200, pagination: false, overrideAccess: true, sort: '-createdAt', where: { status: { equals: 'pending' } } })).docs
  const recent = (await payload.find({ collection: 'treasury-transfers', depth: 0, limit: 50, pagination: false, overrideAccess: true, sort: '-createdAt', where: { status: { not_equals: 'pending' } } })).docs
  return {
    liquidity: (['ZMW', 'ZAR'] as const).map(c => liquidity(c, balances[c], minimumLiquidityPct(c))),
    exposure: exposure(Object.fromEntries(ledgerCurrencies.map(c => [c, balances[c]['1970'] ?? 0])), latestFromZmw),
    vaultCash: ledgerCurrencies.map(c => ({ currency: c, vault: balances[c]['1010'] ?? 0, atms: balances[c]['1020'] ?? 0 })).filter(v => v.vault || v.atms),
    rates: rates.slice(0, 60), latestFromZmw,
    flow: cashFlow(journals.slice(0, 100_000)), flowTruncated: journals.length > 100_000,
    pending, recent,
  }
}
