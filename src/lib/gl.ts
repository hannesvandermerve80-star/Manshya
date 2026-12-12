import { APIError, type Payload, type PayloadRequest } from 'payload'
import { sql } from '@payloadcms/db-sqlite'

/**
 * General ledger (double entry).
 *
 * Every posting in `ledger.ts` writes one balanced journal: the customer's deposit account on one side and a bank
 * account from this chart on the other, in the same database transaction as the balance change. A journal whose
 * debits and credits differ is refused, which rolls the whole posting back.
 *
 * Signs: amounts are positive integers in ngwee. Assets and expenses grow with debits; liabilities, equity and
 * income grow with credits.
 */
export type GlType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'
export type GlCode =
  | '1010' | '1011' | '1020' | '1030' | '1040' | '1200' | '1900' | '1950' | '1960' | '1965' | '1990'
  | '2010' | '2020' | '2030' | '2300' | '2400'
  | '4100' | '4200' | '5100'

export const CHART: Record<GlCode, { name: string; type: GlType; description: string }> = {
  '1010': { name: 'Cash in vault', type: 'asset', description: 'Notes held at the bank and paid out against cash codes.' },
  '1011': { name: 'Cash in teller drawers', type: 'asset', description: 'Notes in tellers\' drawers during a shift: floats from the vault, counter deposits in, counter withdrawals out. Returned to the vault when the drawer closes.' },
  '1020': { name: 'Cash in ATMs', type: 'asset', description: 'Notes loaded in ATM cassettes.' },
  '1030': { name: 'Settlement bank account', type: 'asset', description: 'Money held at the settlement bank: bank transfers in, payouts and bill payments out.' },
  '1040': { name: 'Mobile money settlement', type: 'asset', description: 'Money held with mobile money operators.' },
  '1200': { name: 'Loans receivable', type: 'asset', description: 'What customers owe on loans paid out, including agreed interest.' },
  '1900': { name: 'Suspense', type: 'asset', description: 'Reversals and corrections to be investigated and cleared by operations.' },
  '1960': { name: 'ATM cash differences', type: 'asset', description: 'Shortages (debit) and overages (credit) found when ATM cassettes are counted. Operations investigates and clears them.' },
  '1965': { name: 'Teller cash differences', type: 'asset', description: 'Shortages (debit) and overages (credit) found when a teller drawer is counted at close. Operations investigates and clears them.' },
  '1950': { name: 'Internal transfer clearing', type: 'asset', description: 'Both legs of a transfer between Manshya accounts pass through here. Must always net to zero.' },
  '1990': { name: 'Migration suspense', type: 'asset', description: 'Opening balances brought onto the general ledger at cut-over. Operations clears it against bank and cash records.' },
  '2010': { name: 'Customer deposits: Everyday', type: 'liability', description: 'Balances of Everyday accounts.' },
  '2020': { name: 'Customer deposits: Savings', type: 'liability', description: 'Balances of Savings accounts.' },
  '2030': { name: 'Customer deposits: Business', type: 'liability', description: 'Balances of Business accounts.' },
  '2300': { name: 'Unearned loan interest', type: 'liability', description: 'Agreed loan interest not yet earned.' },
  '2400': { name: 'Card scheme settlement payable', type: 'liability', description: 'Captured card purchases owed to the card scheme (less card refunds) until the scheme settlement is paid.' },
  '4100': { name: 'Fee income', type: 'income', description: 'Bank charges. Fee refunds are debited here.' },
  '4200': { name: 'Interest income', type: 'income', description: 'Loan interest earned.' },
  '5100': { name: 'Interest expense', type: 'expense', description: 'Interest paid to savers.' },
}

/** The deposit liability account for each product. */
export const depositAccountFor = (accountType: string | null | undefined): GlCode => {
  if (accountType === 'Savings') return '2020'
  if (accountType === 'Business') return '2030'
  if (accountType === 'Everyday') return '2010'
  throw new APIError(`No general ledger account is set up for "${accountType}" accounts.`, 500)
}

