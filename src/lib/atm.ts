import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Payload } from 'payload'

/**
 * Notes an ATM cassette can hold: the Zambian kwacha notes K10, K20, K50, K100 and K200 (Heritage series, 2025; K2 and
 * K5 are coins now). Largest first.
 */
export const DENOMINATIONS = [200, 100, 50, 20, 10] as const
export type Denomination = (typeof DENOMINATIONS)[number]
export const NOTE_KEYS = ['notes10', 'notes20', 'notes50', 'notes100', 'notes200'] as const
export type NoteKey = (typeof NOTE_KEYS)[number]
export type Notes = Partial<Record<'10' | '20' | '50' | '100' | '200', number>>
export type Cash = Partial<Record<NoteKey, number | null>> | null | undefined
/** Notes by denomination from a stored cassette group (missing denominations are 0). */
export const cassetteOf = (cash: Cash): Record<number, number> => Object.fromEntries(DENOMINATIONS.map(d => [d, Number(cash?.[`notes${d}`] ?? 0) || 0]))
/** A cassette group from notes by denomination. */
export const cashFields = (n: Record<number, number>): Record<NoteKey, number> => Object.fromEntries(DENOMINATIONS.map(d => [`notes${d}`, n[d] ?? 0])) as Record<NoteKey, number>
/** Notes as the machine reports them: { "10": n, ..., "200": n }. */
export const toNotes = (n: Record<number, number>): Record<string, number> => Object.fromEntries(DENOMINATIONS.map(d => [String(d), n[d] ?? 0]))
/** The most notes one payout may contain (dispenser limit): ATM_MAX_NOTES, default 40. */
export const maxNotes = (env: Record<string, string | undefined> = process.env) => { const n = Number(env.ATM_MAX_NOTES); return Number.isInteger(n) && n >= 10 && n <= 200 ? n : 40 }
export const noteCount = (n: Record<number, number>) => DENOMINATIONS.reduce((sum, d) => sum + (n[d] ?? 0), 0)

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

/**
 * Pick which notes to dispense for `kwacha` from what the cassettes hold, using only the `allowed` denominations
 * (the customer's choice; all by default). Exact: the fewest notes that make the amount within each cassette's count
 * and the dispenser limit. Returns null when the terminal cannot pay it that way.
 */
export function planNotes(kwacha: number, available: Record<number, number>, allowed: readonly number[] = DENOMINATIONS, limit = maxNotes()): Record<number, number> | null {
  if (!Number.isInteger(kwacha) || kwacha <= 0 || kwacha % 10 !== 0) return null
  const units = kwacha / 10
  const denoms = DENOMINATIONS.filter(d => allowed.includes(d) && (available[d] ?? 0) > 0)
  // best[u] = fewest notes making u (in K10 units) with the denominations considered so far; choice[i][u] = how many of denoms[i].
  let best: number[] = Array(units + 1).fill(Infinity); best[0] = 0
  const choice: number[][] = []
  for (const d of denoms) {
    const du = d / 10, cap = Math.min(available[d] ?? 0, Math.floor(units / du), limit)
    const next: number[] = Array(units + 1).fill(Infinity), took: number[] = Array(units + 1).fill(0)
    for (let u = 0; u <= units; u++) for (let k = 0; k <= cap && k * du <= u; k++) {
      const c = best[u - k * du] + k
      if (c < next[u]) { next[u] = c; took[u] = k }
    }
    best = next; choice.push(took)
  }
  if (!Number.isFinite(best[units]) || best[units] > limit) return null
  const plan: Record<number, number> = Object.fromEntries(DENOMINATIONS.map(d => [d, 0]))
  let u = units
  for (let i = denoms.length - 1; i >= 0; i--) { const k = choice[i][u]; plan[denoms[i]] = k; u -= k * (denoms[i] / 10) }
  return u === 0 ? plan : null
}

/**
 * Note mixes the customer can choose from for `kwacha`: the fewest notes, each single denomination that works, and a
 * smaller-notes mix (K50 and below, then K20 and below). Each is payable from the cassettes; duplicates removed; at most 5.
 */
export function noteOptions(kwacha: number, available: Record<number, number>, limit = maxNotes()) {
  const candidates = [
    planNotes(kwacha, available, DENOMINATIONS, limit),
    ...DENOMINATIONS.map(d => planNotes(kwacha, available, [d], limit)),
    planNotes(kwacha, available, [50, 20, 10], limit),
    planNotes(kwacha, available, [20, 10], limit),
  ].filter((p): p is Record<number, number> => p !== null)
  const seen = new Set<string>(), out: Record<number, number>[] = []
  for (const p of candidates) { const k = JSON.stringify(toNotes(p)); if (!seen.has(k)) { seen.add(k); out.push(p) } }
  return out.slice(0, 5)
}

/** The problem with a note mix the customer chose, or null: whole notes, exact amount, within the cassettes and the limit. */
export function chosenNotesProblem(chosen: unknown, kwacha: number, available: Record<number, number>, limit = maxNotes()): string | null {
  if (!chosen || typeof chosen !== 'object' || Array.isArray(chosen)) return 'Choose your notes.'
  const entries = Object.entries(chosen as Record<string, unknown>)
  if (entries.some(([k]) => !DENOMINATIONS.includes(Number(k) as Denomination))) return 'Choose K10, K20, K50, K100 or K200 notes.'
  const n: Record<number, number> = {}
  for (const [k, v] of entries) { if (!Number.isSafeInteger(v) || (v as number) < 0) return 'Choose whole notes.'; n[Number(k)] = v as number }
  if (notesValue(n) !== kwacha) return 'Those notes do not add up to the amount.'
  if (noteCount(n) > limit) return `This machine pays at most ${limit} notes at a time.`
  for (const d of DENOMINATIONS) if ((n[d] ?? 0) > (available[d] ?? 0)) return `This machine does not have enough K${d} notes. Choose other notes.`
  return null
}
export const notesValue = (n: Record<number, number>) => DENOMINATIONS.reduce((sum, d) => sum + d * (n[d] ?? 0), 0)

/** Midnight (Lusaka time) as an ISO string, for daily limits. */
export function startOfLusakaDay(now = new Date()) {
  const lusaka = new Date(now.getTime() + 2 * 3_600_000)
  lusaka.setUTCHours(0, 0, 0, 0)
  return new Date(lusaka.getTime() - 2 * 3_600_000).toISOString()
}

export const notesFromJournal = (n: unknown): Record<number, number> => Object.fromEntries(Object.entries((n ?? {}) as Record<string, unknown>).map(([k, v]) => [Number(k), Number(v) || 0]))
