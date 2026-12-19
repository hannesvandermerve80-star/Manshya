/**
 * Settlement reconciliation (Phase 9, part 3): a statement from the settlement bank, a mobile money operator or the card
 * scheme, matched against the general ledger account that mirrors it. Pure functions only: no database, no posting.
 *
 * Sign convention, for statement lines and ledger items alike: a positive amount INCREASES the account's balance in our
 * books (money into the settlement bank or mobile money float, or more owed to the card scheme); a negative amount
 * decreases it. A reconciliation never posts anything: a difference it finds is corrected with the existing tools
 * (an adjustment against suspense, a treasury transfer), and the correction then appears on the next reconciliation.
 */

export const RECON_ACCOUNTS = {
  '1030': { label: 'Settlement bank account', counterparty: 'settlement bank', natural: 'debit', currencies: ['ZMW', 'ZAR'] },
  '1040': { label: 'Mobile money settlement', counterparty: 'mobile money operator', natural: 'debit', currencies: ['ZMW'] },
  '2400': { label: 'Card scheme settlement payable', counterparty: 'card scheme', natural: 'credit', currencies: ['ZMW'] },
} as const
export type ReconAccount = keyof typeof RECON_ACCOUNTS
export const isReconAccount = (v: unknown): v is ReconAccount => typeof v === 'string' && v in RECON_ACCOUNTS

export const MAX_LINES = 5000
export const MAX_CSV_BYTES = 512 * 1024
export const MAX_PERIOD_DAYS = 92
/** Statement lines carried forward from the previous approved reconciliation are numbered from here, shown as C1, C2… */
export const CARRIED_BASE = 1_000_000
export const lineLabel = (n: number) => (n > CARRIED_BASE ? `C${n - CARRIED_BASE}` : `L${n}`)
const lineNumber = (token: string) => { const m = /^([LC]?)(\d{1,6})$/i.exec(token.trim()); if (!m) return NaN; const n = Number(m[2]); return m[1].toUpperCase() === 'C' ? CARRIED_BASE + n : n }
export const DATE_TOLERANCE_DAYS = 3

export type StatementLine = { line: number; date: string; reference: string; description: string; amount: number }
export type LedgerItem = { journalId: string; journalReference: string; date: string; amount: number; narrative: string; keys: string[] }
export type Match = { lines: number[]; journals: string[]; rule: 'manual' | 'reference' | 'amount-date'; amount: number }
export type ManualMatch = { lines: number[]; journals: string[] }
export type MatchResult = { matches: Match[]; unmatchedLines: StatementLine[]; unmatchedItems: LedgerItem[] }

const DAY = 86_400_000
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY)
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
/** The Lusaka calendar day (UTC+2, no daylight saving) of an instant. */
export const lusakaDay = (iso: string | Date) => new Date(new Date(iso).getTime() + 2 * 3_600_000).toISOString().slice(0, 10)
/** The last instant of a Lusaka day, as UTC. */
export const endOfLusakaDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY - 2 * 3_600_000 - 1)
export const startOfLusakaDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 2 * 3_600_000)

/** A signed amount in major units ("-1,250.50", "(1250.50)", "1250") as minor units, or null. */
export function signedMinor(input: unknown): number | null {
  let text = typeof input === 'number' ? String(input) : typeof input === 'string' ? input.trim().replace(/[,\s]/g, '') : ''
  let sign = 1
  if (/^\(.*\)$/.test(text)) { sign = -1; text = text.slice(1, -1) }
  if (text.startsWith('-')) { sign = -sign; text = text.slice(1) } else if (text.startsWith('+')) text = text.slice(1)
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  const n = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(n) ? sign * n || 0 : null
}

