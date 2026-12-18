import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Payload } from 'payload'
import { LEDGER_CURRENCY_INFO, isLedgerCurrency, type LedgerCurrency } from './currency'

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

/** ATM limits in an account's currency (debits, including fees). Kwacha uses the settings above; rand ATM_*_ZAR. */
export function atmLimitsFor(currency: 'ZMW' | 'ZAR') {
  if (currency === 'ZMW') return atmLimits()
  const n = (name: string, d: number) => { const v = Number(process.env[`${name}_ZAR`]); return Math.round((Number.isFinite(v) && v > 0 ? v : d) * 100) }
  return { ...atmLimits(), perWithdrawal: n('ATM_WITHDRAW_LIMIT', 3000), perDayWithdrawal: n('ATM_DAILY_LIMIT', 5000), perDeposit: n('ATM_DEPOSIT_LIMIT', 10000) }
}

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

// ---------------------------------------------------------------------------------------------------------------------
// Multi-currency cassettes. An ATM holds cassettes, each with one currency and one denomination: its position in the
// machine (C1, C2 …), capacity, the notes in it, and whether it is in service. The notes are money on the general
// ledger (1020, in each cassette's currency) and change only together with a ledger posting or an approved ATM cash
// event. Payouts use only cassettes in service.
// ---------------------------------------------------------------------------------------------------------------------

export const CASSETTE_STATUSES = ['in-service', 'fault', 'removed'] as const
export type CassetteStatus = (typeof CASSETTE_STATUSES)[number]
export type CassetteRow = { id?: string | null; position: string; currency: LedgerCurrency; denomination: number; capacity: number; notes: number; status: CassetteStatus }
export type NotesByDenomination = Record<number, number>

/** The cassettes of an ATM record, cleaned (unknown currencies or broken rows dropped). */
export function cassettesOf(atm: { cassettes?: unknown } | null | undefined): CassetteRow[] {
  const rows = Array.isArray(atm?.cassettes) ? atm!.cassettes as Record<string, unknown>[] : []
  return rows.flatMap(r => {
    if (!r || !isLedgerCurrency(r.currency)) return []
    const n = Number(r.notes ?? 0), cap = Number(r.capacity ?? 0), d = Number(r.denomination)
    if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(d) || d <= 0) return []
    const status = CASSETTE_STATUSES.includes(r.status as CassetteStatus) ? r.status as CassetteStatus : 'in-service'
    return [{ id: (r.id as string | undefined) ?? null, position: String(r.position ?? ''), currency: r.currency, denomination: d, capacity: Number.isSafeInteger(cap) && cap >= 0 ? cap : 0, notes: n, status }]
  })
}

/** Notes of one currency by denomination. `dispensable`: only cassettes in service (what a payout can use). */
export function notesIn(cassettes: CassetteRow[], currency: LedgerCurrency, dispensable = false): NotesByDenomination {
  const out: NotesByDenomination = Object.fromEntries(LEDGER_CURRENCY_INFO[currency].notes.map(d => [d, 0]))
  for (const c of cassettes) if (c.currency === currency && (!dispensable || c.status === 'in-service')) out[c.denomination] = (out[c.denomination] ?? 0) + c.notes
  return out
}

/** Value of notes in minor units (every ledger currency has two decimals). */
export const valueMinor = (notes: NotesByDenomination) => Object.entries(notes).reduce((sum, [d, n]) => sum + Number(d) * (n ?? 0) * 100, 0)

/** Value of all notes of each currency in the cassettes, in minor units. */
export function cassetteValues(cassettes: CassetteRow[]): Partial<Record<LedgerCurrency, number>> {
  const out: Partial<Record<LedgerCurrency, number>> = {}
  for (const c of cassettes) out[c.currency] = (out[c.currency] ?? 0) + c.denomination * c.notes * 100
  return out
}

/** Currencies the ATM can pay out now: a cassette in service with notes. */
export const payableCurrencies = (cassettes: CassetteRow[]) => [...new Set(cassettes.filter(c => c.status === 'in-service' && c.notes > 0).map(c => c.currency))]

/** Whether `notes` uses only real banknotes of `currency`, as whole, non-negative counts. */
export function notesProblem(currency: LedgerCurrency, notes: Record<number | string, unknown>): string | null {
  for (const [d, n] of Object.entries(notes)) {
    if (!LEDGER_CURRENCY_INFO[currency].notes.includes(Number(d))) return `${currency} has no ${d} note in ATMs.`
    if (!Number.isSafeInteger(n) || (n as number) < 0) return 'The note count is not valid.'
  }
  return null
}

/**
 * Take notes out of (remove) or put notes into (add) the cassettes of one currency, returning the new rows.
 * Remove: from cassettes in service only, fullest first; refuses if they do not hold enough.
 * Add: into cassettes in service with room, emptiest first; what does not fit goes to the fullest matching cassette
 * (deposits: the machine has already taken the notes), and with no matching cassette to a new reject-bin row.
 */
export function moveNotes(cassettes: CassetteRow[], currency: LedgerCurrency, notes: NotesByDenomination, direction: 'add' | 'remove'): CassetteRow[] {
  const problem = notesProblem(currency, notes)
  if (problem) throw new Error(problem)
  const rows = cassettes.map(c => ({ ...c }))
  for (const [dText, count] of Object.entries(notes)) {
    const d = Number(dText)
    let left = count ?? 0
    if (left === 0) continue
    const match = rows.filter(c => c.currency === currency && c.denomination === d)
    if (direction === 'remove') {
      for (const c of match.filter(c => c.status === 'in-service').sort((a, b) => b.notes - a.notes)) { const take = Math.min(c.notes, left); c.notes -= take; left -= take; if (!left) break }
      if (left) throw new Error('NOT_ENOUGH_NOTES')
    } else {
      for (const c of match.filter(c => c.status === 'in-service').sort((a, b) => a.notes - b.notes)) { const room = Math.max(0, c.capacity - c.notes), put = Math.min(room, left); c.notes += put; left -= put; if (!left) break }
      if (left) {
        const any = match.sort((a, b) => b.notes - a.notes)[0]
        if (any) any.notes += left
        else rows.push({ id: null, position: `BIN-${currency}-${d}`, currency, denomination: d, capacity: 0, notes: left, status: 'removed' })
      }
    }
  }
  return rows
}

