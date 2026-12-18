/**
 * Global ATM network figures (step 4): where the machines are, which banknotes they can pay, activity and revenue over a
 * period, failures and reversals, and how long each machine's cash will last. Pure, so every figure can be tested.
 * Money is in minor units of its currency. Account debits are in the account's currency; cash is in the banknote currency.
 */
import { cassettesOf, cassetteValues } from './atm'
import { connectionOf, type MonTerminal } from './atm-monitoring'
import { formatLedgerAmount, isLedgerCurrency, type LedgerCurrency } from './currency'
import type { Cell, Table } from './export-formats'

export type RepTerminal = MonTerminal & { country?: string | null; location?: { address?: string | null; city?: string | null; latitude?: number | null; longitude?: number | null; siteType?: string | null } | null }
export type RepTx = {
  terminal: number | string | { id: number | string }; reference?: string | null; type: string; status: string; amount?: number | null; createdAt: string
  cashCurrency?: string | null; cashAmount?: number | null; fees?: unknown; quote?: string | null
}
type Money = Partial<Record<LedgerCurrency, number>>
const add = (m: Money, c: LedgerCurrency, n: number) => { m[c] = (m[c] ?? 0) + n }
const idOf = (t: RepTx['terminal']) => String(typeof t === 'object' ? t.id : t)
export const COUNTRY_NAMES: Record<string, string> = { ZM: 'Zambia', ZA: 'South Africa' }
const countryOf = (t: RepTerminal) => (t.country === 'ZA' ? 'ZA' : 'ZM')

/** Fees of a transaction (quote withdrawals) and the account currency they and the debit are in (kwacha before quotes). */
export function feesOf(tx: RepTx): { fxFee: number; atmFee: number; currency: LedgerCurrency } {
  const f = tx.fees && typeof tx.fees === 'object' ? (tx.fees as Record<string, unknown>) : {}
  const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0)
  const c = typeof f.currency === 'string' && isLedgerCurrency(f.currency) ? f.currency : 'ZMW'
  return { fxFee: n(f.fxFee), atmFee: n(f.atmFee), currency: c }
}
/** The banknotes a transaction paid or took: its own record, or kwacha equal to the debit before multi-currency cash. */
export const cashOf = (tx: RepTx): { currency: LedgerCurrency; amount: number } => ({
  currency: tx.cashCurrency && isLedgerCurrency(tx.cashCurrency) ? tx.cashCurrency : 'ZMW',
  amount: Number.isSafeInteger(tx.cashAmount) ? (tx.cashAmount as number) : tx.amount ?? 0,
})
const isPayout = (t: RepTx) => t.type === 'withdrawal' || t.type === 'cash-code'

// ---------------------------------------------------------------------------------------------------------------------
export type CityRow = { country: string; city: string; terminals: number; online: number; inService: number; cash: Money; currencies: Partial<Record<LedgerCurrency, number>> }
/**
 * Machines by country and city: how many, how many connected and in service, cash held per currency, and for each
 * banknote currency how many machines can pay it now (a cassette in service with notes, machine online and in service).
 */
export function geography(terminals: RepTerminal[], now = Date.now()): CityRow[] {
  const rows = new Map<string, CityRow>()
  for (const t of terminals) {
    if (t.status === 'retired') continue
    const country = countryOf(t), city = (t.location?.city ?? '').trim() || 'Unknown'
    const k = `${country}|${city.toLowerCase()}`
    const r = rows.get(k) ?? { country, city, terminals: 0, online: 0, inService: 0, cash: {}, currencies: {} }
    const cassettes = cassettesOf(t), live = connectionOf(t.lastHeartbeatAt, now) === 'online', serving = t.status === 'online'
    r.terminals++; if (live) r.online++; if (serving) r.inService++
    for (const [c, v] of Object.entries(cassetteValues(cassettes))) add(r.cash, c as LedgerCurrency, v ?? 0)
    if (live && serving) for (const c of new Set(cassettes.filter(x => x.status === 'in-service' && x.notes > 0).map(x => x.currency))) r.currencies[c] = (r.currencies[c] ?? 0) + 1
    rows.set(k, r)
  }
  return [...rows.values()].sort((a, b) => a.country.localeCompare(b.country) || b.terminals - a.terminals || a.city.localeCompare(b.city))
}

// ---------------------------------------------------------------------------------------------------------------------
export type Activity = {
  withdrawals: number; withdrawn: Money; cashPaid: Money; deposits: number; deposited: Money
  fxFees: Money; atmFees: Money; converted: number; declined: number; reversed: number; unsettled: number
}
const emptyActivity = (): Activity => ({ withdrawals: 0, withdrawn: {}, cashPaid: {}, deposits: 0, deposited: {}, fxFees: {}, atmFees: {}, converted: 0, declined: 0, reversed: 0, unsettled: 0 })
/**
 * Activity of transactions created in the period. Completed payouts count as withdrawals (debit in the account currency,
 * cash in the banknote currency) and earn their fees; reversed ones returned everything, fees included, so earn none.
 */
