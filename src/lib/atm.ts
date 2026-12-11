import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Payload } from 'payload'

/** Notes an ATM cassette can hold. Zambian kwacha notes in common ATM use. */
export const DENOMINATIONS = [100, 50, 20] as const
export type Notes = Partial<Record<'20' | '50' | '100', number>>

export const atmLimits = () => ({
  perWithdrawal: Math.round(Number(process.env.ATM_WITHDRAW_LIMIT_ZMW || 3000) * 100),
  perDayWithdrawal: Math.round(Number(process.env.ATM_DAILY_LIMIT_ZMW || 5000) * 100),
  perDeposit: Math.round(Number(process.env.ATM_DEPOSIT_LIMIT_ZMW || 10000) * 100),
  minimumWithdrawal: 2000,
  sessionMinutes: 3,
  loginSeconds: 120,
})

/** Keyed hashes only: a database copy never holds a terminal key, login code or session token. */
export const atmHash = (payload: Payload, kind: 'key' | 'code' | 'token', value: string) => createHmac('sha256', payload.secret).update(`atm:${kind}:${value}`).digest('hex')
export const newSecret = (bytes = 24) => randomBytes(bytes).toString('hex')
export const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }

/** Serialises note reservation so two withdrawals never plan the same notes. */
let chain: Promise<unknown> = Promise.resolve()
export function withCassetteLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn)
  chain = run.catch(() => undefined)
  return run
}

/**
 * Pick which notes to dispense for `kwacha` from what the cassettes hold.
 * Uses the fewest notes that make the exact amount. Returns null when the terminal cannot pay it.
 */
export function planNotes(kwacha: number, available: Record<number, number>): Record<number, number> | null {
  if (!Number.isInteger(kwacha) || kwacha <= 0 || kwacha % 10 !== 0) return null
  const units = kwacha / 10
  const best: (number | null)[] = Array(units + 1).fill(null) // fewest notes to make each amount
  const pick: Record<number, number>[] = Array(units + 1).fill(null)
  best[0] = 0; pick[0] = { 20: 0, 50: 0, 100: 0 }
  for (let u = 1; u <= units; u++) {
    for (const d of DENOMINATIONS) {
      const du = d / 10
      if (u - du < 0 || best[u - du] === null) continue
      const used = pick[u - du][d]
      if (used >= (available[d] ?? 0)) continue
      const count = (best[u - du] as number) + 1
      if (best[u] === null || count < (best[u] as number)) { best[u] = count; pick[u] = { ...pick[u - du], [d]: used + 1 } }
    }
  }
  return pick[units] ?? null
}
export const notesValue = (n: Record<number, number>) => DENOMINATIONS.reduce((sum, d) => sum + d * (n[d] ?? 0), 0)

/** Midnight (Lusaka time) as an ISO string, for daily limits. */
export function startOfLusakaDay(now = new Date()) {
  const lusaka = new Date(now.getTime() + 2 * 3_600_000)
  lusaka.setUTCHours(0, 0, 0, 0)
  return new Date(lusaka.getTime() - 2 * 3_600_000).toISOString()
}

/** Put notes back into a terminal's cassette count (after a failed payout, or a staff-confirmed non-payout). */
export function returnNotes(payload: Payload, atmId: number | string, plan: Record<number, number>, req?: Parameters<Payload['update']>[0]['req']) {
  return withCassetteLock(async () => {
    const a = await payload.findByID({ collection: 'atms', id: atmId, overrideAccess: true, depth: 0, req })
    await payload.update({ collection: 'atms', id: atmId, overrideAccess: true, depth: 0, req, data: { cash: { notes20: (a.cash?.notes20 ?? 0) + (plan[20] ?? 0), notes50: (a.cash?.notes50 ?? 0) + (plan[50] ?? 0), notes100: (a.cash?.notes100 ?? 0) + (plan[100] ?? 0) } } })
  })
}
export const notesFromJournal = (n: unknown): Record<number, number> => Object.fromEntries(Object.entries((n ?? {}) as Record<string, unknown>).map(([k, v]) => [Number(k), Number(v) || 0]))