/** Where money comes from or goes to, by deposit method or payout channel. */
export function settlementAccountFor(channel: string): GlCode {
  const c = channel.trim().toLowerCase()
  if (c === 'cash' || c === 'cash code') return '1010'
  if (c === 'atm' || c.startsWith('atm ')) return '1020'
  if (c === 'mobile-money' || c === 'mobile money') return '1040'
  if (c === 'bank-transfer' || c === 'bank-account' || c === 'cheque') return '1030'
  throw new APIError(`No general ledger account is set up for the "${channel}" channel.`, 500)
}

export type JournalLine = { code: GlCode; side: 'debit' | 'credit'; amount: number; customerAccount?: number | string }

/** Throws unless the lines are positive whole ngwee and debits equal credits. */
export function assertBalanced(lines: JournalLine[]) {
  if (lines.length < 2) throw new APIError('A journal needs at least two lines.', 500)
  // BigInt totals: each line is a safe integer, but a sum of several might not be, and must never lose a ngwee.
  let debits = 0n, credits = 0n
  for (const l of lines) {
    if (!(l.code in CHART)) throw new APIError(`Unknown general ledger account ${l.code}.`, 500)
    if (!Number.isSafeInteger(l.amount) || l.amount <= 0) throw new APIError('Journal amounts must be positive whole ngwee.', 500)
    if (l.side === 'debit') debits += BigInt(l.amount); else credits += BigInt(l.amount)
  }
  if (debits !== credits) throw new APIError(`Journal is not balanced: debits ${debits}, credits ${credits}.`, 500)
}

const idCache = new Map<GlCode, number | string>()
export async function glAccountId(payload: Payload, req: Partial<PayloadRequest> | undefined, code: GlCode) {
  const cached = idCache.get(code)
  if (cached !== undefined) return cached
  const found = await payload.find({ collection: 'gl-accounts', req, depth: 0, limit: 1, overrideAccess: true, where: { code: { equals: code } } })
  if (!found.docs[0]) throw new APIError(`General ledger account ${code} is missing. Restart the service to create the chart of accounts.`, 500)
  idCache.set(code, found.docs[0].id)
  return found.docs[0].id
}

/** Create any chart-of-accounts entry that does not exist yet. Never changes existing ones. */
export async function ensureChart(payload: Payload, req?: Partial<PayloadRequest>) {
  const existing = await payload.find({ collection: 'gl-accounts', req, depth: 0, limit: 100, pagination: false, overrideAccess: true })
  const have = new Set(existing.docs.map(d => d.code))
  for (const [code, a] of Object.entries(CHART) as [GlCode, (typeof CHART)[GlCode]][]) {
    if (have.has(code)) continue
    await payload.create({ collection: 'gl-accounts', req, depth: 0, overrideAccess: true, context: { ledger: true }, data: { code, name: a.name, type: a.type, description: a.description } })
  }
}

/**
 * The bank-side cash account an earlier posting used (for example 1010 vault or 1020 ATM for a withdrawal), read from
 * that posting's own journal, so a reversal puts the cash back where it was taken from. Postings made before the
 * general ledger cut-over have no journal: their reversals go to suspense (1900) for operations to clear.
 */
export async function cashAccountOfPosting(payload: Payload, req: Partial<PayloadRequest> | undefined, ledgerReference: string | null | undefined): Promise<GlCode> {
  if (!ledgerReference) return '1900'
  const tx = await payload.find({ collection: 'transactions', req, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: ledgerReference } } })
  if (!tx.docs[0]) return '1900'
  const j = await payload.find({ collection: 'journal-entries', req, depth: 0, limit: 1, overrideAccess: true, where: { transaction: { equals: tx.docs[0].id } } })
  const contra = (j.docs[0]?.lines ?? []).find(l => !l.customerAccount && (l.credit ?? 0) > 0)
  return contra && contra.code in CHART ? (contra.code as GlCode) : '1900'
}