export function activity(txs: RepTx[]): Activity {
  const a = emptyActivity()
  for (const t of txs) {
    if (t.status === 'declined') a.declined++
    else if (t.status === 'reversed') a.reversed++
    else if (t.status === 'authorized' || t.status === 'unconfirmed') a.unsettled++
    if (t.status !== 'completed') continue
    if (isPayout(t)) {
      const f = feesOf(t), cash = cashOf(t)
      a.withdrawals++; add(a.withdrawn, f.currency, t.amount ?? 0); add(a.cashPaid, cash.currency, cash.amount)
      if (f.fxFee) add(a.fxFees, f.currency, f.fxFee)
      if (f.atmFee) add(a.atmFees, f.currency, f.atmFee)
      if (cash.currency !== f.currency) a.converted++
    } else if (t.type === 'deposit') { a.deposits++; add(a.deposited, cashOf(t).currency, cashOf(t).amount) }
  }
  return a
}
/** Activity per terminal (id → activity). */
export function activityByTerminal(txs: RepTx[]) {
  const by = new Map<string, RepTx[]>()
  for (const t of txs) by.set(idOf(t.terminal), [...(by.get(idOf(t.terminal)) ?? []), t])
  return new Map([...by].map(([k, v]) => [k, activity(v)]))
}

// ---------------------------------------------------------------------------------------------------------------------
export type ForecastRow = { id: number | string; terminalId: string; name: string; country: string; city: string; currency: LedgerCurrency; cash: number; perDay: number; daysLeft: number | null; emptyBy: string | null; status: 'critical' | 'soon' | 'ok' | 'idle' }
/**
 * How long each machine's cash lasts, per banknote currency it holds: notes in cassettes in service, divided by the
 * average paid out per day over the period (completed payouts). Critical under 2 days, soon under 5; idle when nothing
 * was paid in that currency.
 */
export function forecast(terminals: RepTerminal[], txs: RepTx[], from: Date, to: Date, now = Date.now()): ForecastRow[] {
  const days = Math.max(1, (Math.min(to.getTime(), now) - from.getTime()) / 86_400_000)
  const paid = new Map<string, number>()
  for (const t of txs) if (t.status === 'completed' && isPayout(t)) { const c = cashOf(t); const k = `${idOf(t.terminal)}|${c.currency}`; paid.set(k, (paid.get(k) ?? 0) + c.amount) }
  const out: ForecastRow[] = []
  for (const t of terminals) {
    if (t.status === 'retired') continue
    const values = cassetteValues(cassettesOf(t).filter(c => c.status === 'in-service'))
    for (const [c, cash] of Object.entries(values) as [LedgerCurrency, number][]) {
      const perDay = Math.round((paid.get(`${t.id}|${c}`) ?? 0) / days)
      const daysLeft = perDay > 0 ? Math.round((cash / perDay) * 10) / 10 : null
      out.push({ id: t.id, terminalId: t.terminalId, name: t.displayName ?? '', country: countryOf(t), city: t.location?.city ?? '', currency: c, cash, perDay, daysLeft,
        emptyBy: daysLeft === null ? null : new Date(now + daysLeft * 86_400_000 + 2 * 3_600_000).toISOString().slice(0, 10), // Lusaka date
        status: daysLeft === null ? 'idle' : daysLeft < 2 ? 'critical' : daysLeft < 5 ? 'soon' : 'ok' })
    }
  }
  const rank = { critical: 0, soon: 1, ok: 2, idle: 3 }
  return out.sort((a, b) => rank[a.status] - rank[b.status] || (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity))
}