export const normRef = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function splitCsvRow(row: string): string[] {
  const out: string[] = []
  let cur = '', quoted = false
  for (let i = 0; i < row.length; i++) {
    const ch = row[i]
    if (quoted) {
      if (ch === '"' && row[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"' && cur === '') quoted = true
    else if (ch === ',') { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out.map(c => c.trim())
}

/**
 * Reads a statement in CSV: a header row naming `date`, `reference`, `amount` and optionally `description` (any order,
 * any case), then one row per statement line. Dates are YYYY-MM-DD; amounts are signed major units. Instead of one
 * signed `amount`, a statement may give `credit` and `debit` columns (money in, money out, from our books' side).
 */
export function parseStatementCsv(csv: string): { lines: StatementLine[] } | { error: string } {
  if (typeof csv !== 'string' || !csv.trim()) return { error: 'Paste the statement lines (CSV with a header row).' }
  if (Buffer.byteLength(csv, 'utf8') > MAX_CSV_BYTES) return { error: 'The statement is larger than 512 KB. Split it into shorter periods.' }
  const rows = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(r => r.trim())
  const header = splitCsvRow(rows[0]).map(h => h.toLowerCase())
  const col = (name: string) => header.indexOf(name)
  const [iDate, iRef, iAmt, iDesc, iCr, iDr] = ['date', 'reference', 'amount', 'description', 'credit', 'debit'].map(col)
  if (iDate < 0 || iRef < 0 || (iAmt < 0 && (iCr < 0 || iDr < 0))) return { error: 'The header row must name date, reference and amount (or credit and debit).' }
  if (rows.length - 1 > MAX_LINES) return { error: `A statement can have at most ${MAX_LINES} lines.` }
  if (rows.length < 2) return { error: 'The statement has no lines.' }
  const lines: StatementLine[] = []
  for (let r = 1; r < rows.length; r++) {
    const c = splitCsvRow(rows[r])
    const date = c[iDate] ?? ''
    if (!isDay(date)) return { error: `Line ${r}: the date must be YYYY-MM-DD.` }
    const reference = (c[iRef] ?? '').slice(0, 80)
    if (!reference) return { error: `Line ${r}: the reference is missing.` }
    let amount: number | null
    if (iAmt >= 0) amount = signedMinor(c[iAmt])
    else {
      const cr = c[iCr] ? signedMinor(c[iCr]) : 0, dr = c[iDr] ? signedMinor(c[iDr]) : 0
      amount = cr === null || dr === null || cr < 0 || dr < 0 || (cr > 0 && dr > 0) ? null : cr - dr
    }
    if (amount === null || amount === 0) return { error: `Line ${r}: the amount must be a non-zero number with at most two decimals.` }
    lines.push({ line: r, date, reference, description: (iDesc >= 0 ? c[iDesc] ?? '' : '').slice(0, 140), amount })
  }
  return { lines }
}

/** Checks a statement adds up and sits inside its period. */
export function statementProblem(s: { periodFrom: string; periodTo: string; opening: number; closing: number; lines: StatementLine[] }, today: string): string | null {
  if (!isDay(s.periodFrom) || !isDay(s.periodTo)) return 'Enter the statement period as YYYY-MM-DD dates.'
  if (s.periodFrom > s.periodTo) return 'The period must start before it ends.'
  if (s.periodTo > today) return 'The statement period cannot end in the future.'
  if (dayDiff(s.periodTo, s.periodFrom) + 1 > MAX_PERIOD_DAYS) return `A statement covers at most ${MAX_PERIOD_DAYS} days.`
  const outside = s.lines.find(l => l.date < s.periodFrom || l.date > s.periodTo)
  if (outside) return `Line ${outside.line} (${outside.date}) is outside the statement period.`
  const sum = s.lines.reduce((a, l) => a + l.amount, 0)
  if (s.opening + sum !== s.closing) return `The statement does not add up: opening ${(s.opening / 100).toFixed(2)} plus lines ${(sum / 100).toFixed(2)} is ${((s.opening + sum) / 100).toFixed(2)}, not the closing ${(s.closing / 100).toFixed(2)}.`
  return null
}

/**
 * Manual matches, typed one per row as `3, 4 = JE-120, JE-121` (statement line numbers, C1 for a carried line, = journal references). Returns
 * the parsed rows or the first problem.
 */
export function parseManualMatches(text: unknown): { manual: ManualMatch[] } | { error: string } {
  const manual: ManualMatch[] = []
  const rows = String(text ?? '').split(/\r?\n/).map(r => r.trim()).filter(Boolean)
  if (rows.length > 500) return { error: 'At most 500 manual matches.' }
  for (const [i, row] of rows.entries()) {
    const m = /^([\dLCcl\s,]+)=(.+)$/.exec(row)
    if (!m) return { error: `Manual match ${i + 1}: write it as "line numbers = journal references", e.g. "3 = JE-120".` }
    const lines = m[1].split(',').map(s => s.trim()).filter(Boolean).map(lineNumber)
    const journals = m[2].split(',').map(s => s.trim()).filter(Boolean)
    if (!lines.length || lines.some(n => !Number.isSafeInteger(n) || n < 1) || !journals.length || journals.some(j => !/^[A-Za-z0-9._:-]{2,120}$/.test(j))) return { error: `Manual match ${i + 1}: check the line numbers and journal references.` }
    manual.push({ lines: [...new Set(lines)], journals: [...new Set(journals)] })
  }
  return { manual }
}

/**
 * Explanations for what stays unmatched, one per row: `L3: bank charges, adjustment ADJ-12 requested` for a statement
 * line (C3 for a line carried forward), or `JE-120: paid on the 31st, on next statement` for a ledger item.
 */
export function parseExplanations(text: unknown): { explanations: Record<string, string> } | { error: string } {
  const explanations: Record<string, string> = {}
  const rows = String(text ?? '').split(/\r?\n/).map(r => r.trim()).filter(Boolean)
  if (rows.length > 2000) return { error: 'At most 2000 explanations.' }
  for (const [i, row] of rows.entries()) {
    const m = /^([LC]\d+|[A-Za-z0-9._:-]{2,120})\s*:\s*(.{5,200})$/.exec(row)
    if (!m) return { error: `Explanation ${i + 1}: write it as "L3: reason" or "JE-120: reason" (reason 5 to 200 characters).` }
    explanations[m[1]] = m[2].trim()
  }
  return { explanations }
}

/**
 * Matches statement lines to ledger items, one to one or as groups, never using a line or an item twice.
 * 1. Manual matches (checked: the lines and journals exist, are unused, and their amounts are equal).
 * 2. Reference: a statement line whose reference equals one of an item's keys (journal reference, group, transaction or
 *    provider reference), or a key of 6+ characters found in the statement reference or description, or the statement
 *    reference (6+ characters) found in the item's narrative. One item of the same amount, or several items sharing
 *    that key whose total is the line's amount (a batch settlement).
 * 3. Amount and date: same amount within the date tolerance, and the only candidate both ways.
 */
export function matchStatement(lines: StatementLine[], items: LedgerItem[], manual: ManualMatch[] = [], tolerance = DATE_TOLERANCE_DAYS): MatchResult | { error: string } {
  const usedLines = new Set<number>(), usedItems = new Set<string>()
  const byLine = new Map(lines.map(l => [l.line, l]))
  const byRef = new Map(items.map(i => [i.journalReference, i]))
  const matches: Match[] = []
  for (const [k, m] of manual.entries()) {
    const ls = m.lines.map(n => byLine.get(n)), is = m.journals.map(j => byRef.get(j))
    const missingLine = m.lines.find((n, i) => !ls[i]), missingItem = m.journals.find((j, i) => !is[i])
    if (missingLine !== undefined) return { error: `Manual match ${k + 1}: there is no line ${Number.isNaN(missingLine) ? '?' : lineLabel(missingLine)}.` }
    if (missingItem !== undefined) return { error: `Manual match ${k + 1}: ${missingItem} is not an unreconciled ledger item on this account in this period.` }
    if (m.lines.some(n => usedLines.has(n)) || m.journals.some(j => usedItems.has(byRef.get(j)!.journalId))) return { error: `Manual match ${k + 1}: a line or journal is already matched.` }
    const lt = ls.reduce((a, l) => a + l!.amount, 0), it = is.reduce((a, i) => a + i!.amount, 0)
    if (lt !== it) return { error: `Manual match ${k + 1}: the lines total ${(lt / 100).toFixed(2)} but the journals total ${(it / 100).toFixed(2)}.` }
    m.lines.forEach(n => usedLines.add(n)); is.forEach(i => usedItems.add(i!.journalId))
    matches.push({ lines: m.lines, journals: m.journals, rule: 'manual', amount: lt })
  }

  const freeItems = () => items.filter(i => !usedItems.has(i.journalId))
  for (const l of lines) {
    if (usedLines.has(l.line)) continue
    const ref = normRef(l.reference), text = normRef(`${l.reference} ${l.description}`)
    if (ref.length < 3) continue
    const hits = freeItems().filter(i => i.keys.some(k => { const n = normRef(k); return n === ref || (n.length >= 6 && text.includes(n)) }) || (ref.length >= 6 && normRef(i.narrative).includes(ref)))
    if (!hits.length) continue
    const single = hits.filter(i => i.amount === l.amount)
    let chosen: LedgerItem[] | null = null
    if (single.length) chosen = [single.sort((a, b) => Math.abs(dayDiff(a.date, l.date)) - Math.abs(dayDiff(b.date, l.date)))[0]]
    else if (hits.length > 1 && hits.reduce((a, i) => a + i.amount, 0) === l.amount) chosen = hits
    if (!chosen) continue
    usedLines.add(l.line); chosen.forEach(i => usedItems.add(i.journalId))
    matches.push({ lines: [l.line], journals: chosen.map(i => i.journalReference), rule: 'reference', amount: l.amount })
  }

  const near = (l: StatementLine, i: LedgerItem) => l.amount === i.amount && Math.abs(dayDiff(i.date, l.date)) <= tolerance
  for (const l of lines) {
    if (usedLines.has(l.line)) continue
    const cands = freeItems().filter(i => near(l, i))
    if (cands.length !== 1) continue
    const back = lines.filter(x => !usedLines.has(x.line) && near(x, cands[0]))
    if (back.length !== 1) continue
    usedLines.add(l.line); usedItems.add(cands[0].journalId)
    matches.push({ lines: [l.line], journals: [cands[0].journalReference], rule: 'amount-date', amount: l.amount })
  }
  return { matches, unmatchedLines: lines.filter(l => !usedLines.has(l.line)), unmatchedItems: items.filter(i => !usedItems.has(i.journalId)) }
}

export type ReconSummary = {
  statementClosing: number
  ledgerClosing: number
  difference: number
  inTransit: number
  notInLedger: number
  unexplainedDifference: number
  matched: number
  unexplainedItems: string[]
}

/**
 * Ledger closing minus statement closing should equal what the ledger has and the statement does not (in transit),
 * minus what the statement has and the ledger does not. What is left is the unexplained difference.
 */
export function summarise(m: MatchResult, statementClosing: number, ledgerClosing: number, explanations: Record<string, string> = {}): ReconSummary {
  const inTransit = m.unmatchedItems.reduce((a, i) => a + i.amount, 0)
  const notInLedger = m.unmatchedLines.reduce((a, l) => a + l.amount, 0)
  const difference = ledgerClosing - statementClosing
  return {
    statementClosing, ledgerClosing, difference, inTransit, notInLedger,
    unexplainedDifference: difference - (inTransit - notInLedger),
    matched: m.matches.length,
    unexplainedItems: [...m.unmatchedLines.map(l => lineLabel(l.line)).filter(k => !explanations[k]), ...m.unmatchedItems.map(i => i.journalReference).filter(k => !explanations[k])],
  }
}

/** The natural-side amount of a journal line on the reconciled account (positive = the account's balance goes up). */
export const naturalAmount = (account: ReconAccount, line: { debit?: number | null; credit?: number | null }) =>
  RECON_ACCOUNTS[account].natural === 'debit' ? (line.debit ?? 0) - (line.credit ?? 0) : (line.credit ?? 0) - (line.debit ?? 0)