/** Write one balanced journal. Call only inside a ledger transaction. */
export async function writeJournal(payload: Payload, req: Partial<PayloadRequest>, input: { reference: string; groupId: string; narrative: string; source: string; transaction?: number | string; lines: JournalLine[] }) {
  assertBalanced(input.lines)
  const lines = await Promise.all(input.lines.map(async l => ({
    account: (await glAccountId(payload, req, l.code)) as number,
    code: l.code,
    debit: l.side === 'debit' ? l.amount : 0,
    credit: l.side === 'credit' ? l.amount : 0,
    ...(l.customerAccount !== undefined ? { customerAccount: l.customerAccount as number } : {}),
  })))
  return payload.create({
    collection: 'journal-entries', req, depth: 0, overrideAccess: true, context: { ledger: true },
    data: { reference: input.reference, groupId: input.groupId, narrative: input.narrative.slice(0, 200), source: input.source, ...(input.transaction !== undefined ? { transaction: input.transaction as number } : {}), lines },
  })
}

/**
 * Database-level overdraw guard: set the balance only if it still equals the balance that was read.
 * Two processes reading the same balance can therefore never both spend it, even without the in-memory lock
 * and even with several server instances. Returns false when another write got there first.
 */
/**
 * Database-level guard for a status change: set `status` (and the given columns) only if the row still has the status
 * that was read. Two staff decisions made from the same stale read can therefore never both win. Returns false when
 * another change got there first. `table` and the column names are fixed by the caller, never user input.
 */
export async function claimStatus(payload: Payload, req: Partial<PayloadRequest> | undefined, table: 'withdrawal_requests' | 'bill_payments' | 'screening_hits', id: number | string, from: string, to: string, extra: Record<string, string | number | null> = {}) {
  return conditionalUpdate(payload, req, table, id, ['status', from], { status: to, ...extra })
}

/**
 * Set columns on one row only if `guard` (column, value) still holds: the database-level compare-and-set behind
 * claimStatus, also used for KYC level changes. Table and column names are fixed by callers, never user input.
 */
export async function conditionalUpdate(payload: Payload, req: Partial<PayloadRequest> | undefined, table: 'withdrawal_requests' | 'bill_payments' | 'screening_hits' | 'users', id: number | string, guard: [column: string, value: string | number | null], sets: Record<string, string | number | null>) {
  const db = payload.db as unknown as { name?: string; sessions?: Record<string, { db: unknown }>; drizzle?: unknown }
  const txId = req?.transactionID ? await req.transactionID : undefined
  const handle = (txId && db.sessions?.[String(txId)]?.db) || db.drizzle
  const col = (c: string) => sql.raw(c.replace(/[^a-z_]/g, ''))
  const assignments = [sql`updated_at = ${new Date().toISOString()}`, ...Object.entries(sets).map(([column, value]) => sql`${col(column)} = ${value}`)]
  const where = guard[1] === null ? sql`${col(guard[0])} IS NULL` : sql`${col(guard[0])} = ${guard[1]}`
  const query = sql`UPDATE ${sql.raw(table)} SET ${sql.join(assignments, sql`, `)} WHERE id = ${id} AND ${where}`
  if (handle && typeof (handle as { run?: unknown }).run === 'function') {
    const result = await (handle as { run: (q: unknown) => Promise<{ rowsAffected?: number; changes?: number }> }).run(query)
    return (result.rowsAffected ?? result.changes ?? 0) === 1
  }
  if (handle && typeof (handle as { execute?: unknown }).execute === 'function') {
    const result = await (handle as { execute: (q: unknown) => Promise<{ rowCount?: number }> }).execute(query)
    return (result.rowCount ?? 0) === 1
  }
  throw new APIError('Status changes need a database that supports conditional updates.', 503)
}