// ---------------------------------------------------------------------------------------------------------------------
// Export tables. Amounts are shown in major units with their currency code, so a spreadsheet can total each column.
// ---------------------------------------------------------------------------------------------------------------------
export const REPORTS = { terminals: 'ATM terminals', forecast: 'ATM cash forecast', transactions: 'ATM transactions', revenue: 'ATM fees and FX revenue' } as const
export type ReportKind = keyof typeof REPORTS
const major = (n: number | null | undefined) => (n === null || n === undefined ? null : n / 100)
const moneyText = (m: Money) => Object.entries(m).map(([c, n]) => formatLedgerAmount(n ?? 0, c as LedgerCurrency)).join('; ')
const lusaka = (iso: string) => new Date(Date.parse(iso) + 2 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')

export function terminalsTable(terminals: RepTerminal[], txs: RepTx[], now = Date.now()): Table {
  const act = activityByTerminal(txs)
  return { title: REPORTS.terminals, headers: ['Terminal', 'Name', 'Country', 'City', 'Address', 'Latitude', 'Longitude', 'Status', 'Connection', 'Cash held', 'Withdrawals', 'Withdrawn', 'Deposits', 'Declined', 'Reversed', 'To settle'],
    rows: terminals.filter(t => t.status !== 'retired').map(t => { const a = act.get(String(t.id)) ?? emptyActivity(); return [t.terminalId, t.displayName ?? '', COUNTRY_NAMES[countryOf(t)], t.location?.city ?? '', t.location?.address ?? '', t.location?.latitude ?? null, t.location?.longitude ?? null, t.status ?? '', connectionOf(t.lastHeartbeatAt, now), moneyText(cassetteValues(cassettesOf(t))), a.withdrawals, moneyText(a.withdrawn), a.deposits, a.declined, a.reversed, a.unsettled] }) }
}
export function forecastTable(rows: ForecastRow[]): Table {
  return { title: REPORTS.forecast, headers: ['Terminal', 'Name', 'Country', 'City', 'Currency', 'Cash in service', 'Paid out per day', 'Days left', 'Empty by', 'Status'],
    rows: rows.map(r => [r.terminalId, r.name, COUNTRY_NAMES[r.country], r.city, r.currency, major(r.cash), major(r.perDay), r.daysLeft, r.emptyBy ?? '', r.status]) }
}
/** Transactions without customer names; the account appears only as its last four digits. */
export function transactionsTable(txs: RepTx[], terminalIds: Map<string, string>, accountLast4: Map<string, string>, accountOf: (t: RepTx) => string): Table {
  return { title: REPORTS.transactions, headers: ['Reference', 'Time (Lusaka)', 'Terminal', 'Type', 'Status', 'Account', 'Debit', 'Account currency', 'Cash', 'Cash currency', 'FX fee', 'ATM fee', 'Quote'],
    rows: txs.map(t => { const f = feesOf(t), c = cashOf(t); return [t.reference ?? '', lusaka(t.createdAt), terminalIds.get(idOf(t.terminal)) ?? '', t.type, t.status, accountLast4.get(accountOf(t)) ? `…${accountLast4.get(accountOf(t))}` : '', major(t.amount ?? 0), f.currency, major(c.amount), c.currency, major(f.fxFee), major(f.atmFee), t.quote ?? ''] as Cell[] }) }
}
/** Fees and FX revenue per day (Lusaka) and account currency, from completed payouts. */
export function revenueTable(txs: RepTx[]): Table {
  const by = new Map<string, { day: string; currency: LedgerCurrency; count: number; converted: number; fx: number; atm: number }>()
  for (const t of txs) {
    if (t.status !== 'completed' || !isPayout(t)) continue
    const f = feesOf(t), day = lusaka(t.createdAt).slice(0, 10), k = `${day}|${f.currency}`
    const r = by.get(k) ?? { day, currency: f.currency, count: 0, converted: 0, fx: 0, atm: 0 }
    r.count++; if (cashOf(t).currency !== f.currency) r.converted++; r.fx += f.fxFee; r.atm += f.atmFee
    by.set(k, r)
  }
  return { title: REPORTS.revenue, headers: ['Day (Lusaka)', 'Currency', 'Withdrawals', 'Of which converted', 'FX fees', 'ATM fees', 'Total'],
    rows: [...by.values()].sort((a, b) => a.day.localeCompare(b.day) || a.currency.localeCompare(b.currency)).map(r => [r.day, r.currency, r.count, r.converted, major(r.fx), major(r.atm), major(r.fx + r.atm)]) }
}

/** Points for the map: machines with coordinates, scaled into a width × height box (equirectangular, with a margin). */
export function mapPoints(terminals: RepTerminal[], width: number, height: number) {
  const pts = terminals.filter(t => t.status !== 'retired' && Number.isFinite(t.location?.latitude) && Number.isFinite(t.location?.longitude)).map(t => ({ t, lat: t.location!.latitude as number, lon: t.location!.longitude as number }))
  if (!pts.length) return []
  const lats = pts.map(p => p.lat), lons = pts.map(p => p.lon)
  let [minLat, maxLat, minLon, maxLon] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)]
  const padLat = Math.max(0.5, (maxLat - minLat) * 0.1), padLon = Math.max(0.5, (maxLon - minLon) * 0.1)
  minLat -= padLat; maxLat += padLat; minLon -= padLon; maxLon += padLon
  const sx = width / (maxLon - minLon), sy = height / (maxLat - minLat), s = Math.min(sx, sy)
  const ox = (width - (maxLon - minLon) * s) / 2, oy = (height - (maxLat - minLat) * s) / 2
  return pts.map(p => ({ id: p.t.id, terminalId: p.t.terminalId, name: p.t.displayName ?? '', status: p.t.status ?? '', x: ox + (p.lon - minLon) * s, y: oy + (maxLat - p.lat) * s, lat: p.lat, lon: p.lon }))
}
