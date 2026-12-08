import type { Payload } from 'payload'
import { postInterest } from './ledger'

const HOUR = 3_600_000
const LUSAKA = 2 * HOUR // Zambia is UTC+2 all year

/** Annual savings rate in percent, set by Manshya through SAVINGS_INTEREST_RATE_PCT. Zero or unset means no interest is paid. */
export const savingsRatePct = () => { const r = Number(process.env.SAVINGS_INTEREST_RATE_PCT || 0); return Number.isFinite(r) && r > 0 && r <= 30 ? r : 0 }

/** Interest in ngwee for one month: the closing balance of each day, added up, times the daily rate. Rounded down. */
export function monthlyInterest(opening: number, rows: { at: number; balanceAfter: number }[], monthStart: number, days: number, ratePct: number) {
  let balance = opening, sum = 0, i = 0
  const sorted = [...rows].sort((a, b) => a.at - b.at)
  for (let d = 0; d < days; d++) {
    const dayEnd = monthStart + (d + 1) * 24 * HOUR
    while (i < sorted.length && sorted[i].at < dayEnd) balance = sorted[i++].balanceAfter
    sum += balance
  }
  return Math.floor((sum * ratePct) / 100 / 365)
}

/** Pays last month's interest to every active savings account that has not been paid yet. Safe to run as often as you like. */
export async function runInterest(payload: Payload, now = new Date()) {
  const rate = savingsRatePct()
  if (!rate) return { paid: 0, skipped: 0, note: 'No savings rate is set.' }
  const local = new Date(now.getTime() + LUSAKA)
  const y = local.getUTCFullYear(), m = local.getUTCMonth()
  const startMs = Date.UTC(m === 0 ? y - 1 : y, m === 0 ? 11 : m - 1, 1) - LUSAKA, endMs = Date.UTC(y, m, 1) - LUSAKA
  const days = Math.round((endMs - startMs) / (24 * HOUR))
  const prev = new Date(startMs + LUSAKA), period = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`
  let paid = 0, skipped = 0, page = 1
  for (;;) {
    const accounts = await payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, limit: 100, page, where: { and: [{ type: { equals: 'Savings' } }, { status: { equals: 'active' } }] } })
    for (const account of accounts.docs) {
      try {
        if (account.createdAt && new Date(account.createdAt).getTime() >= endMs) { skipped++; continue }
        const before = await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1, sort: '-createdAt', where: { and: [{ account: { equals: account.id } }, { createdAt: { less_than: new Date(startMs).toISOString() } }] } })
        const inside = await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 1000, pagination: false, sort: 'createdAt', where: { and: [{ account: { equals: account.id } }, { createdAt: { greater_than_equal: new Date(startMs).toISOString() } }, { createdAt: { less_than: new Date(endMs).toISOString() } }] } })
        const amount = monthlyInterest(before.docs[0]?.balanceAfter ?? 0, inside.docs.map(t => ({ at: new Date(t.createdAt).getTime(), balanceAfter: t.balanceAfter })), startMs, days, rate)
        if (amount < 1) { skipped++; continue }
        const row = await postInterest(payload, undefined, { accountId: account.id, accountNumber: account.accountNumber, period, amount, ratePct: rate })
        row ? paid++ : skipped++
      } catch (error) { skipped++; console.error('Interest failed for an account', error instanceof Error ? error.message : error) }
    }
    if (!accounts.hasNextPage) break
    page++
  }
  return { paid, skipped, period }
}