/** A row as stored (the Payload array field). */
export const storedCassettes = (rows: CassetteRow[]) => rows.map(r => ({ ...(r.id ? { id: r.id } : {}), position: r.position, currency: r.currency, denomination: r.denomination, capacity: r.capacity, notes: r.notes, status: r.status }))

// ---------------------------------------------------------------------------------------------------------------------
// Note planning in any currency (the kwacha functions above are the same rules for K10 to K200).
// ---------------------------------------------------------------------------------------------------------------------
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
/** The smallest amount steps the banknotes of a currency can make (US$5 for 5/10/20…, K10 for kwacha). */
export const noteStep = (currency: LedgerCurrency) => LEDGER_CURRENCY_INFO[currency].notes.reduce(gcd)

/**
 * The fewest notes of `currency` that make exactly `major` (whole units), from `available` (notes by denomination),
 * using only `allowed` denominations, within the dispenser limit; or null.
 */
export function planCash(currency: LedgerCurrency, major: number, available: NotesByDenomination, allowed: readonly number[] = LEDGER_CURRENCY_INFO[currency].notes, limit = maxNotes()): NotesByDenomination | null {
  const notes = LEDGER_CURRENCY_INFO[currency].notes
  const step = noteStep(currency)
  if (!Number.isSafeInteger(major) || major <= 0 || major % step !== 0 || major / step > 10_000) return null // bounded work per request (above any ATM limit)
  const units = major / step
  const denoms = notes.filter(d => allowed.includes(d) && (available[d] ?? 0) > 0)
  let best: number[] = Array(units + 1).fill(Infinity); best[0] = 0
  const choice: number[][] = []
  for (const d of denoms) {
    const du = d / step, cap = Math.min(available[d] ?? 0, Math.floor(units / du), limit)
    const next: number[] = Array(units + 1).fill(Infinity), took: number[] = Array(units + 1).fill(0)
    for (let u = 0; u <= units; u++) for (let k = 0; k <= cap && k * du <= u; k++) {
      const c = best[u - k * du] + k
      if (c < next[u]) { next[u] = c; took[u] = k }
    }
    best = next; choice.push(took)
  }
  if (!Number.isFinite(best[units]) || best[units] > limit) return null
  const plan: NotesByDenomination = Object.fromEntries(notes.map(d => [d, 0]))
  let u = units
  for (let i = denoms.length - 1; i >= 0; i--) { const k = choice[i][u]; plan[denoms[i]] = k; u -= k * (denoms[i] / step) }
  return u === 0 ? plan : null
}

/** Note mixes for `major` in `currency`: fewest notes, each single banknote, then smaller-notes mixes; at most 5. */
export function cashOptions(currency: LedgerCurrency, major: number, available: NotesByDenomination, limit = maxNotes()): NotesByDenomination[] {
  const notes = LEDGER_CURRENCY_INFO[currency].notes
  const candidates = [planCash(currency, major, available, notes, limit), ...notes.map(d => planCash(currency, major, available, [d], limit)), planCash(currency, major, available, notes.slice(1), limit), planCash(currency, major, available, notes.slice(2), limit)]
  const seen = new Set<string>(), out: NotesByDenomination[] = []
  for (const p of candidates) { if (!p) continue; const k = JSON.stringify(p); if (!seen.has(k)) { seen.add(k); out.push(p) } }
  return out.slice(0, 5)
}

/** The problem with a note mix the customer chose in `currency`, or null; the mix as numbers when fine. */
export function chosenCashProblem(currency: LedgerCurrency, chosen: unknown, major: number, available: NotesByDenomination, limit = maxNotes()): string | null {
  if (!chosen || typeof chosen !== 'object' || Array.isArray(chosen)) return 'Choose your notes.'
  const info = LEDGER_CURRENCY_INFO[currency]
  const n: NotesByDenomination = {}
  for (const [k, v] of Object.entries(chosen as Record<string, unknown>)) {
    if (!info.notes.includes(Number(k))) return `Choose ${info.notes.map(d => `${info.symbol}${d}`).join(', ')} notes.`
    if (!Number.isSafeInteger(v) || (v as number) < 0) return 'Choose whole notes.'
    n[Number(k)] = v as number
  }
  if (Object.entries(n).reduce((s, [d, c]) => s + Number(d) * c, 0) !== major) return 'Those notes do not add up to the amount.'
  if (Object.values(n).reduce((s, c) => s + c, 0) > limit) return `This machine pays at most ${limit} notes at a time.`
  for (const [d, c] of Object.entries(n)) if (c > (available[Number(d)] ?? 0)) return `This machine does not have enough ${info.symbol}${d} notes. Choose other notes.`
  return null
}
export const describeCash = (currency: LedgerCurrency, plan: NotesByDenomination) => LEDGER_CURRENCY_INFO[currency].notes.filter(d => plan[d]).map(d => `${plan[d]} × ${LEDGER_CURRENCY_INFO[currency].symbol}${d}`).join(' + ')
