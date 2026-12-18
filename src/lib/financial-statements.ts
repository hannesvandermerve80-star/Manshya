/**
 * Financial statements from the general ledger, one currency at a time (rand and kwacha are never added together):
 * - Income statement for a period: income and expense movements of journals dated from `from` (inclusive) to `to` (exclusive).
 * - Balance sheet at `to`: every journal before `to`. Earnings not yet closed to equity (all income less all expenses
 *   to that date) are shown as current earnings, so assets = liabilities + equity + current earnings holds whenever
 *   every journal balances.
 * Amounts are integers in the currency's minor unit. The arithmetic is pure so it can be tested on its own.
 */
import type { Payload } from 'payload'
import { CHART, CODES_BY_CURRENCY, type GlCode, type GlType } from './gl'
import type { Currency } from './currency'

export type Line = { code: string; debit: number; credit: number; at: string }
export type StatementRow = { code: GlCode; name: string; amount: number }
export type Statements = {
  currency: Currency; from: string; to: string
  income: StatementRow[]; expenses: StatementRow[]; totalIncome: number; totalExpenses: number; netIncome: number
  assets: StatementRow[]; liabilities: StatementRow[]; equity: StatementRow[]
  totalAssets: number; totalLiabilities: number; totalEquity: number; currentEarnings: number
  balanced: boolean
}

const natural = (type: GlType, debit: number, credit: number) => (type === 'asset' || type === 'expense' ? debit - credit : credit - debit)

export function buildStatements(currency: Currency, lines: Line[], from: string, to: string): Statements {
  const period = new Map<string, number>(), cumulative = new Map<string, number>()
  for (const l of lines) {
    if (!(l.code in CHART) || l.at >= to) continue
    const t = CHART[l.code as GlCode].type
    const v = natural(t, l.debit, l.credit)
    cumulative.set(l.code, (cumulative.get(l.code) ?? 0) + v)
    if (l.at >= from) period.set(l.code, (period.get(l.code) ?? 0) + v)
  }
  const codes = (Object.keys(CHART) as GlCode[]).filter(c => CODES_BY_CURRENCY[currency].has(c))
  const rows = (type: GlType, source: Map<string, number>) => codes.filter(c => CHART[c].type === type && (source.get(c) ?? 0) !== 0).map(c => ({ code: c, name: CHART[c].name, amount: source.get(c) ?? 0 }))
  const sum = (r: StatementRow[]) => r.reduce((n, x) => n + x.amount, 0)
  const income = rows('income', period), expenses = rows('expense', period)
  const assets = rows('asset', cumulative), liabilities = rows('liability', cumulative), equity = rows('equity', cumulative)
  const currentEarnings = sum(rows('income', cumulative)) - sum(rows('expense', cumulative))
  const totalAssets = sum(assets), totalLiabilities = sum(liabilities), totalEquity = sum(equity)
  return {
    currency, from, to, income, expenses, totalIncome: sum(income), totalExpenses: sum(expenses), netIncome: sum(income) - sum(expenses),
    assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity, currentEarnings,
    balanced: totalAssets === totalLiabilities + totalEquity + currentEarnings,
  }
}

/** Load every journal line in one currency dated before `to`, and build the statements. */
export async function financialStatements(payload: Payload, currency: Currency, from: string, to: string): Promise<Statements> {
  const lines: Line[] = []
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'journal-entries', depth: 0, limit: 500, page, sort: 'id', overrideAccess: true, select: { lines: true, createdAt: true }, where: { and: [{ currency: { equals: currency } }, { createdAt: { less_than: to } }] } })
    for (const j of res.docs) for (const l of j.lines ?? []) lines.push({ code: l.code, debit: l.debit ?? 0, credit: l.credit ?? 0, at: j.createdAt })
    if (!res.hasNextPage) break
  }
  return buildStatements(currency, lines, from, to)
}

/** A day in Africa/Lusaka and Africa/Johannesburg (both UTC+2) as the UTC instant it starts. */
export const dayStart = (day: string) => new Date(`${day}T00:00:00+02:00`).toISOString()
