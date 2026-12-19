/**
 * Operations dashboard figures (Phase 9, part 1): registrations, accounts, deposits and withdrawals, transaction
 * volumes, balances per currency, loans and repayments, suspicious and failed transactions, payment settlements,
 * revenue and expenses. Pure, so every figure can be tested. Money is in minor units of its currency.
 */
import type { Table } from './export-formats'

export type Cur = 'ZMW' | 'ZAR'
type Money = Partial<Record<Cur, number>>
const add = (m: Money, c: Cur, n: number) => { m[c] = (m[c] ?? 0) + n }
const cur = (v: unknown): Cur => (v === 'ZAR' ? 'ZAR' : 'ZMW')
export const lusakaDay = (iso: string) => new Date(Date.parse(iso) + 2 * 3_600_000).toISOString().slice(0, 10)

export type OpsInput = {
  users: { createdAt: string; jurisdiction?: string | null }[]
  accounts: { id: number | string; status?: string | null; currency?: string | null; balance?: number | null; createdAt: string }[]
  transactions: { type: string; direction: string; amount: number; createdAt: string; account: number | string | { id: number | string } }[]
  loans: { status?: string | null; amount: number; outstanding?: number | null; disbursedAt?: string | null; createdAt: string; account?: unknown }[]
  riskFlags: { status?: string | null; score?: number | null; createdAt: string }[]
  failures: { kind: 'card-declined' | 'bill-failed' | 'withdrawal-rejected' | 'atm-declined' | 'gateway-unmatched' | 'gateway-returned'; createdAt: string }[]
  gateway: { status: string; direction?: string | null; amount: number; createdAt: string }[]
  journals: { currency?: string | null; createdAt: string; lines: { code: string; debit?: number | null; credit?: number | null }[] }[]
  /** General ledger balances on their natural side (assets and expenses debit, liabilities and income credit). */
  glBalances: Partial<Record<Cur, Record<string, number>>>
}

const idOf = (v: unknown) => String(v && typeof v === 'object' ? (v as { id: unknown }).id : v)
/** Customer money in (deposits) and out (withdrawals and cash) by transaction type. */
const DEPOSIT_TYPES = new Set(['deposit'])
const WITHDRAWAL_TYPES = new Set(['withdrawal'])

export function operationsSummary(i: OpsInput) {
  const accCur = new Map(i.accounts.map(a => [String(a.id), cur(a.currency)]))
  const registrations = { total: i.users.length, ZM: i.users.filter(u => u.jurisdiction !== 'ZA').length, ZA: i.users.filter(u => u.jurisdiction === 'ZA').length }
  const accounts = { byStatus: {} as Record<string, number>, active: {} as Money, opened: i.accounts.length }
  const balances: Money = {}
  for (const a of i.accounts) {
    const s = a.status ?? 'unknown'; accounts.byStatus[s] = (accounts.byStatus[s] ?? 0) + 1
    if (s === 'active') add(accounts.active, cur(a.currency), 1)
    if (s !== 'closed' && s !== 'declined') add(balances, cur(a.currency), a.balance ?? 0)
  }
  const deposits: Money = {}, withdrawals: Money = {}, depositCount: Money = {}, withdrawalCount: Money = {}
  const volume: Record<string, number> = {}, byType: Record<string, number> = {}
  let repayments: Money = {}
  for (const t of i.transactions) {
    const c = accCur.get(idOf(t.account)) ?? 'ZMW'
    const day = lusakaDay(t.createdAt); volume[day] = (volume[day] ?? 0) + 1
    byType[t.type] = (byType[t.type] ?? 0) + 1
    if (DEPOSIT_TYPES.has(t.type) && t.direction === 'credit') { add(deposits, c, t.amount); add(depositCount, c, 1) }
    if (WITHDRAWAL_TYPES.has(t.type) && t.direction === 'debit') { add(withdrawals, c, t.amount); add(withdrawalCount, c, 1) }
    if (t.type === 'loan-repayment' && t.direction === 'debit') repayments = { ...repayments, [c]: (repayments[c] ?? 0) + t.amount }
  }
  const loans = { applied: 0, byStatus: {} as Record<string, number>, disbursed: 0, disbursedAmount: 0, outstanding: 0 }
  for (const l of i.loans) {
    loans.applied++
    const s = l.status ?? 'submitted'; loans.byStatus[s] = (loans.byStatus[s] ?? 0) + 1
    if (l.disbursedAt) { loans.disbursed++; loans.disbursedAmount += l.amount }
    if (s === 'disbursed') loans.outstanding += l.outstanding ?? 0
  }
  const suspicious = { flagged: i.riskFlags.length, open: i.riskFlags.filter(f => f.status === 'open').length, escalated: i.riskFlags.filter(f => f.status === 'escalated').length, highScore: i.riskFlags.filter(f => (f.score ?? 0) >= 70).length }
  const failed: Record<string, number> = {}
  for (const f of i.failures) failed[f.kind] = (failed[f.kind] ?? 0) + 1
  const settlements = { byStatus: {} as Record<string, { count: number; amount: number }> }
  for (const g of i.gateway) { const s = settlements.byStatus[g.status] ?? { count: 0, amount: 0 }; s.count++; s.amount += g.amount; settlements.byStatus[g.status] = s }
  // Revenue and expenses: movements on income (4xxx) and expense (5xxx) accounts in the period.
  const revenue: Record<Cur, Record<string, number>> = { ZMW: {}, ZAR: {} }, expenses: Record<Cur, Record<string, number>> = { ZMW: {}, ZAR: {} }
  for (const j of i.journals) {
    if (j.currency !== 'ZMW' && j.currency !== 'ZAR') continue
    for (const l of j.lines) {
      const net = (l.credit ?? 0) - (l.debit ?? 0)
      if (l.code.startsWith('4')) revenue[j.currency][l.code] = (revenue[j.currency][l.code] ?? 0) + net
      if (l.code.startsWith('5')) expenses[j.currency][l.code] = (expenses[j.currency][l.code] ?? 0) - net
    }
  }
  const total = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0)
  const pl = (['ZMW', 'ZAR'] as Cur[]).map(c => ({ currency: c, revenue: total(revenue[c]), expenses: total(expenses[c]), net: total(revenue[c]) - total(expenses[c]), revenueBy: revenue[c], expensesBy: expenses[c] }))
  const settlementPositions = (['ZMW', 'ZAR'] as Cur[]).map(c => ({ currency: c, bank: i.glBalances[c]?.['1030'] ?? 0, mobileMoney: i.glBalances[c]?.['1040'] ?? 0, cardScheme: i.glBalances[c]?.['2400'] ?? 0, suspense: i.glBalances[c]?.['1900'] ?? 0 }))
  return { registrations, accounts, balances, deposits, withdrawals, depositCount, withdrawalCount, volume, byType, transactions: i.transactions.length, repayments, loans, suspicious, failed, settlements, pl, settlementPositions }
}
export type OpsSummary = ReturnType<typeof operationsSummary>

