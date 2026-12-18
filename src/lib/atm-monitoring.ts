/**
 * ATM monitoring figures, from terminals and their transactions. Pure, so the figures can be tested on their own.
 * Money in minor units of each currency; cassettes as stored on the ATM.
 */
import { cassettesOf, cassetteValues, type CassetteRow } from './atm'
import type { LedgerCurrency } from './currency'

export type MonTerminal = { id: number | string; terminalId: string; displayName?: string | null; status?: string | null; lastHeartbeatAt?: string | null; cassettes?: unknown }
export type MonTx = { terminal: number | string | { id: number | string }; type: string; status: string; amount?: number | null; createdAt: string; reference?: string | null; currency?: string | null }
export type CassetteAlert = { position: string; currency: LedgerCurrency; denomination: number; issue: 'empty' | 'low' | 'fault' }
export type TerminalSummary = {
  id: number | string; terminalId: string; name: string; status: string; connection: 'online' | 'late' | 'offline'
  cassettes: CassetteRow[]; values: Partial<Record<LedgerCurrency, number>>; level: 'Empty' | 'Low' | 'OK'; alerts: CassetteAlert[]
  paidOut: number; paidOutCount: number; deposits: number; depositCount: number; failed: number; open: number
}

const idOf = (t: MonTx['terminal']) => String(typeof t === 'object' ? t.id : t)

/** Connection from the last heartbeat: online within 2 minutes, late within 15, otherwise offline. */
export function connectionOf(lastHeartbeatAt: string | null | undefined, now = Date.now()): TerminalSummary['connection'] {
  const age = lastHeartbeatAt ? now - Date.parse(lastHeartbeatAt) : Infinity
  return age <= 2 * 60_000 ? 'online' : age <= 15 * 60_000 ? 'late' : 'offline'
}

/** Per cassette: empty (in service, no notes), low (in service, under 20% of capacity or under 20 notes) or fault. */
export function cassetteAlerts(cassettes: CassetteRow[]): CassetteAlert[] {
  return cassettes.flatMap<CassetteAlert>(c => {
    const base = { position: c.position, currency: c.currency, denomination: c.denomination }
    if (c.status === 'fault') return [{ ...base, issue: 'fault' }]
    if (c.status !== 'in-service') return []
    if (c.notes === 0) return [{ ...base, issue: 'empty' }]
    if (c.notes < 20 || (c.capacity > 0 && c.notes * 5 < c.capacity)) return [{ ...base, issue: 'low' }]
    return []
  })
}

/** Machine cash level: empty (no cassette in service holds notes), low (any cassette in service low or empty), OK. */
export function levelOf(cassettes: CassetteRow[]): TerminalSummary['level'] {
  const inService = cassettes.filter(c => c.status === 'in-service')
  if (!inService.some(c => c.notes > 0)) return 'Empty'
  return cassetteAlerts(cassettes).some(a => a.issue === 'low' || a.issue === 'empty') ? 'Low' : 'OK'
}

/** Per-terminal figures for transactions since `since` (open payouts at any age). Amounts are the account debits. */
export function summarise(terminals: MonTerminal[], txs: MonTx[], since: string, now = Date.now()): TerminalSummary[] {
  return terminals.map(t => {
    const mine = txs.filter(x => idOf(x.terminal) === String(t.id))
    const today = mine.filter(x => x.createdAt >= since)
    const paid = today.filter(x => (x.type === 'withdrawal' || x.type === 'cash-code') && x.status === 'completed')
    const dep = today.filter(x => x.type === 'deposit' && x.status === 'completed')
    const cassettes = cassettesOf(t)
    return {
      id: t.id, terminalId: t.terminalId, name: t.displayName ?? '', status: t.status ?? 'unknown', connection: connectionOf(t.lastHeartbeatAt, now),
      cassettes, values: cassetteValues(cassettes), level: levelOf(cassettes), alerts: cassetteAlerts(cassettes),
      paidOut: paid.reduce((n, x) => n + (x.amount ?? 0), 0), paidOutCount: paid.length,
      deposits: dep.reduce((n, x) => n + (x.amount ?? 0), 0), depositCount: dep.length,
      failed: today.filter(x => x.status === 'reversed' || x.status === 'declined').length,
      open: mine.filter(x => x.status === 'authorized' || x.status === 'unconfirmed').length,
    }
  })
}

/** Terminals needing attention, most urgent first: open payouts, offline, empty, low or faulty cassettes, maintenance. */
export function attention(rows: TerminalSummary[]) {
  const issues = (r: TerminalSummary) => [
    r.open ? `${r.open} payout${r.open === 1 ? '' : 's'} to settle` : '',
    r.status !== 'retired' && r.connection === 'offline' ? 'offline' : '',
    r.level === 'Empty' ? 'no cash' : '',
    ...r.alerts.map(a => `${a.position} (${a.currency} ${a.denomination}) ${a.issue === 'fault' ? 'faulty' : a.issue}`),
    r.status === 'maintenance' ? 'in maintenance' : '',
  ].filter(Boolean)
  return rows.map(r => ({ row: r, issues: issues(r) })).filter(x => x.issues.length).sort((a, b) => b.row.open - a.row.open || b.issues.length - a.issues.length)
}