export async function compareAndSetBalance(payload: Payload, req: Partial<PayloadRequest>, accountId: number | string, expected: number, next: number): Promise<boolean> {
  if (next < 0) return false
  const db = payload.db as unknown as { name?: string; sessions?: Record<string, { db: unknown }>; drizzle?: unknown }
  const txId = req.transactionID ? await req.transactionID : undefined
  const handle = (txId && db.sessions?.[String(txId)]?.db) || db.drizzle
  const query = sql`UPDATE accounts SET balance = ${next}, updated_at = ${new Date().toISOString()} WHERE id = ${accountId} AND balance = ${expected}`
  if (db.name === 'sqlite' && handle && typeof (handle as { run?: unknown }).run === 'function') {
    const result = await (handle as { run: (q: unknown) => Promise<{ rowsAffected?: number; changes?: number }> }).run(query)
    return (result.rowsAffected ?? result.changes ?? 0) === 1
  }
  if (db.name === 'postgres' && handle && typeof (handle as { execute?: unknown }).execute === 'function') {
    const result = await (handle as { execute: (q: unknown) => Promise<{ rowCount?: number }> }).execute(query)
    return (result.rowCount ?? 0) === 1
  }
  throw new APIError(`The balance guard does not support the "${db.name ?? 'unknown'}" database adapter.`, 500)
}

export type TrialBalanceRow = { code: GlCode; name: string; type: GlType; debits: number; credits: number; balance: number }

/** Sum every journal line per account. `balance` is in the account's natural direction (debit for assets and expenses). */
export async function trialBalance(payload: Payload, req?: Partial<PayloadRequest>): Promise<{ rows: TrialBalanceRow[]; totalDebits: number; totalCredits: number }> {
  const totals = new Map<string, { debits: number; credits: number }>()
  let page = 1
  for (;;) {
    const res = await payload.find({ collection: 'journal-entries', req, depth: 0, limit: 500, page, overrideAccess: true, select: { lines: true } })
    for (const j of res.docs) for (const l of j.lines ?? []) {
      const t = totals.get(l.code) ?? { debits: 0, credits: 0 }
      t.debits += l.debit ?? 0; t.credits += l.credit ?? 0
      totals.set(l.code, t)
    }
    if (!res.hasNextPage) break
    page++
  }
  let totalDebits = 0, totalCredits = 0
  const rows = (Object.keys(CHART) as GlCode[]).map(code => {
    const a = CHART[code], t = totals.get(code) ?? { debits: 0, credits: 0 }
    totalDebits += t.debits; totalCredits += t.credits
    const debitNatural = a.type === 'asset' || a.type === 'expense'
    return { code, name: a.name, type: a.type, debits: t.debits, credits: t.credits, balance: debitNatural ? t.debits - t.credits : t.credits - t.debits }
  })
  return { rows, totalDebits, totalCredits }
}

export type Reconciliation = { ok: boolean; checks: { name: string; expected: number; actual: number; ok: boolean; unit?: 'count' }[] }

/** Proves the ledgers agree: per product, customer balances equal the deposit liability; clearing nets to zero; the trial balance balances. */
/**
 * The reconciliation checks. Each check compares two reads, so for a consistent answer call this inside one snapshot:
 * `ledgerReport()` in ledger.ts does that under the ledger lock, and the staff ledger page uses it. Called on its own
 * (tests, start-up), a posting committing between reads can show a momentary difference.
 */