export const FAILURE_LABELS: Record<string, string> = { 'card-declined': 'Card payments declined', 'bill-failed': 'Bill payments failed', 'withdrawal-rejected': 'Withdrawal requests rejected', 'atm-declined': 'ATM transactions declined', 'gateway-unmatched': 'Incoming payments with no matching account', 'gateway-returned': 'Payouts returned' }

const major = (n: number | undefined) => (n ?? 0) / 100
/** One table with every figure, for export. */
export function operationsTable(s: OpsSummary, from: string, to: string): Table {
  const rows: (string | number | null)[][] = []
  const r = (section: string, item: string, zmw: number | string | null, zar: number | string | null = null, note = '') => rows.push([section, item, zmw, zar, note])
  r('Customers', 'New registrations', s.registrations.ZM, s.registrations.ZA, 'Zambia / South Africa')
  r('Accounts', 'Active accounts', s.accounts.active.ZMW ?? 0, s.accounts.active.ZAR ?? 0)
  for (const [st, n] of Object.entries(s.accounts.byStatus)) r('Accounts', `All accounts: ${st}`, n, null, 'both currencies')
  r('Balances', 'Customer balances', major(s.balances.ZMW), major(s.balances.ZAR))
  r('Money in and out', 'Deposits', major(s.deposits.ZMW), major(s.deposits.ZAR), `${s.depositCount.ZMW ?? 0} / ${s.depositCount.ZAR ?? 0} transactions`)
  r('Money in and out', 'Withdrawals', major(s.withdrawals.ZMW), major(s.withdrawals.ZAR), `${s.withdrawalCount.ZMW ?? 0} / ${s.withdrawalCount.ZAR ?? 0} transactions`)
  r('Transactions', 'Total transactions', s.transactions, null, 'both currencies')
  for (const [t, n] of Object.entries(s.byType).sort()) r('Transactions', t, n, null)
  r('Loans', 'Applications', s.loans.applied, null)
  r('Loans', 'Paid out (amount)', major(s.loans.disbursedAmount), null, `${s.loans.disbursed} loans`)
  r('Loans', 'Outstanding on loans paid out', major(s.loans.outstanding), null)
  r('Loans', 'Repayments', major(s.repayments.ZMW), major(s.repayments.ZAR))
  r('Suspicious', 'Payments flagged', s.suspicious.flagged, null, `${s.suspicious.open} open, ${s.suspicious.escalated} escalated, ${s.suspicious.highScore} scored 70+`)
  for (const [k, n] of Object.entries(s.failed)) r('Failed', FAILURE_LABELS[k] ?? k, n, null)
  for (const [k, v] of Object.entries(s.settlements.byStatus)) r('Payment gateway', k, v.count, null, `amount ${major(v.amount)}`)
  for (const p of s.settlementPositions) { r('Settlement positions (now)', `Settlement bank (${p.currency})`, p.currency === 'ZMW' ? major(p.bank) : null, p.currency === 'ZAR' ? major(p.bank) : null); r('Settlement positions (now)', `Card scheme payable (${p.currency})`, p.currency === 'ZMW' ? major(p.cardScheme) : null, p.currency === 'ZAR' ? major(p.cardScheme) : null) }
  const zm = s.pl.find(p => p.currency === 'ZMW')!, za = s.pl.find(p => p.currency === 'ZAR')!
  r('Revenue and expenses', 'Revenue', major(zm.revenue), major(za.revenue))
  r('Revenue and expenses', 'Expenses', major(zm.expenses), major(za.expenses))
  r('Revenue and expenses', 'Net', major(zm.net), major(za.net))
  return { title: `Operations ${from} to ${to}`, headers: ['Section', 'Item', 'ZMW (or count)', 'ZAR', 'Note'], rows }
}
