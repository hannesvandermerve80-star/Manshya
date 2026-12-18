/**
 * ATM monitoring figures, from terminals and their transactions. Pure, so the figures can be tested on their own.
 * Money in ngwee; notes by denomination.
 */
import { cassetteOf, DENOMINATIONS, notesValue, type Cash } from './atm'

export type MonTerminal = { id: number | string; terminalId: string; displayName?: string | null; status?: string | null; lastHeartbeatAt?: string | null; cash?: Cash }
export type MonTx = { terminal: number | string | { id: number | string }; type: string; status: string; amount?: number | null; createdAt: string; reference?: string | null }
export type TerminalSummary = {
  id: number | string; terminalId: string; name: string; status: string; connection: 'online' | 'late' | 'offline'
  cash: Record<number, number>; cashValue: number; level: 'Empty' | 'Low' | 'OK'
  paidOut: number; paidOutCount: number; deposits: number; depositCount: number; failed: number; open: number
}

const idOf = (t: MonTx['terminal']) => String(typeof t === 'object' ? t.id : t)

/** Connection from the last heartbeat: online within 2 minutes, late within 15, otherwise offline. */
export function connectionOf(lastHeartbeatAt: string | null | undefined, now = Date.now()): TerminalSummary['connection'] {
  const age = lastHeartbeatAt ? now - Date.parse(lastHeartbeatAt) : Infinity
  return age <= 2 * 60_000 ? 'online' : age <= 15 * 60_000 ? 'late' : 'offline'
}
/** Cash level: empty, low (under K2,000, or under 20 notes of a loaded denomination), or OK. */
export function levelOf(cash: Record<number, number>): TerminalSummary['level'] {
  const total = notesValue(cash), loaded = DENOMINATIONS.map(d => cash[d] ?? 0).filter(n => n > 0)
  return total === 0 ? 'Empty' : total < 2000 || Math.min(...loaded) < 20 ? 'Low' : 'OK'
}

/** Per-terminal figures for transactions since `since` (open payouts at any age). */
export function summarise(terminals: MonTerminal[], txs: MonTx[], since: string, now = Date.now()): TerminalSummary[] {
  return terminals.map(t => {
    const mine = txs.filter(x => idOf(x.terminal) === String(t.id))
    const today = mine.filter(x => x.createdAt >= since)
    const paid = today.filter(x => (x.type === 'withdrawal' || x.type === 'cash-code') && x.status === 'completed')
    const dep = today.filter(x => x.type === 'deposit' && x.status === 'completed')
    const cash = cassetteOf(t.cash)
    return {
      id: t.id, terminalId: t.terminalId, name: t.displayName ?? '', status: t.status ?? 'unknown', connection: connectionOf(t.lastHeartbeatAt, now),
      cash, cashValue: notesValue(cash) * 100, level: levelOf(cash),
      paidOut: paid.reduce((n, x) => n + (x.amount ?? 0), 0), paidOutCount: paid.length,
      deposits: dep.reduce((n, x) => n + (x.amount ?? 0), 0), depositCount: dep.length,
      failed: today.filter(x => x.status === 'reversed' || x.status === 'declined').length,
      open: mine.filter(x => x.status === 'authorized' || x.status === 'unconfirmed').length,
    }
  })
}

/** Terminals needing attention, most urgent first: open payouts, offline, empty or low cash, in maintenance. */
export function attention(rows: TerminalSummary[]) {
  const issues = (r: TerminalSummary) => [
    r.open ? `${r.open} payout${r.open === 1 ? '' : 's'} to settle` : '',
    r.status !== 'retired' && r.connection === 'offline' ? 'offline' : '',
    r.level === 'Empty' ? 'no cash' : r.level === 'Low' ? 'low cash' : '',
    r.status === 'maintenance' ? 'in maintenance' : '',
  ].filter(Boolean)
  return rows.map(r => ({ row: r, issues: issues(r) })).filter(x => x.issues.length).sort((a, b) => b.row.open - a.row.open || b.issues.length - a.issues.length)
}