export async function reconcile(payload: Payload, req?: Partial<PayloadRequest>): Promise<Reconciliation> {
  const tb = await trialBalance(payload, req)
  const glBal = (code: GlCode) => tb.rows.find(r => r.code === code)?.balance ?? 0
  const sums: Record<string, number> = { Everyday: 0, Savings: 0, Business: 0 }
  let page = 1
  for (;;) {
    const res = await payload.find({ collection: 'accounts', req, depth: 0, limit: 500, page, overrideAccess: true, select: { type: true, balance: true } })
    for (const a of res.docs) { const t = a.type ?? 'unknown'; sums[t] = (sums[t] ?? 0) + (a.balance ?? 0) }
    if (!res.hasNextPage) break
    page++
  }
  let owed = 0
  page = 1
  for (;;) {
    const res = await payload.find({ collection: 'loan-applications', req, depth: 0, limit: 200, page, overrideAccess: true, where: { status: { in: ['disbursed', 'repaid'] } } })
    for (const l of res.docs) {
      if (!l.reference) continue
      let paid = 0, p2 = 1
      for (;;) {
        const rows = await payload.find({ collection: 'transactions', req, depth: 0, limit: 200, page: p2, overrideAccess: true, where: { and: [{ type: { equals: 'loan-repayment' } }, { relatedReference: { equals: l.reference } }] } })
        for (const t of rows.docs) paid += t.amount
        if (!rows.hasNextPage) break
        p2++
      }
      owed += Math.max(0, (l.totalRepayable ?? 0) - paid)
    }
    if (!res.hasNextPage) break
    page++
  }
  // Readiness: the cut-over must have committed and the whole chart must exist, or totals of zero could look "balanced".
  const cutover = (await payload.count({ collection: 'journal-entries', req, overrideAccess: true, where: { reference: { equals: 'GL-CUTOVER' } } })).totalDocs
  const atmCutover = (await payload.count({ collection: 'journal-entries', req, overrideAccess: true, where: { reference: { equals: 'ATM-CASH-CUTOVER' } } })).totalDocs
  const chart = (await payload.count({ collection: 'gl-accounts', req, overrideAccess: true })).totalDocs
  // Notes in every ATM cassette, in ngwee.
  let cassettes = 0
  page = 1
  for (;;) {
    const res = await payload.find({ collection: 'atms', req, depth: 0, limit: 200, page, overrideAccess: true, select: { cash: true } })
    for (const a of res.docs) cassettes += cassetteValueNgwee(a.cash)
    if (!res.hasNextPage) break
    page++
  }
  // Cash expected in teller drawers that are open or waiting for their closing count to be approved, in ngwee.
  let drawers = 0
  page = 1
  for (;;) {
    const res = await payload.find({ collection: 'teller-drawers', req, depth: 0, limit: 200, page, overrideAccess: true, select: { expectedCash: true }, where: { status: { in: ['open', 'closing'] } } })
    for (const d of res.docs) drawers += d.expectedCash ?? 0
    if (!res.hasNextPage) break
    page++
  }
  const checks: { name: string; expected: number; actual: number; unit?: 'count' }[] = [
    { name: 'General ledger cut-over committed (GL-CUTOVER journal present)', expected: 1, actual: cutover, unit: 'count' },
    { name: 'ATM cash cut-over committed (ATM-CASH-CUTOVER journal present)', expected: 1, actual: atmCutover, unit: 'count' },
    { name: 'Cash in ATMs (1020) equals the notes in ATM cassettes', expected: cassettes, actual: glBal('1020') },
    { name: 'Cash in teller drawers (1011) equals the cash expected in open drawers', expected: drawers, actual: glBal('1011') },
    { name: 'Chart of accounts complete', expected: Object.keys(CHART).length, actual: chart, unit: 'count' },
    { name: 'Trial balance: total debits equal total credits', expected: tb.totalDebits, actual: tb.totalCredits },
    { name: 'Loans receivable (1200) equals the amounts owed on loans', expected: owed, actual: glBal('1200') },
    { name: 'Everyday balances equal GL 2010', expected: sums.Everyday, actual: glBal('2010') },
    { name: 'Savings balances equal GL 2020', expected: sums.Savings, actual: glBal('2020') },
    { name: 'Business balances equal GL 2030', expected: sums.Business, actual: glBal('2030') },
    { name: 'Internal transfer clearing (1950) nets to zero', expected: 0, actual: glBal('1950') },
  ]
  const results = checks.map(c => ({ ...c, ok: c.expected === c.actual }))
  return { ok: results.every(c => c.ok), checks: results }
}

/** Value of the notes in a cassette group, in ngwee. */
export const cassetteValueNgwee = (cash: { notes20?: number | null; notes50?: number | null; notes100?: number | null } | null | undefined) =>
  ((cash?.notes20 ?? 0) * 20 + (cash?.notes50 ?? 0) * 50 + (cash?.notes100 ?? 0) * 100) * 100
