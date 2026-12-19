import { randomInt, randomUUID } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { formatMoney, isValidAccountNumber, luhnCheckDigit, maskName } from './money'
import { addNotification, ownerId as idOf } from './alerts'
import { inSqliteTransaction, ledgerTransactionsReady, insideLedgerTransaction } from './db-transactions'
import { compareAndSetBalance, depositAccountFor, ensureChart, reconcile, settlementAccountFor, trialBalance, writeJournal, type GlCode, type JournalLine } from './gl'
import { looksLikeStructuring, requireOutflowAllowed } from './compliance'
import { startOfLusakaDay } from './atm'
export { cashAccountOfPosting } from './gl'
import { CHART, CODES_BY_CURRENCY } from './gl'
import { CASH_ONLY, currencyOf, formatLedgerAmount, moneySetting, type Currency, type LedgerCurrency } from './currency'
import { drawdowns, treasuryJournals, TREASURY_KINDS, type TreasuryRequest } from './treasury'
import { quote, rateMaxAgeHours } from './fx-rates'
import { cassettesOf, moveNotes, notesFromJournal, notesIn, notesProblem, storedCassettes, valueMinor, type CassetteRow, type NotesByDenomination } from './atm'
import { accountRestrictions, restrictionRefusal } from './restrictions'
import { assessOutflow, flagForReview, refuseBlocked, type Assessment, type FraudContext } from './fraud'
export { maskName }

/**
 * The ledger. Every change of balance is an immutable `transactions` row written in the same
 * database transaction as the balance update. Transfers write two legs that share a group id.
 *
 * Payments are serialised through one in-process lock. The service runs as a single instance on
 * a SQLite volume, so this prevents two requests from spending the same balance. If you move to
 * several instances or a multi-writer database, replace the lock with row-level locking.
 */
let tail: Promise<unknown> = Promise.resolve()
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn)
  tail = run.catch(() => undefined)
  return run
}

/** Money features are on only while BANKING_LIVE=true is set. */
export const isBankingLive = () => process.env.BANKING_LIVE === 'true'
export function requireBankingLive() {
  if (!isBankingLive()) throw new APIError('Money services are not available on your account yet.', 403)
}
/**
 * Maintenance switch for releases: while PAYOUTS_PAUSED=true, nothing new leaves the bank (withdrawals at ATMs and
 * counters, cash codes, staff payouts, bill payments, new loan payouts). Deposits, transfers between Manshya
 * accounts, ATM cash confirmations and reversals still work, so in-flight items can be drained.
 */
export const payoutsPaused = () => process.env.PAYOUTS_PAUSED === 'true'
export function requirePayoutsOpen() {
  if (payoutsPaused()) throw new APIError('Payouts are paused for maintenance. Please try again later.', 503)
}

/**
 * What has been recovered from a payout: only reversals (kind reversal, a debit) on the same account that refer to
 * that payout's reference count. Fees, other accounts and other kinds of posting do not.
 */
export async function payoutRecovery(payload: Payload, req: Partial<PayloadRequest> | undefined, payoutReference: string) {
  const payout = (await payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: payoutReference } } })).docs[0]
  if (!payout) return { payout: null, recovered: 0, any: false, full: false }
  const account = typeof payout.account === 'object' && payout.account ? payout.account.id : payout.account
  const rows = await payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 100, pagination: false, overrideAccess: true, where: { and: [{ relatedReference: { equals: payoutReference } }, { type: { equals: 'reversal' } }, { direction: { equals: 'debit' } }, { account: { equals: account } }] } })
  const recovered = rows.docs.reduce((t, r) => t + r.amount, 0)
  return { payout, recovered, any: recovered > 0, full: recovered >= payout.amount }
}

/**
 * How much of a posting has been reversed so far: reversals on the same account, in the opposite direction, that quote
 * its reference (staff corrections, full or partial, and provider returns). A posting can never be reversed for more
 * than its amount, so a payout returned by a provider and a staff reversal can never both credit it back in full.
 */
/** Corrections can be corrected, but no deeper than this, so every accepted chain can be read in full. */
const MAX_CORRECTION_DEPTH = 8

/** The posting a correction chain starts from (following relatedReference through reversals and adjustments), and how deep the given one sits. */
async function correctionRoot(payload: Payload, req: Partial<PayloadRequest> | undefined, reference: string) {
  const find = async (r: string) => (await payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: r } } })).docs[0]
  const accountOf = (t: { account?: unknown }) => String(t.account && typeof t.account === 'object' ? (t.account as { id: unknown }).id : t.account)
  let ref = reference, depth = 0
  for (;;) {
    const tx = await find(ref)
    if (!tx || !(tx.type === 'reversal' || tx.type === 'adjustment') || !tx.relatedReference || depth > MAX_CORRECTION_DEPTH + 2) return { root: ref, depth }
    // A chain stays on one account (as restoration is counted): a correction quoting a posting on another account
    // starts its own chain.
    const parent = await find(tx.relatedReference)
    // A link in the same direction (a further debit quoting a debit) is not a correction of it: counted restoration
    // only follows alternating links, so the chain stops there too.
    if (!parent || accountOf(parent) !== accountOf(tx) || parent.direction === tx.direction) return { root: ref, depth }
    ref = tx.relatedReference; depth++
  }
}

export async function reversedSoFar(payload: Payload, req: Partial<PayloadRequest> | undefined, reference: string, beforeJournalId?: number | string) {
  // Every matching row (no page limit), so a long correction history is never cut short.
  const find = (where: object) => payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 0, pagination: false, overrideAccess: true, where: where as never })
  const tx = (await find({ reference: { equals: reference } })).docs[0]
  if (!tx) return null
  const account = typeof tx.account === 'object' && tx.account ? tx.account.id : tx.account
  const restoring = tx.direction === 'debit' ? 'credit' : 'debit'
  let reversed = 0
  // Net bank-side effect of the whole correction chain, per general ledger account (debit minus credit): which account
  // each correction drew on (the rail, when it mirrored the posting; suspense otherwise), net of cancellations.
  const byCode: Partial<Record<GlCode, number>> = {}
  // The chain: corrections quoting the posting (reversals or adjustments in the restoring direction), corrections of
  // those corrections (cancellations), and so on, each step in the opposite direction to the one before.
  const walk = async (parentRef: string, direction: 'credit' | 'debit', depth: number) => {
    if (depth > MAX_CORRECTION_DEPTH + 2) throw new APIError('This posting has too many layers of corrections to work out what was restored. Ask operations to review it.', 409)
    const rows = await find({ and: [{ relatedReference: { equals: parentRef } }, { type: { in: ['reversal', 'adjustment'] } }, { direction: { equals: direction } }, { account: { equals: account } }] })
    for (const row of rows.docs) {
      const journal = (await payload.find({ collection: 'journal-entries', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { transaction: { equals: row.id } } })).docs[0]
      // `beforeJournalId`: only corrections whose journal was written before that journal (reconciliation recomputes
      // what a return should have moved). Journal ids follow commit order under the ledger lock, unlike clock times.
      if (beforeJournalId !== undefined && journal && Number(journal.id) >= Number(beforeJournalId)) continue
      reversed += direction === restoring ? row.amount ?? 0 : -(row.amount ?? 0)
      for (const l of journal?.lines ?? []) if (!l.customerAccount) byCode[l.code as GlCode] = (byCode[l.code as GlCode] ?? 0) + (l.debit ?? 0) - (l.credit ?? 0)
      await walk(row.reference, direction === 'credit' ? 'debit' : 'credit', depth + 1)
    }
  }
  await walk(reference, restoring, 1)
  reversed = Math.max(0, reversed)
  return { posting: tx, reversed, remaining: Math.max(0, tx.amount - reversed), byCode }
}

/**
 * Whether a paid withdrawal was returned by its provider while the account was restricted: the returned money was
 * held in suspense (1900) and the customer not credited. A later staff correction of that payout must draw on
 * suspense, not mirror the payout again (which would count the rail receipt twice).
 */
export async function returnHeldInSuspense(payload: Payload, req: Partial<PayloadRequest> | undefined, payoutReference: string, accountId: number | string) {
  if (!payoutReference.startsWith('WDR-')) return false
  const w = (await payload.find({ collection: 'withdrawal-requests', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: payoutReference.slice(4) } } })).docs[0]
  // Only a correction to the payout's own account allocates the returned money.
  if (!w || String(typeof w.account === 'object' ? w.account.id : w.account) !== String(accountId)) return false
  const n = await payload.count({ collection: 'gateway-messages', req: req as PayloadRequest, overrideAccess: true, where: { and: [{ withdrawal: { equals: w.id } }, { status: { equals: 'returned' } }, { journalReference: { exists: true } }, { transaction: { exists: false } }] } })
  return n.totalDocs > 0
}

/** Transfer limits per currency (TRANSFER_LIMIT_ZMW / _ZAR, TRANSFER_DAILY_LIMIT_ZMW / _ZAR, in major units). Rand defaults are placeholders. */
export const limits = (currency: Currency = 'ZMW') => ({
  perTransfer: moneySetting('TRANSFER_LIMIT', currency, { ZMW: 20_000, ZAR: 15_000 }),
  perDay: moneySetting('TRANSFER_DAILY_LIMIT', currency, { ZMW: 50_000, ZAR: 40_000 }),
  minimum: 100,
})

export async function generateAccountNumber(payload: Payload, req?: Partial<PayloadRequest>): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const body = `10${String(randomInt(0, 1e9)).padStart(9, '0')}`
    const number = `${body}${luhnCheckDigit(body)}`
    const exists = await payload.count({ collection: 'accounts', where: { accountNumber: { equals: number } }, req, overrideAccess: true })
    if (!exists.totalDocs) return number
  }
  throw new APIError('Could not generate an account number. Please try again.', 500)
}

type Entry = {
  accountId: number | string
  direction: 'credit' | 'debit'
  amount: number
  type: 'deposit' | 'withdrawal' | 'transfer-in' | 'transfer-out' | 'own-transfer-in' | 'own-transfer-out' | 'payment' | 'fee' | 'refund' | 'reversal' | 'adjustment' | 'interest' | 'loan-disbursement' | 'loan-repayment' | 'card-purchase' | 'card-refund'
  relatedReference?: string
  narrative: string
  groupId: string
  reference: string
  counterpartyAccount?: string
  counterpartyName?: string
  /** On both legs of a transfer between currencies: the rate, amounts and fee, kept on the transaction record. */
  fx?: { rate: string; rateReference: string; sentAmount: number; sentCurrency: Currency; fee: number; receivedAmount: number; receivedCurrency: Currency }
  /** Deposits may fund an approved account and activate it; everything else needs an active account. */
  allowApproved?: boolean
  /** The general ledger account on the other side of the customer's deposit account. */
  contra: GlCode
  /** Further balanced lines for the same journal (for example loan interest). Must net to zero on their own. */
  extraLines?: JournalLine[]
  /** Notes added to or taken from an ATM cassette, in the same database transaction as the posting. */
  cassette?: CassetteChange
  /** A debit that captures this hold: the held funds are spent by this posting and the hold closes with it. */
  captureHold?: number | string
}

/** Notes moved in or out of one ATM's cassettes of one currency (kwacha unless stated), by denomination. */
export type CassetteChange = {
  atmId: number | string; notes: NotesByDenomination; direction: 'add' | 'remove'; currency?: LedgerCurrency
  /** A payout at the machine: refuse if the ATM has been taken out of service meanwhile, before any cash leaves it.
   * Not used for deposits: the machine has already taken the notes, and a count in progress is made stale instead. */
  atMachine?: boolean
}

/**
 * Apply a cassette change. Call only inside a ledger transaction: the notes and the money move together or not at
 * all, so the ATM cash account always equals the notes in the cassettes. Refuses to take notes the machine lacks.
 */
let atmCashOnLedger = false
/** Tests only: forget that the ATM cash opening was seen. */
export const resetAtmCashOnLedgerForTests = () => { atmCashOnLedger = false }
/** ATM cash must be on the ledger (the one-time opening committed) before any cassette can change. */
async function requireAtmCashOnLedger(payload: Payload, req: Partial<PayloadRequest>) {
  if (atmCashOnLedger) return
  const n = await payload.count({ collection: 'journal-entries', req: req as PayloadRequest, overrideAccess: true, where: { reference: { equals: 'ATM-CASH-CUTOVER' } } })
  if (!n.totalDocs) throw new APIError('ATM cash is not on the ledger yet (the ATM cash opening has not run). ATM cash services are paused: restart the service and check the ledger page.', 503)
  atmCashOnLedger = true
}
export async function applyCassette(payload: Payload, req: Partial<PayloadRequest>, change: CassetteChange) {
  await requireAtmCashOnLedger(payload, req)
  const atm = await payload.findByID({ collection: 'atms', id: change.atmId, req, depth: 0, overrideAccess: true })
  // Re-checked inside the posting's transaction: a cash event needs maintenance and runs under the same lock, so a
  // customer operation and a count can never interleave.
  if (change.atMachine && (atm.status === 'maintenance' || atm.status === 'retired')) throw new APIError('This machine is out of service.', 503)
  const currency = change.currency ?? 'ZMW'
  const problem = notesProblem(currency, change.notes)
  if (problem) throw new APIError(problem, 400)
  let next: CassetteRow[]
  try { next = moveNotes(cassettesOf(atm), currency, change.notes, change.direction) }
  catch { throw new APIError('This machine does not hold those notes right now. Try a different amount.', 409) }
  await saveCassettes(payload, req, change.atmId, next, atm.cashRevision)
  return next
}
/** Store cassettes after a ledger movement (the only writer of notes), bumping the cash revision. */
async function saveCassettes(payload: Payload, req: Partial<PayloadRequest>, atmId: number | string, rows: CassetteRow[], revision: number | null | undefined) {
  await payload.update({ collection: 'atms', id: atmId, req, depth: 0, overrideAccess: true, context: { cassette: true }, data: { cassettes: storedCassettes(rows), cashRevision: (revision ?? 0) + 1 } as never })
}
const notesValueNgwee = (notes: NotesByDenomination) => valueMinor(notes)

async function post(payload: Payload, req: Partial<PayloadRequest>, entry: Entry) {
  const account = await payload.findByID({ collection: 'accounts', id: entry.accountId, req, depth: 0, overrideAccess: true })
  const okStatus = account.status === 'active' || (entry.allowApproved === true && account.status === 'approved')
  if (!okStatus) throw new APIError(entry.direction === 'credit' ? 'This account cannot receive money right now.' : 'This account is not active.', 409)
  if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) throw new APIError('Enter a valid amount.', 400)
  // The posting is in the account's currency. Accounts a currency does not have (kwacha cash, loans, cards for a rand
  // account) refuse it here, before anything changes; writeJournal checks the same again.
  const currency = currencyOf(account.currency)
  // A hold staff placed on the account (no debits, no credits, or both) refuses everything but staff corrections.
  const restricted = restrictionRefusal(await accountRestrictions(payload, req, account.id), entry.direction, entry.type, entry.captureHold !== undefined)
  if (restricted) throw new APIError(restricted, 409)
  if ([entry.contra, ...(entry.extraLines ?? []).map(l => l.code)].some(code => code in CHART && !CODES_BY_CURRENCY[currency].has(code))) throw new APIError('This service is available for kwacha accounts only.', 409)
  // Rand banknotes exist only in ATM cassettes in South Africa: a rand account never takes cash at a counter or a vault
  // (1010, 1011), and moves rand ATM cash (1020) only together with rand notes in a cassette.
  if (currency !== 'ZMW' && !entry.cassette && [entry.contra, ...(entry.extraLines ?? []).map(l => l.code)].some(code => code === '1010' || code === '1011' || code === '1020')) throw new APIError('This service is available for kwacha accounts only.', 409)
  if (entry.direction === 'debit' && account.lockedUntil && new Date(account.lockedUntil) > new Date()) throw new APIError(`This account is locked as a fixed deposit until ${new Date(account.lockedUntil).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'long', year: 'numeric' })}.`, 409)
  const balance = account.balance ?? 0
  const next = entry.direction === 'credit' ? balance + entry.amount : balance - entry.amount
  if (next < 0) throw new APIError('Insufficient funds.', 409)
  // Funds reserved by holds (card authorisations) cannot be spent by any other debit. A capture spends its own hold.
  if (entry.direction === 'debit') {
    let held = await heldAmount(payload, req, account.id)
    if (entry.captureHold !== undefined) {
      const hold = await payload.findByID({ collection: 'holds', id: entry.captureHold, req: req as PayloadRequest, depth: 0, overrideAccess: true })
      const holdAccount = typeof hold.account === 'object' ? hold.account.id : hold.account
      if (hold.status !== 'active' || new Date(hold.expiresAt) <= new Date() || String(holdAccount) !== String(account.id)) throw new APIError('The funds for this payment are no longer held.', 409)
      if (entry.amount > hold.amount) throw new APIError('A capture cannot be more than the amount authorised.', 409)
      held -= hold.amount
      await payload.update({ collection: 'holds', id: hold.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { status: 'captured', closedAt: new Date().toISOString() } })
    }
    if (next < held) throw new APIError('Insufficient funds: some of your balance is reserved for pending payments.', 409)
  }
  if (!Number.isSafeInteger(next)) throw new APIError('Amount is too large.', 400)
  const activating = account.status === 'approved'
  // Database-level guard: only write if the balance is still the one read above.
  if (!(await compareAndSetBalance(payload, req, account.id, balance, next))) throw new APIError('This account changed while we were processing your request. Please try again.', 409)
  if (activating) {
    await payload.update({ collection: 'accounts', id: account.id, req, depth: 0, overrideAccess: true, context: { ledger: true }, data: { status: 'active', activatedAt: new Date().toISOString() } })
  }
  const owner = typeof account.owner === 'object' ? account.owner.id : account.owner
  const customerSide: JournalLine = { code: depositAccountFor(account.type), side: entry.direction, amount: entry.amount, customerAccount: account.id }
  const contraSide: JournalLine = { code: entry.contra, side: entry.direction === 'credit' ? 'debit' : 'credit', amount: entry.amount }
  // Cash in ATMs (1020) moves only with the notes: the cassettes and the account change together, by the same value.
  const atmNet = [contraSide, ...(entry.extraLines ?? [])].filter(l => l.code === '1020').reduce((n, l) => n + (l.side === 'debit' ? l.amount : -l.amount), 0)
  const cassetteNet = entry.cassette ? (entry.cassette.direction === 'add' ? 1 : -1) * notesValueNgwee(entry.cassette.notes) : 0
  if (atmNet !== cassetteNet) throw new APIError(entry.cassette ? 'The notes do not add up to the amount.' : 'Cash in ATMs can only change together with the notes in a cassette.', entry.cassette ? 400 : 500)
  // The notes are in the same currency as this posting's journal (the account's): a conversion is two journals.
  if (entry.cassette && (entry.cassette.currency ?? 'ZMW') !== currencyOf(account.currency)) throw new APIError('The notes are not in the account currency.', 500)
  if (entry.cassette) await applyCassette(payload, req, entry.cassette)
  return payload.create({
    collection: 'transactions', req, depth: 0, overrideAccess: true, context: { ledger: true },
    data: {
      reference: entry.reference, account: account.id, owner, type: entry.type, direction: entry.direction, amount: entry.amount,
      balanceAfter: next, narrative: entry.narrative, groupId: entry.groupId, status: 'posted',
      counterpartyAccount: entry.counterpartyAccount, counterpartyName: entry.counterpartyName, relatedReference: entry.relatedReference,
      ...(entry.fx ? { fx: entry.fx } : {}),
    },
  }).then(async row => {
    await writeJournal(payload, req, { reference: `JE-${row.id}`, groupId: entry.groupId, narrative: entry.narrative, source: entry.type, transaction: row.id, lines: [customerSide, contraSide, ...(entry.extraLines ?? [])] })
    const title = titles[entry.type]
    await addNotification(payload, req as PayloadRequest, owner, title, `${entry.direction === 'credit' ? '+' : '−'}${formatMoney(entry.amount, currency)}. ${entry.narrative}. New balance ${formatMoney(next, currency)}.`, 'money')
    if (entry.direction === 'debit') {
      const user = await payload.findByID({ collection: 'users', id: owner, req, depth: 0, overrideAccess: true })
      const threshold = user.lowBalanceThreshold ?? 10000
      if (balance >= threshold && next < threshold) await addNotification(payload, req as PayloadRequest, owner, 'Low balance', `Your balance on account ${account.accountNumber} is ${formatMoney(next, currency)}, below your alert level of ${formatMoney(threshold, currency)}.`, 'money')
    }
    return row
  })
}
const titles: Record<Entry['type'], string> = { deposit: 'Deposit received', withdrawal: 'Withdrawal paid', 'transfer-in': 'Money received', 'transfer-out': 'Money sent', 'own-transfer-in': 'Transfer between your accounts', 'own-transfer-out': 'Transfer between your accounts', payment: 'Payment made', fee: 'Bank charge', refund: 'Refund received', reversal: 'Reversal', adjustment: 'Account adjustment', interest: 'Interest paid', 'loan-disbursement': 'Loan paid out', 'loan-repayment': 'Loan repayment' , 'card-purchase': 'Card payment', 'card-refund': 'Card refund' }

/**
 * Run `fn` under the ledger lock inside one database transaction (or the caller's, when given). A posting writes the
 * balance, the transaction row and the journal; without a database transaction a failure part-way would leave them
 * out of step, so money never moves on a database that cannot roll back.
 */
export async function inLedgerTransaction<T>(payload: Payload, existing: Partial<PayloadRequest> | undefined, fn: (req: Partial<PayloadRequest>) => Promise<T>): Promise<T> {
  // Called from inside the open ledger transaction (for example a collection hook during a staff decision): join it.
  // Waiting for the lock here would wait for ourselves.
  if (insideLedgerTransaction()) return fn(existing ?? {})
  return exclusive(async () => {
    if (existing?.transactionID) return fn(existing)
    if (payload.db.name === 'sqlite') {
      try {
        // One transaction on the shared connection; statements made with this empty request run inside it.
        return await inSqliteTransaction(payload, () => fn({}))
      } catch (error) {
        if (error instanceof Error && error.message === 'Ledger transactions are not available on this database.') throw new APIError('Money services need a database that supports transactions. They are unavailable on this deployment.', 503)
        throw error
      }
    }
    const transactionID = await payload.db.beginTransaction()
    if (!transactionID) throw new APIError('Money services need a database that supports transactions. They are unavailable on this deployment.', 503)
    const req = { transactionID } as Partial<PayloadRequest>
    try { const result = await fn(req); await payload.db.commitTransaction(transactionID); return result }
    catch (error) { await payload.db.rollbackTransaction(transactionID); throw error }
  })
}

/** Staff-confirmed money received from outside (bank transfer, mobile money, cash). */
export async function postDeposit(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; method: string; externalReference: string; cassette?: CassetteChange }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => { const entry = await post(payload, request, {
    accountId: input.accountId, direction: 'credit', amount: input.amount, type: 'deposit', allowApproved: true, contra: settlementAccountFor(input.method), cassette: input.cassette,
    narrative: `Deposit (${input.method.replace('-', ' ')}) ref ${input.externalReference}`, groupId: randomUUID(), reference: `DEP-${input.externalReference}`,
  })
    return entry
  })
}

/** Staff-paid withdrawal. The debit is only posted when staff mark the request as paid. */
export async function postWithdrawal(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; reference: string; payout: string; cassette?: CassetteChange; holdId?: number | string | null; requireHold?: boolean; then?: (entry: Awaited<ReturnType<typeof post>>, req: Partial<PayloadRequest>) => Promise<unknown> }) {
  requireBankingLive()
  requirePayoutsOpen()
  return inLedgerTransaction(payload, req, async request => {
    const captureHold = await capturableHold(payload, request, input.holdId, input.accountId, input.amount)
    // A payout that must spend its own reservation (Cash Send) never falls back to an ordinary debit: if the reservation
    // has expired or closed meanwhile, nothing is paid.
    if (input.requireHold && !captureHold) throw new APIError('This code has expired. The money stays with the sender.', 409)
    // The customer's current compliance position applies when money leaves (staff payouts, cash codes, ATM cash), not
    // only when it was requested: an open sanctions match or a lowered KYC level since then stops the payout. The
    // request's own reservation is not counted twice.
    await payoutAllowed(payload, request, input.accountId, input.amount, captureHold)
    const entry = await post(payload, request, {
    accountId: input.accountId, direction: 'debit', amount: input.amount, type: 'withdrawal', contra: settlementAccountFor(input.payout), cassette: input.cassette,
    captureHold,
    narrative: `Withdrawal ${input.reference} to ${input.payout}`, groupId: randomUUID(), reference: `WDR-${input.reference}`,
  })
    // The machine's own record of the operation commits with the money, so a count can always see an open payout.
    if (input.then) await input.then(entry, request)
    return entry
  })
}

/** Staff-paid bill. The debit is only posted when staff mark the payment as paid. */
export async function postPayment(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; reference: string; narrative: string; holdId?: number | string | null; then?: (entry: Awaited<ReturnType<typeof post>>, req: Partial<PayloadRequest>) => Promise<unknown> }) {
  requireBankingLive()
  requirePayoutsOpen()
  return inLedgerTransaction(payload, req, async request => {
    const captureHold = await capturableHold(payload, request, input.holdId, input.accountId, input.amount)
    await payoutAllowed(payload, request, input.accountId, input.amount, captureHold)
    const entry = await post(payload, request, {
      accountId: input.accountId, direction: 'debit', amount: input.amount, type: 'payment', contra: '1030', narrative: input.narrative, groupId: randomUUID(), reference: `PAY-${input.reference}`,
      captureHold,
    })
    if (input.then) await input.then(entry, request)
    return entry
  })
}

/**
 * The hold a staff payout should spend: the request's own hold while it is still active, unexpired, on the same
 * account and for at least the amount. Otherwise none, and the payout is checked against the available balance like
 * any other debit (a request from before holds existed, or one whose hold expired while it waited).
 */
async function capturableHold(payload: Payload, req: Partial<PayloadRequest>, holdId: number | string | null | undefined, accountId: number | string, amount: number) {
  if (holdId === undefined || holdId === null) return undefined
  const hold = await payload.findByID({ collection: 'holds', id: holdId, req: req as PayloadRequest, depth: 0, overrideAccess: true, disableErrors: true })
  if (!hold || hold.status !== 'active') return undefined
  // An expired hold reserves nothing: close it now so it is not left "active" after the payout.
  if (new Date(hold.expiresAt) <= new Date()) { await releaseHold(payload, req, hold.id); return undefined }
  if (hold.amount < amount) return undefined
  const holdAccount = typeof hold.account === 'object' ? hold.account.id : hold.account
  return String(holdAccount) === String(accountId) ? hold.id : undefined
}

/** Compliance at payout: the account owner's KYC limits and screening, excluding the reservation being spent. */
async function payoutAllowed(payload: Payload, req: Partial<PayloadRequest>, accountId: number | string, amount: number, capturedHold: number | string | undefined) {
  const account = await payload.findByID({ collection: 'accounts', id: accountId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  const owner = typeof account.owner === 'object' ? account.owner.id : account.owner
  const currency = currencyOf(account.currency)
  await requireOutflowAllowed(payload, req, owner, amount, capturedHold, currency)
  // Monitoring sees payouts posted later too: cash codes, ATM cash, and requests paid on a later day than they were
  // made. A request reserved today was already monitored when it was made, so it is not counted again.
  const hold = capturedHold !== undefined ? await payload.findByID({ collection: 'holds', id: capturedHold, req: req as PayloadRequest, depth: 0, overrideAccess: true }) : null
  const monitoredToday = hold !== null && hold.createdAt >= startOfLusakaDay()
  if (!monitoredToday && await looksLikeStructuring(payload, req, owner, amount, riskLimits(currency).largeAmount, capturedHold, currency)) await raiseFlag(payload, req, account.id, 'structuring', `Several payments out today just under ${formatMoney(riskLimits(currency).largeAmount, currency)}; latest a payout of ${formatMoney(amount, currency)}`)
}

/** How long a customer's withdrawal or bill payment request keeps its funds reserved while it waits for staff. */
export const requestHoldDays = () => { const n = Number(process.env.REQUEST_HOLD_DAYS); return Number.isInteger(n) && n >= 1 && n <= 90 ? n : 30 }

/**
 * Create a customer's withdrawal request or bill payment with its funds reserved, in one ledger transaction: the
 * availability check, the hold and the request commit together, so two requests (or a request and a card payment or
 * transfer) can never both count the same money. Staff paying it out spend the hold; rejecting it releases the hold.
 */
export async function createHeldRequest<C extends 'withdrawal-requests' | 'bill-payments'>(payload: Payload, input: { collection: C; accountId: number | string; amount: number; reference: string; data: Record<string, unknown>; fraud?: FraudContext }) {
  requireBankingLive()
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const ownerId = input.data.owner as number | string
    const account = await payload.findByID({ collection: 'accounts', id: input.accountId, req: req as PayloadRequest, depth: 0, overrideAccess: true, select: { currency: true } })
    const currency = currencyOf(account.currency)
    // Bill payments go to Zambian billers: kwacha only. Withdrawals are checked for their channel by the caller.
    if (input.collection === 'bill-payments' && currency !== 'ZMW') throw new APIError('This service is available for kwacha accounts only.', 409)
    // KYC level limits and open compliance checks, decided in the same transaction as the reservation.
    await requireOutflowAllowed(payload, req, ownerId, input.amount, undefined, currency)
    const large = riskLimits(currency).largeAmount
    const structuring = await looksLikeStructuring(payload, req, ownerId, input.amount, large, undefined, currency)
    if (structuring) await raiseFlag(payload, req, input.accountId, 'structuring', `Several payments out today just under ${formatMoney(large, currency)}; latest ${formatMoney(input.amount, currency)} (${input.reference})`, input.reference)
    const verdict = input.fraud ? await assessOutflow(payload, req, { ownerId, accountId: input.accountId, amount: input.amount, currency, available: await availableBalance(payload, req, input.accountId), context: input.fraud }) : null
    if (verdict?.decision === 'block') return { blocked: verdict }
    const hold = await placeHold(payload, req, { accountId: input.accountId, amount: input.amount, sourceReference: input.reference, expiresAt: new Date(Date.now() + requestHoldDays() * 86_400_000), source: input.collection === 'withdrawal-requests' ? 'withdrawal' : 'bill-payment' })
    if (verdict) await flagForReview(payload, req, verdict, input.reference)
    return payload.create({ collection: input.collection, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ...input.data, reference: input.reference, account: input.accountId, amount: input.amount, hold: hold.id, status: 'pending' } as never })
  })
  if (result && typeof result === 'object' && 'blocked' in result) return refuseBlocked(payload, result.blocked as Assessment)
  return result
}

/** Release the funds a rejected or failed request reserved. No money moves; releasing a closed hold changes nothing. */
export async function releaseRequestHold(payload: Payload, req: Partial<PayloadRequest> | undefined, holdId: number | string | null | undefined) {
  if (holdId === undefined || holdId === null) return
  await inLedgerTransaction(payload, req, request => releaseHold(payload, request, holdId))
}

/** Bank charges, refunds, reversals and corrections posted by staff. Always a new entry; history is never edited. */
export async function postAdjustment(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; kind: 'fee' | 'refund' | 'reversal' | 'adjustment'; direction: 'credit' | 'debit'; amount: number; reason: string; relatedReference?: string; contra?: GlCode; cassette?: CassetteChange
  /** Runs inside the same transaction after the posting (or with the existing refund, when settling a refund that already committed). */
  then?: (entry: { reference: string }, req: Partial<PayloadRequest>) => Promise<unknown>
}) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    // Fees and fee refunds go to fee income; other reversals and corrections go to suspense unless the caller knows the source.
    let contra: GlCode = input.contra ?? (input.kind === 'fee' || input.kind === 'refund' ? '4100' : '1900')
    let extraLines: JournalLine[] = []
    // A full reversal of a specific posting mirrors that posting's journal, so every account (cash, loans receivable,
    // unearned interest...) returns to where it was, not only the customer's balance.
    // A loan payout can only be reversed in full, on its own account: that reversal mirrors the payout's journal and
    // so also unwinds loans receivable and unearned interest. Partial or misdirected reversals would strand them.
    if (input.kind === 'reversal' && input.relatedReference?.startsWith('LOAN-')) {
      const payout = (await payload.find({ collection: 'transactions', req: request as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: input.relatedReference } } })).docs[0]
      if (payout && payout.type === 'loan-disbursement') {
        const payoutAccount = typeof payout.account === 'object' && payout.account ? payout.account.id : payout.account
        if (String(payoutAccount) !== String(input.accountId)) throw new APIError('A loan payout can only be reversed on the account it was paid into.', 409)
        if (input.direction !== 'debit' || input.amount !== payout.amount) throw new APIError(`A loan payout can only be reversed in full: ${formatMoney(payout.amount)}.`, 409)
        if ((await payoutRecovery(payload, request, payout.reference)).any) throw new APIError('This loan payout has already been reversed.', 409)
      }
    }
    if (input.relatedReference && (input.kind === 'reversal' || input.kind === 'adjustment')) {
      const target = (await payload.find({ collection: 'transactions', req: request as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: input.relatedReference } } })).docs[0]
      // Loan repayments are corrected through loan servicing, not by mirroring them: a mirrored repayment would restore
      // the receivable while the loan record still shows it paid.
      if (target?.type === 'loan-repayment') throw new APIError('Loan repayments cannot be reversed with an adjustment yet. Record it with the loans team.', 409)
      // A recovery of a loan payout cannot be cancelled: the loan was declined on the strength of it.
      if (target?.type === 'reversal' && target.relatedReference?.startsWith('LOAN-')) throw new APIError('This reversal recovered a loan payout and cannot be cancelled.', 409)
    }
    // A posting is never reversed for more than its amount, across staff corrections (full or partial) and provider
    // returns. The machine's own "cash not paid" settlement (cassette or settlement step) has its once-per-payout check below.
    if ((input.kind === 'reversal' || input.kind === 'adjustment') && input.relatedReference && !input.then && !input.cassette) {
      const so = await reversedSoFar(payload, request, input.relatedReference)
      if (so && so.posting.direction !== input.direction && input.amount > so.remaining) throw new APIError(so.remaining === 0 ? 'This posting has already been reversed in full.' : `Only ${formatMoney(so.remaining)} of this posting is left to reverse.`, 409)
      // Correcting a correction (a cancellation, or a correction of a cancellation) also moves the original posting's
      // restoration: it must stay within the original. And chains stay shallow enough to be read in full.
      const { root, depth } = await correctionRoot(payload, request, input.relatedReference)
      if (depth >= MAX_CORRECTION_DEPTH) throw new APIError('This posting has too many layers of corrections already. Correct the customer with a new adjustment against suspense instead.', 409)
      if (root !== input.relatedReference) {
        const original = await reversedSoFar(payload, request, root)
        if (original) {
          const restores = input.direction !== original.posting.direction
          if (restores && input.amount > original.remaining) throw new APIError(`Only ${formatMoney(original.remaining)} of the original posting ${root} is left to restore.`, 409)
          if (!restores && input.amount > original.reversed) throw new APIError(`Only ${formatMoney(original.reversed)} of the original posting ${root} has been restored, so no more can be taken back.`, 409)
        }
      }
    }
    // A payout returned while the account was restricted is already on the rail account and held in suspense: the
    // correction allocates it from suspense instead of mirroring the payout.
    const fromSuspense = input.kind === 'reversal' && !input.contra && input.relatedReference ? await returnHeldInSuspense(payload, request, input.relatedReference, input.accountId) : false
    if (input.kind === 'reversal' && !input.contra && input.relatedReference && !fromSuspense) {
      const mirror = await mirrorOfPosting(payload, request, input.relatedReference, input.accountId, input.direction, input.amount)
      if (mirror) { contra = mirror.contra; extraLines = mirror.extraLines }
    }
    // Staff adjustments never move ATM cassette notes: nobody can confirm which notes are physically in the machine
    // now (deposited notes may long since have been unloaded, found cash may not be there). An ATM posting is corrected
    // with an adjustment against suspense, and the physical cash is settled by a count approved by a second person.
    // Only the machine's own settlement (cash not paid) moves notes, and it passes them explicitly.
    const cassette = input.cassette
    const atmNet = [{ code: contra, side: input.direction === 'credit' ? 'debit' : 'credit', amount: input.amount } as JournalLine, ...extraLines].filter(l => l.code === '1020').reduce((n, l) => n + (l.side === 'debit' ? l.amount : -l.amount), 0)
    const touchesAtm = atmNet !== 0 || (input.kind === 'reversal' && input.relatedReference ? await postingMovedAtmCash(payload, request, input.relatedReference) : false)
    // The machine's "cash not paid" refund returns notes: once per payout, checked inside this transaction, so a retry
    // or a machine report racing a staff settlement cannot credit the customer and add the notes twice.
    if ((cassette || input.then) && input.kind === 'reversal' && input.relatedReference) {
      const earlier = (await payload.find({ collection: 'transactions', req: request as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { and: [{ type: { equals: 'reversal' } }, { relatedReference: { equals: input.relatedReference } }] } })).docs[0]
      if (earlier) {
        // The refund already committed (its settlement record may not have): finish the settlement with that refund,
        // without a second credit or cassette addition. Without a settlement step there is nothing to finish: refuse.
        if (!input.then) throw new APIError('This ATM payout has already been refunded.', 409)
        await input.then(earlier as { reference: string }, request)
        return earlier
      }
    }
    // Card postings (purchases and refunds against 2400) are corrected through the card network, which keeps the card
    // record and its refund cap in step, or with an adjustment against suspense. A mirrored reversal would bypass both.
    const touchesCard = contra === '2400' || extraLines.some(l => l.code === '2400') || (input.kind === 'reversal' && input.relatedReference ? await postingTouches(payload, request, input.relatedReference, '2400') : false)
    if (touchesCard) throw new APIError('Card payments and card refunds are not reversed by adjustment. Use a card refund from the card network, or correct the customer with an adjustment (it goes to suspense).', 409)
    if (touchesAtm && !cassette) throw new APIError('ATM cash postings are not reversed by adjustment. Correct the customer with an adjustment (it goes to suspense), and settle the machine cash with an ATM cash count.', 409)
    const entry = await post(payload, request, {
      accountId: input.accountId, direction: input.direction, amount: input.amount, type: input.kind, relatedReference: input.relatedReference, contra, extraLines, cassette,
      narrative: `${input.kind[0].toUpperCase()}${input.kind.slice(1)}: ${input.reason}`, groupId: randomUUID(), reference: `ADJ-${randomUUID()}`,
    })
    if (input.then) await input.then(entry, request)
    return entry
  })
}

/** Whether a posting's journal has a line on the given general ledger account. */
async function postingTouches(payload: Payload, req: Partial<PayloadRequest>, reference: string, code: GlCode) {
  const tx = (await payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: reference } } })).docs[0]
  if (!tx) return false
  const journal = (await payload.find({ collection: 'journal-entries', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { transaction: { equals: tx.id } } })).docs[0]
  return (journal?.lines ?? []).some(l => l.code === code)
}
/** Whether a posting's journal touched cash in ATMs (1020): a payout (credit) or a deposit (debit). */
const postingMovedAtmCash = (payload: Payload, req: Partial<PayloadRequest>, reference: string) => postingTouches(payload, req, reference, '1020')

/**
 * The journal that undoes a posting: same accounts, sides swapped. Only for a full reversal of a posting on the same
 * account in the opposite direction, whose journal exists (postings from before cut-over have none: those reversals
 * go to suspense for operations to clear).
 */
async function mirrorOfPosting(payload: Payload, req: Partial<PayloadRequest>, reference: string, accountId: number | string, direction: 'credit' | 'debit', amount: number): Promise<{ contra: GlCode; extraLines: JournalLine[] } | null> {
  const tx = (await payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: reference } } })).docs[0]
  if (!tx || tx.amount !== amount || tx.direction === direction) return null
  const txAccount = typeof tx.account === 'object' && tx.account ? tx.account.id : tx.account
  if (String(txAccount) !== String(accountId)) return null
  const journal = (await payload.find({ collection: 'journal-entries', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { transaction: { equals: tx.id } } })).docs[0]
  if (!journal) return null
  const lines = (journal.lines ?? []).map(l => ({ code: l.code as GlCode, debit: l.debit ?? 0, credit: l.credit ?? 0, customer: Boolean(l.customerAccount) }))
  const customerIndex = lines.findIndex(l => l.customer)
  // The main contra line: the first bank-side line for the full amount, on the side opposite the customer line.
  const contraIndex = lines.findIndex((l, i) => i !== customerIndex && !l.customer && (tx.direction === 'credit' ? l.debit : l.credit) === amount)
  if (customerIndex < 0 || contraIndex < 0) return null
  const extraLines: JournalLine[] = lines.filter((_, i) => i !== customerIndex && i !== contraIndex).map(l => l.debit > 0 ? { code: l.code, side: 'credit' as const, amount: l.debit } : { code: l.code, side: 'debit' as const, amount: l.credit })
  return { contra: lines[contraIndex].code, extraLines }
}

/** Open a flag for staff when activity looks unusual. Never blocks the customer by itself. */
export async function raiseFlag(payload: Payload, req: Partial<PayloadRequest>, accountId: number | string, rule: 'large-transfer' | 'rapid-transfers' | 'large-withdrawal' | 'structuring', detail: string, transactionReference?: string) {
  try { await payload.create({ collection: 'risk-flags', req, depth: 0, overrideAccess: true, data: { rule, account: accountId as number, detail, transactionReference, status: 'open' } }) }
  catch (error) { console.error('[risk] flag not saved:', error instanceof Error ? error.message : error) }
}
/** First payments to a recipient you have not paid before are capped until the recipient has been a saved beneficiary for the cooling-off period. */
export const coolingOff = (currency: Currency = 'ZMW') => ({ newRecipientLimit: moneySetting('NEW_RECIPIENT_LIMIT', currency, { ZMW: 2_000, ZAR: 1_500 }), hours: Number(process.env.COOLING_OFF_HOURS || 24) })
export const riskLimits = (currency: Currency = 'ZMW') => ({ largeAmount: moneySetting('RISK_LARGE_AMOUNT', currency, { ZMW: 10_000, ZAR: 7_500 }), burstCount: Number(process.env.RISK_BURST_COUNT || 5) })

/**
 * Instant transfer. Between a customer's own accounts it is free and unlimited; to another Manshya customer it
 * is subject to the transfer limits. Savings accounts can only send to the customer's own accounts.
 * `idempotencyKey` makes a retried request safe.
 */
export async function postTransfer(payload: Payload, input: { fromAccountNumber: string; toAccountNumber: string; amount: number; narrative: string; idempotencyKey: string; ownerId: number | string; fraud?: FraudContext }) {
  requireBankingLive()
  const { fromAccountNumber, toAccountNumber, amount, narrative, idempotencyKey, ownerId } = input
  if (!isValidAccountNumber(toAccountNumber)) throw new APIError('Check the account number. It does not look right.', 400)
  if (fromAccountNumber === toAccountNumber) throw new APIError('You cannot send money to the same account.', 400)
  if (!Number.isSafeInteger(amount) || amount < limits().minimum) throw new APIError(`The minimum transfer is ${formatMoney(limits().minimum)}.`, 400)
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const existing = await payload.find({ collection: 'transactions', req, depth: 0, limit: 1, overrideAccess: true, where: { reference: { in: [`TRF-${idempotencyKey}-OUT`, `OWN-${idempotencyKey}-OUT`] } } })
    if (existing.docs[0]) return { transaction: existing.docs[0], repeated: true, own: existing.docs[0].type === 'own-transfer-out', counterparty: { ownerId: 0, accountNumber: toAccountNumber } }
    const [from, to] = await Promise.all(['from', 'to'].map(async side => {
      const result = await payload.find({ collection: 'accounts', req, depth: 1, limit: 1, overrideAccess: true, where: { accountNumber: { equals: side === 'from' ? fromAccountNumber : toAccountNumber } } })
      return result.docs[0]
    }))
    if (!from || idOf(from.owner) !== Number(ownerId)) throw new APIError('Account not found.', 404)
    if (!to || to.status !== 'active') throw new APIError('That account cannot receive money. Check the account number with the recipient.', 404)
    const own = idOf(to.owner) === Number(ownerId)
    // Each side keeps its own currency. Between currencies the customer sends `amount` in theirs, pays the fee on top
    // in theirs, and the recipient gets the converted amount in theirs, at an approved rate read under the ledger lock.
    const fromCurrency = currencyOf(from.currency), toCurrency = currencyOf(to.currency)
    const max = limits(fromCurrency)
    const fx = fromCurrency === toCurrency ? null : await fxQuoteFor(payload, req, fromCurrency, toCurrency, amount)
    const debit = fx ? fx.debitAmount : amount
    const credit = fx ? fx.receiveAmount : amount
    const fxEntry = fx ? { rate: fx.rate, rateReference: fx.rateReference, sentAmount: fx.sendAmount, sentCurrency: fromCurrency, fee: fx.fee, receivedAmount: fx.receiveAmount, receivedCurrency: toCurrency } : undefined
    // Leg journals: same currency through clearing (1950); across currencies through FX position (1970), with the fee to FX income (4300).
    const contra: GlCode = fx ? '1970' : '1950'
    const feeLines: JournalLine[] = fx && fx.fee > 0 ? [{ code: '1970', side: 'debit', amount: fx.fee }, { code: '4300', side: 'credit', amount: fx.fee }] : []
    const money = (n: number, c: Currency) => formatMoney(n, c)
    const fxNote = fx ? ` (${money(fx.sendAmount, fromCurrency)} at ${fx.rate}${fx.fee ? `, fee ${money(fx.fee, fromCurrency)}` : ''} = ${money(fx.receiveAmount, toCurrency)})` : ''
    const toOwner = typeof to.owner === 'object' ? to.owner : null
    const fromOwner = typeof from.owner === 'object' ? from.owner : null
    const groupId = randomUUID()
    const clean = narrative.trim().slice(0, 80)
    const label = (a: typeof from) => a.nickname || `${a.type} ${a.accountNumber}`
    if (own) {
      const out = await post(payload, req, { accountId: from.id, direction: 'debit', amount: debit, type: 'own-transfer-out', contra, extraLines: feeLines, fx: fxEntry, groupId, reference: `OWN-${idempotencyKey}-OUT`, narrative: `To your ${label(to)}${fxNote}${clean ? `: ${clean}` : ''}`, counterpartyAccount: to.accountNumber, counterpartyName: 'You' })
      await post(payload, req, { accountId: to.id, direction: 'credit', amount: credit, type: 'own-transfer-in', contra, fx: fxEntry, groupId, reference: `OWN-${idempotencyKey}-IN`, narrative: `From your ${label(from)}${fxNote}${clean ? `: ${clean}` : ''}`, counterpartyAccount: from.accountNumber, counterpartyName: 'You' })
      return { transaction: out, repeated: false, own: true, counterparty: { ownerId: Number(ownerId), accountNumber: to.accountNumber } }
    }
    if (from.type === 'Savings') throw new APIError('Money in a savings account can only be moved to your own accounts. Move it to your everyday account first.', 409)
    if (debit > max.perTransfer) throw new APIError(`The limit for one transfer is ${money(max.perTransfer, fromCurrency)}.`, 400)
    const startOfDay = new Date(); startOfDay.setUTCHours(-2, 0, 0, 0) // Africa/Lusaka midnight (UTC+2)
    if (startOfDay.getTime() > Date.now()) startOfDay.setUTCDate(startOfDay.getUTCDate() - 1)
    const today = await payload.find({ collection: 'transactions', req, depth: 0, limit: 500, pagination: false, overrideAccess: true, where: { and: [{ account: { equals: from.id } }, { type: { equals: 'transfer-out' } }, { createdAt: { greater_than_equal: startOfDay.toISOString() } }] } })
    const sent = today.docs.reduce((sum, row) => sum + row.amount, 0)
    if (sent + debit > max.perDay) throw new APIError(`This would exceed your daily transfer limit of ${money(max.perDay, fromCurrency)}.`, 409)
    // KYC level limits and open compliance checks apply to money leaving the customer (not to own-account moves).
    await requireOutflowAllowed(payload, req, ownerId, debit, undefined, fromCurrency)
    const risk = riskLimits(fromCurrency)
    const structuring = await looksLikeStructuring(payload, req, ownerId, debit, risk.largeAmount, undefined, fromCurrency)
    const cool = coolingOff(fromCurrency)
    if (debit > cool.newRecipientLimit) {
      const paidBefore = await payload.count({ collection: 'transactions', req, overrideAccess: true, where: { and: [{ account: { equals: from.id } }, { type: { equals: 'transfer-out' } }, { counterpartyAccount: { equals: to.accountNumber } }] } })
      if (paidBefore.totalDocs === 0) {
        const saved = await payload.find({ collection: 'beneficiaries', req, depth: 0, limit: 1, overrideAccess: true, where: { and: [{ owner: { equals: Number(ownerId) } }, { accountNumber: { equals: to.accountNumber } }, { removedAt: { exists: false } }, { createdAt: { less_than_equal: new Date(Date.now() - cool.hours * 3_600_000).toISOString() } }] } })
        if (!saved.docs[0]) throw new APIError(`For your protection, the first payment to a new recipient is limited to ${money(cool.newRecipientLimit, fromCurrency)}. To send more, save them as a beneficiary and wait ${cool.hours} hours, or send a smaller amount first.`, 409)
      }
    }
    // Fraud scoring (Phase 8): decided in this transaction; a stopped payment posts nothing.
    const verdict = input.fraud ? await assessOutflow(payload, req, { ownerId, accountId: from.id, amount: debit, currency: fromCurrency, available: await availableBalance(payload, req, from.id), context: { ...input.fraud, counterparty: to.accountNumber } }) : null
    if (verdict?.decision === 'block') return { blocked: verdict }
    const out = await post(payload, req, { accountId: from.id, direction: 'debit', amount: debit, type: 'transfer-out', contra, extraLines: feeLines, fx: fxEntry, groupId, reference: `TRF-${idempotencyKey}-OUT`, narrative: `Transfer to ${to.accountNumber}${fxNote}${clean ? `: ${clean}` : ''}`, counterpartyAccount: to.accountNumber, counterpartyName: maskName(toOwner?.name) })
    await post(payload, req, { accountId: to.id, direction: 'credit', amount: credit, type: 'transfer-in', contra, fx: fxEntry, groupId, reference: `TRF-${idempotencyKey}-IN`, narrative: `Transfer from ${from.accountNumber}${fxNote}${clean ? `: ${clean}` : ''}`, counterpartyAccount: from.accountNumber, counterpartyName: maskName(fromOwner?.name) })
    if (verdict) await flagForReview(payload, req, verdict, out.reference)
    if (structuring) await raiseFlag(payload, req, from.id, 'structuring', `Several transfers today just under ${money(risk.largeAmount, fromCurrency)}; latest ${money(debit, fromCurrency)} to ${to.accountNumber}`, out.reference)
    if (debit >= risk.largeAmount) await raiseFlag(payload, req, from.id, 'large-transfer', `${money(debit, fromCurrency)} sent to ${to.accountNumber}${fxNote}`, out.reference)
    if (today.docs.length + 1 >= risk.burstCount) await raiseFlag(payload, req, from.id, 'rapid-transfers', `${today.docs.length + 1} transfers sent today from ${from.accountNumber}`, out.reference)
    return { transaction: out, repeated: false, own: false, counterparty: { ownerId: idOf(to.owner), accountNumber: to.accountNumber } }
  })
  if ('blocked' in result && result.blocked) return refuseBlocked(payload, result.blocked)
  return result
}

/**
 * The approved customer rate for one direction, newest first, if it was approved within FX_RATE_MAX_AGE_HOURS, and
 * the conversion of `amount` at it. Read inside the ledger transaction so the rate used is the rate recorded.
 */
export async function fxQuoteFor(payload: Payload, req: Partial<PayloadRequest> | undefined, from: Currency, to: Currency, amount: number) {
  const since = new Date(Date.now() - rateMaxAgeHours() * 3_600_000).toISOString()
  const rate = (await payload.find({ collection: 'fx-rates', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, sort: '-decidedAt', where: { and: [{ from: { equals: from } }, { to: { equals: to } }, { status: { equals: 'approved' } }, { decidedAt: { greater_than_equal: since } }] } })).docs[0]
  if (!rate) throw new APIError(`Transfers from ${from} to ${to} are not available right now. Try again later.`, 409)
  let q
  try { q = quote({ from, to, rate: rate.rate, feeBps: rate.feeBps ?? 0, feeMinimum: rate.feeMinimum ?? 0 }, amount) } catch { throw new APIError('Enter a valid amount.', 400) }
  if (q.receiveAmount <= 0) throw new APIError('This amount is too small to convert.', 400)
  return { ...q, rateReference: rate.reference ?? String(rate.id) }
}

/** Interest credited to a savings account. The reference is unique per account and month, so a repeat run cannot pay twice. */
export async function postInterest(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; accountNumber: string; period: string; amount: number; ratePct: number }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const reference = `INT-${input.accountNumber}-${input.period}`
    const exists = await payload.count({ collection: 'transactions', req: request as PayloadRequest, overrideAccess: true, where: { reference: { equals: reference } } })
    if (exists.totalDocs) return null
    return post(payload, request, { accountId: input.accountId, direction: 'credit', amount: input.amount, type: 'interest', contra: '5100', narrative: `Interest for ${input.period} at ${input.ratePct}% a year`, groupId: randomUUID(), reference })
  })
}

/** Loan money paid into the customer's account. Called from the loan record's own hook, inside its database transaction. */
export type LoanCompletion = { id: number | string; interestRatePct: number; monthlyInstalment: number; disbursedBy: number | string }

/**
 * Pay out a loan. When `loan` is given, the loan record is saved as disbursed inside the same database transaction
 * as the payout posting, so a payout can never commit without its loan being marked paid out (or the reverse).
 * Idempotent on LOAN-<reference>: a payout that already exists is returned instead of paying again.
 */
export async function postLoanDisbursement(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; loanReference: string; totalRepayable?: number; loan?: LoanCompletion }) {
  requireBankingLive()
  // The receivable is booked at the full amount agreed; the interest part waits in unearned interest until it is earned.
  const total = input.totalRepayable ?? input.amount
  const interest = Math.max(0, total - input.amount)
  const extraLines: JournalLine[] = interest > 0 ? [{ code: '1200', side: 'debit', amount: interest }, { code: '2300', side: 'credit', amount: interest }] : []
  return inLedgerTransaction(payload, req, async request => {
    const completeLoan = async (transactionId: number | string) => {
      if (!input.loan) return
      await payload.update({ collection: 'loan-applications', id: input.loan.id, req: request as PayloadRequest, depth: 0, overrideAccess: true, context: { loanRepayment: true },
        data: { status: 'disbursed', interestRatePct: input.loan.interestRatePct, monthlyInstalment: input.loan.monthlyInstalment, totalRepayable: total, outstanding: total, disbursedBy: input.loan.disbursedBy as number, disbursedAt: new Date().toISOString(), disbursementTransaction: transactionId as number } })
    }
    const existing = await payload.find({ collection: 'transactions', req: request as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: `LOAN-${input.loanReference}` } } })
    if (existing.docs[0]) {
      const paid = existing.docs[0]
      // A payout that was (even partly) recovered by a reversal is not proof of payment.
      const recovery = await payoutRecovery(payload, request, paid.reference)
      if (recovery.full) throw new APIError(`The payout for loan ${input.loanReference} was reversed. It cannot be completed from that payout; decline the loan and record a new decision instead.`, 409)
      if (recovery.any) throw new APIError(`The payout for loan ${input.loanReference} was partly reversed (${formatMoney(recovery.recovered)} of ${formatMoney(paid.amount)}). Reverse the rest, then decline the loan.`, 409)
      if (paid.amount !== input.amount) throw new APIError(`Loan ${input.loanReference} was already paid out with a different amount. Check it before trying again.`, 409)
      const journal = await payload.find({ collection: 'journal-entries', req: request as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { transaction: { equals: paid.id } } })
      if (journal.docs[0]) {
        // The retry must carry the same terms as the receivable already booked.
        const booked = (journal.docs[0].lines ?? []).filter(l => l.code === '1200').reduce((t, l) => t + (l.debit ?? 0), 0)
        if (booked !== total) throw new APIError(`Loan ${input.loanReference} was already paid out with a total repayable of ${formatMoney(booked)}, not ${formatMoney(total)}. Use the same rate and term.`, 409)
      } else {
        // Paid out by the ledger before general-ledger cut-over, with the loan never saved as disbursed: the customer
        // credit is already inside the opening balance (against migration suspense), so book only the receivable.
        await writeJournal(payload, request, { reference: `JE-${paid.id}`, groupId: paid.groupId ?? randomUUID(), source: 'loan-disbursement-legacy', transaction: paid.id,
          narrative: `Receivable for loan ${input.loanReference}, paid out before general-ledger cut-over`,
          lines: [{ code: '1200', side: 'debit', amount: total }, { code: '1990', side: 'credit', amount: input.amount }, ...(interest > 0 ? [{ code: '2300' as GlCode, side: 'credit' as const, amount: interest }] : [])] })
      }
      await completeLoan(paid.id)
      return paid
    }
    requirePayoutsOpen() // a new payout; completing an existing one above still works while paused
    const row = await post(payload, request, { accountId: input.accountId, direction: 'credit', amount: input.amount, type: 'loan-disbursement', contra: '1200', extraLines, narrative: `Loan ${input.loanReference} paid out`, groupId: randomUUID(), reference: `LOAN-${input.loanReference}` })
    await completeLoan(row.id)
    return row
  })
}

/** What is still owed on a loan: the total agreed minus every repayment posted against it. */
export async function loanOutstanding(payload: Payload, req: Partial<PayloadRequest> | undefined, loanReference: string, totalRepayable: number) {
  let paid = 0, page = 1
  for (;;) {
    const rows = await payload.find({ collection: 'transactions', req: req as PayloadRequest, overrideAccess: true, depth: 0, limit: 200, page, where: { and: [{ type: { equals: 'loan-repayment' } }, { relatedReference: { equals: loanReference } }] } })
    for (const t of rows.docs) paid += t.amount
    if (!rows.hasNextPage) break
    page++
  }
  return Math.max(0, totalRepayable - paid)
}

/** A repayment from the customer's account. The caller's idempotency key makes a retried tap safe, and the amount is checked against what is owed under the ledger lock. */
export async function postLoanRepayment(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; loanReference: string; totalRepayable: number; idempotencyKey: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const reference = `LRP-${input.idempotencyKey}`
    const dup = await payload.count({ collection: 'transactions', req: request as PayloadRequest, overrideAccess: true, where: { reference: { equals: reference } } })
    if (dup.totalDocs) return null
    const owed = await loanOutstanding(payload, request, input.loanReference, input.totalRepayable)
    if (input.amount > owed) throw new APIError(`You owe ${formatMoney(owed)} on this loan.`, 409)
    const entry = await post(payload, request, { accountId: input.accountId, direction: 'debit', amount: input.amount, type: 'loan-repayment', contra: '1200', relatedReference: input.loanReference, narrative: `Repayment of loan ${input.loanReference}`, groupId: randomUUID(), reference })
    // The loan record moves with the repayment, in the same transaction: what is owed, and repaid once nothing is.
    const left = owed - input.amount
    const loan = (await payload.find({ collection: 'loan-applications', req: request as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: input.loanReference } } })).docs[0]
    if (loan) await payload.update({ collection: 'loan-applications', id: loan.id, req: request as PayloadRequest, depth: 0, overrideAccess: true, context: { loanRepayment: true }, data: { outstanding: left, ...(left === 0 ? { status: 'repaid' as const } : {}) } })
    return entry
  })
}


/**
 * Create the chart of accounts, then run the one-time cut-over: every account with a balance and every loan with an
 * amount still owed gets an opening journal against migration suspense (1990), so the general ledger starts equal to
 * the customer ledger. A marker journal (GL-CUTOVER) makes this run exactly once, under the ledger lock, in one
 * database transaction. Postings made after cut-over write their own journals.
 */
export async function ensureGeneralLedger(payload: Payload) {
  await inLedgerTransaction(payload, undefined, async req => {
    await ensureChart(payload, req)
    const done = await payload.count({ collection: 'journal-entries', req, overrideAccess: true, where: { reference: { equals: 'GL-CUTOVER' } } })
    if (done.totalDocs) return
    let opened = 0, page = 1
    for (;;) {
      const res = await payload.find({ collection: 'accounts', req, depth: 0, limit: 200, page, overrideAccess: true, where: { balance: { not_equals: 0 } } })
      for (const a of res.docs) {
        const bal = a.balance ?? 0
        if (bal <= 0) continue
        await writeJournal(payload, req, { reference: `OPEN-${a.accountNumber}`, groupId: 'gl-cutover', source: 'opening-balance', narrative: `Opening balance of account ${a.accountNumber} at general ledger cut-over`,
          lines: [{ code: depositAccountFor(a.type), side: 'credit', amount: bal, customerAccount: a.id }, { code: '1990', side: 'debit', amount: bal }] })
        opened++
      }
      if (!res.hasNextPage) break
      page++
    }
    page = 1
    for (;;) {
      const res = await payload.find({ collection: 'loan-applications', req, depth: 0, limit: 200, page, overrideAccess: true, where: { status: { equals: 'disbursed' } } })
      for (const l of res.docs) {
        if (!l.reference) continue
        const owed = await loanOutstanding(payload, req, l.reference, l.totalRepayable ?? 0)
        if (owed <= 0) continue
        await writeJournal(payload, req, { reference: `OPEN-LOAN-${l.reference}`, groupId: 'gl-cutover', source: 'opening-balance', narrative: `Amount owed on loan ${l.reference} at general ledger cut-over`,
          lines: [{ code: '1200', side: 'debit', amount: owed }, { code: '1990', side: 'credit', amount: owed }] })
        opened++
      }
      if (!res.hasNextPage) break
      page++
    }
    // The marker is a zero-effect journal on migration suspense so it is visible in the journal list.
    await writeJournal(payload, req, { reference: 'GL-CUTOVER', groupId: 'gl-cutover', source: 'cut-over', narrative: `General ledger cut-over: ${opened} opening journals`,
      lines: [{ code: '1990', side: 'debit', amount: 1 }, { code: '1990', side: 'credit', amount: 1 }] })
    payload.logger.info(`[gl] cut-over complete: ${opened} opening journals`)
  })
}


export type AtmCashKind = 'load' | 'unload' | 'count'
export type CashEventLine = { position: string; notes: number }
/**
 * Decide an ATM cash event, all in one database transaction: re-check that it is still pending, then either reject it,
 * or move the cash and record the decision with its audit snapshot. Each line names a cassette by its position:
 * - load: notes put into that cassette from the vault (1010 to cash in ATMs 1020, in the cassette's currency);
 *   refused beyond the cassette's capacity; unload: notes taken out of it back to the vault;
 * - count: the notes found in each cassette (every cassette must be listed); a shortage or overage in each currency
 *   goes to ATM cash differences (1960) for investigation.
 * One journal per currency moved. The ATM must be in maintenance (the host API refuses every operation then), and for
 * an unload or count every payout at that ATM must be settled first, so the recorded notes are not off by an unsettled
 * payout. A second approval of an approved event returns it unchanged: nothing is booked twice.
 */
export async function decideAtmCashEvent(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { eventId: number | string; decision: 'approved' | 'rejected'; decidedBy: number | string; note?: string | null }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const r = request as PayloadRequest
    const event = await payload.findByID({ collection: 'atm-cash-events', id: input.eventId, req: r, depth: 0, overrideAccess: true })
    if (event.status !== 'pending') {
      if (event.status === 'approved' && input.decision === 'approved') return event
      throw new APIError('This cash event has already been decided and cannot be changed.', 409)
    }
    const requester = typeof event.requestedBy === 'object' && event.requestedBy ? event.requestedBy.id : event.requestedBy
    if (String(requester) === String(input.decidedBy)) throw new APIError('A different staff member must approve this. You cannot approve your own cash event.', 403)
    const decided = { status: input.decision, decidedBy: input.decidedBy as number, decidedAt: new Date().toISOString(), decisionNote: input.note || null }
    const save = (data: Record<string, unknown>) => payload.update({ collection: 'atm-cash-events', id: event.id, req: r, depth: 0, overrideAccess: true, context: { atmCashDecision: true }, data: data as never })
    if (input.decision === 'rejected') return save(decided)

    const atmId = typeof event.atm === 'object' && event.atm ? event.atm.id : event.atm
    await requireAtmCashOnLedger(payload, r)
    const atm = await payload.findByID({ collection: 'atms', id: atmId, req: r, depth: 0, overrideAccess: true })
    if (atm.status !== 'maintenance') throw new APIError('Put the ATM in maintenance before loading, unloading or counting its cash.', 409)
    const kind = event.kind as AtmCashKind
    if (kind !== 'load') {
      const open = await payload.count({ collection: 'atm-transactions', req: r, overrideAccess: true, where: { and: [{ terminal: { equals: atmId } }, { status: { in: ['authorized', 'unconfirmed'] } }] } })
      if (open.totalDocs) throw new APIError(`Settle this ATM's ${open.totalDocs} unconfirmed payout${open.totalDocs === 1 ? '' : 's'} first (cash paid or not paid), so the recorded notes are right.`, 409)
    }
    const lines = (Array.isArray(event.lines) ? event.lines : []) as CashEventLine[]
    if (!lines.length) throw new APIError('This cash event was recorded before cassettes had positions. Reject it and record it again.', 409)
    // A count is valid only if no cash has moved at all since it was recorded: compared by revision, not by quantity,
    // because movements can cancel out (a shortage booked, then a load) and the same shortage must not be booked twice.
    if (kind === 'count' && (event.cashRevision ?? -1) !== (atm.cashRevision ?? 0)) throw new APIError('Cash in this ATM has moved since the count was recorded. Reject this count and record a fresh one.', 409)
    const before = cassettesOf(atm)
    const after = before.map(c => ({ ...c }))
    const byPosition = new Map(after.map(c => [c.position, c]))
    const moved: Partial<Record<LedgerCurrency, number>> = {}
    for (const line of lines) {
      const c = byPosition.get(line.position)
      if (!c) throw new APIError(`This ATM has no cassette at position ${line.position}.`, 400)
      if (!Number.isSafeInteger(line.notes) || line.notes < 0 || line.notes > 100_000) throw new APIError('The note count is not valid.', 400)
      if (kind === 'count') { moved[c.currency] = (moved[c.currency] ?? 0) + (line.notes - c.notes) * c.denomination * 100; c.notes = line.notes; continue }
      const sign = kind === 'load' ? 1 : -1
      const next = c.notes + sign * line.notes
      if (next < 0) throw new APIError(`Cassette ${c.position} holds only ${c.notes} notes.`, 409)
      if (kind === 'load' && c.capacity > 0 && next > c.capacity) throw new APIError(`Cassette ${c.position} holds at most ${c.capacity} notes; it would have ${next}.`, 409)
      c.notes = next
      moved[c.currency] = (moved[c.currency] ?? 0) + line.notes * c.denomination * 100
    }
    if (kind === 'count') {
      const listed = new Set(lines.map(l => l.position))
      const missing = before.filter(c => !listed.has(c.position))
      if (missing.length) throw new APIError(`Count every cassette: ${missing.map(c => c.position).join(', ')} not counted.`, 400)
    } else if (!Object.values(moved).some(v => (v ?? 0) > 0)) throw new APIError('Enter the notes moved.', 400)
    await saveCassettes(payload, r, atmId, after, atm.cashRevision)
    const refs: string[] = []
    for (const [currency, value] of Object.entries(moved) as [LedgerCurrency, number][]) {
      if (!value) continue
      const ref = `JE-${event.reference}${currency === 'ZMW' ? '' : `-${currency}`}`
      const v = Math.abs(value)
      const lines2: JournalLine[] = kind === 'load' ? [{ code: '1020', side: 'debit', amount: v }, { code: '1010', side: 'credit', amount: v }]
        : kind === 'unload' ? [{ code: '1010', side: 'debit', amount: v }, { code: '1020', side: 'credit', amount: v }]
        : value < 0 ? [{ code: '1960', side: 'debit', amount: v }, { code: '1020', side: 'credit', amount: v }] : [{ code: '1020', side: 'debit', amount: v }, { code: '1960', side: 'credit', amount: v }]
      const what = kind === 'load' ? 'loaded from the vault' : kind === 'unload' ? 'returned to the vault' : `count ${value < 0 ? 'shortage' : 'overage'}`
      await writeJournal(payload, r, { reference: ref, groupId: event.reference!, source: kind === 'count' ? 'atm-cash-count' : `atm-cash-${kind}`, narrative: `ATM ${atm.terminalId}: ${currency} cash ${what} (${event.reference})`, currency, lines: lines2 })
      refs.push(ref)
    }
    const differences = kind === 'count' ? moved : {}
    // The decision is the idempotency receipt: it commits with the cash, so a retry finds the event approved.
    return save({ ...decided, beforeCassettes: storedCassettes(before), afterCassettes: storedCassettes(after), differences, differenceNgwee: kind === 'count' ? (moved.ZMW ?? 0) : 0, journalReference: refs.join(', ') || null })
  })
}

/**
 * One-time opening for ATM cash: bring the notes already in cassettes onto the general ledger, against migration
 * suspense, so cash in ATMs (1020) equals the cassettes from now on. A marker journal makes it run once.
 */
export async function ensureAtmCashOpening(payload: Payload) {
  await inLedgerTransaction(payload, undefined, async req => {
    const done = await payload.count({ collection: 'journal-entries', req, overrideAccess: true, where: { reference: { equals: 'ATM-CASH-CUTOVER' } } })
    if (done.totalDocs) return
    let cassettes = 0, page = 1
    for (;;) {
      const res = await payload.find({ collection: 'atms', req, depth: 0, limit: 200, page, overrideAccess: true, select: { cassettes: true } as never })
      for (const a of res.docs) cassettes += valueMinor(notesIn(cassettesOf(a), 'ZMW'))
      if (!res.hasNextPage) break
      page++
    }
    const gl = (await trialBalance(payload, req)).rows.find(r => r.code === '1020')?.balance ?? 0
    const delta = cassettes - gl
    if (delta !== 0) {
      await writeJournal(payload, req, { reference: 'OPEN-ATM-CASH', groupId: 'atm-cash-cutover', source: 'opening-balance', narrative: 'Notes already in ATM cassettes brought onto the general ledger',
        lines: delta > 0 ? [{ code: '1020', side: 'debit', amount: delta }, { code: '1990', side: 'credit', amount: delta }] : [{ code: '1990', side: 'debit', amount: -delta }, { code: '1020', side: 'credit', amount: -delta }] })
    }
    await writeJournal(payload, req, { reference: 'ATM-CASH-CUTOVER', groupId: 'atm-cash-cutover', source: 'cut-over', narrative: `ATM cash cut-over: ${delta} ngwee brought on`,
      lines: [{ code: '1990', side: 'debit', amount: 1 }, { code: '1990', side: 'credit', amount: 1 }] })
    payload.logger.info(`[gl] ATM cash cut-over complete: ${delta} ngwee`)
  })
}

/**
 * Everything the ledger report shows, read in one database snapshot: trial balance, reconciliation, every ATM's
 * cassettes and each ATM's last approved count. Taken under the ledger lock, so no posting can commit between the
 * reads and make the two sides of a check come from different moments. Without ledger transactions (an unsupported
 * database, where postings are refused anyway) the reads run unlocked.
 */
export async function ledgerReport(payload: Payload) {
  const read = async (req: Partial<PayloadRequest>) => {
    const r = req as PayloadRequest
    const [tb, tbZar, rec] = [await trialBalance(payload, r, 'ZMW'), await trialBalance(payload, r, 'ZAR'), await reconcile(payload, r)]
    // Foreign banknote books (cash only), shown when they have any activity.
    const foreign = [] as Awaited<ReturnType<typeof trialBalance>>[]
    for (const c of CASH_ONLY) foreign.push(await trialBalance(payload, r, c))
    const atms: { id: number | string; terminalId: string; displayName?: string | null; status?: string | null; cassettes?: unknown; lastCount?: { at?: string | null; difference: number } }[] = []
    for (let page = 1; ; page++) {
      const res = await payload.find({ collection: 'atms', req: r, depth: 0, limit: 200, page, overrideAccess: true, sort: 'terminalId', select: { terminalId: true, displayName: true, status: true, cassettes: true } as never })
      atms.push(...res.docs)
      if (!res.hasNextPage) break
    }
    for (const a of atms) {
      const last = (await payload.find({ collection: 'atm-cash-events', req: r, depth: 0, limit: 1, overrideAccess: true, sort: '-decidedAt', select: { decidedAt: true, differenceNgwee: true }, where: { and: [{ atm: { equals: a.id } }, { kind: { equals: 'count' } }, { status: { equals: 'approved' } }] } })).docs[0]
      if (last) a.lastCount = { at: last.decidedAt, difference: last.differenceNgwee ?? 0 }
    }
    const pendingCashEvents = (await payload.count({ collection: 'atm-cash-events', req: r, overrideAccess: true, where: { status: { equals: 'pending' } } })).totalDocs
    return { tb, tbZar, foreign, rec, atms, pendingCashEvents }
  }
  return ledgerTransactionsReady(payload) ? inLedgerTransaction(payload, undefined, read) : read({})
}

/**
 * Record an ATM heartbeat, and bring a commissioning, offline or degraded terminal online. The status is decided from a
 * fresh read under the ledger lock, so a heartbeat never overrides maintenance that staff set a moment earlier (staff
 * may be loading or counting cash). Without ledger transactions the heartbeat is recorded without changing status.
 */
export async function recordHeartbeat(payload: Payload, atmId: number | string, version?: string) {
  const write = async (req: Partial<PayloadRequest>, promote: boolean) => {
    const atm = promote ? await payload.findByID({ collection: 'atms', id: atmId, req: req as PayloadRequest, depth: 0, overrideAccess: true }) : null
    const online = atm && ['commissioning', 'offline', 'degraded'].includes(atm.status ?? '')
    await payload.update({ collection: 'atms', id: atmId, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { lastHeartbeatAt: new Date().toISOString(), ...(online ? { status: 'online' as const } : {}), ...(version ? { applicationVersion: version } : {}) } })
  }
  return ledgerTransactionsReady(payload) ? inLedgerTransaction(payload, undefined, req => write(req, true)) : write({}, false)
}


// ---- Holds: funds reserved until a card payment is captured, released or expires ----

/** Funds reserved on an account by active, unexpired holds, in ngwee. */
export async function heldAmount(payload: Payload, req: Partial<PayloadRequest> | undefined, accountId: number | string) {
  return sumHolds(payload, accountId, { req: req as PayloadRequest, overrideAccess: true })
}

/** Funds held on an account, read on behalf of a signed-in customer (collection access applies: own holds only). */
export async function heldAmountFor(payload: Payload, user: unknown, accountId: number | string) {
  return sumHolds(payload, accountId, { user: user as never, overrideAccess: false })
}

async function sumHolds(payload: Payload, accountId: number | string, access: { req?: PayloadRequest; user?: never; overrideAccess: boolean }) {
  // One cut-off for the whole scan: a hold expiring mid-scan must not shift the pages and hide a live hold. A hold that
  // expires during the scan is still counted, which errs on the side of keeping funds reserved.
  const cutoff = new Date().toISOString()
  let total = 0
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'holds', ...access, depth: 0, limit: 200, page, sort: 'id', select: { amount: true }, where: { and: [{ account: { equals: accountId } }, { status: { equals: 'active' } }, { expiresAt: { greater_than: cutoff } }] } })
    for (const h of res.docs) total += h.amount ?? 0
    if (!res.hasNextPage) break
  }
  return total
}

/** Balance minus funds held: what the customer can spend now. */
export async function availableBalance(payload: Payload, req: Partial<PayloadRequest> | undefined, accountId: number | string) {
  const account = await payload.findByID({ collection: 'accounts', id: accountId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  return (account.balance ?? 0) - await heldAmount(payload, req, accountId)
}

/**
 * Reserve funds. Call only inside a ledger transaction (inLedgerTransaction), so the availability check and the hold
 * are atomic with every posting. Refuses when the account is not active or the funds are not available.
 */
export async function placeHold(payload: Payload, req: Partial<PayloadRequest>, input: { accountId: number | string; amount: number; sourceReference: string; expiresAt: Date; source?: 'card' | 'withdrawal' | 'bill-payment' | 'cash-send' }) {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new APIError('Enter a valid amount.', 400)
  const account = await payload.findByID({ collection: 'accounts', id: input.accountId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  if (account.status !== 'active') throw new APIError('This account is not active.', 409)
  // Card payments and Cash Send are kwacha only: refuse the reservation, so nothing is held that could never be paid.
  if ((await accountRestrictions(payload, req, account.id)).noDebits) throw new APIError('Payments out of this account are restricted. Please contact us.', 409)
  if ((input.source === 'card' || input.source === 'cash-send') && currencyOf(account.currency) !== 'ZMW') throw new APIError('This service is available for kwacha accounts only.', 409)
  if (account.lockedUntil && new Date(account.lockedUntil) > new Date()) throw new APIError('This account is locked.', 409)
  const available = (account.balance ?? 0) - await heldAmount(payload, req, account.id)
  if (input.amount > available) throw new APIError('Insufficient funds.', 409)
  const owner = typeof account.owner === 'object' ? account.owner.id : account.owner
  return payload.create({ collection: 'holds', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: {
    reference: `HLD-${randomUUID()}`, account: account.id, owner, amount: input.amount, source: input.source ?? 'card', sourceReference: input.sourceReference, status: 'active', expiresAt: input.expiresAt.toISOString(),
  } })
}

/** Release an active hold without spending it. Call only inside a ledger transaction. Releasing a closed hold is a no-op. */
export async function releaseHold(payload: Payload, req: Partial<PayloadRequest>, holdId: number | string) {
  const hold = await payload.findByID({ collection: 'holds', id: holdId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  if (hold.status !== 'active') return hold
  const expired = new Date(hold.expiresAt) <= new Date()
  return payload.update({ collection: 'holds', id: hold.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { status: expired ? 'expired' : 'released', closedAt: new Date().toISOString() } })
}

/**
 * Post a payment gateway entry: money received for a customer (credit), or a payout the provider returned (reversal,
 * crediting the customer back). The contra is the rail's account (settlement bank 1030 or mobile money 1040). Call
 * only inside a ledger transaction: the gateway code (src/lib/payment-gateway.ts) owns that.
 */
export async function postGatewayEntry(payload: Payload, req: Partial<PayloadRequest>, input: { kind: 'credit' | 'return'; accountId: number | string; amount: number; contra: GlCode; reference: string; relatedReference?: string; narrative: string; extraLines?: JournalLine[] }) {
  if (input.contra !== '1030' && input.contra !== '1040') throw new APIError('A gateway entry posts against the settlement bank or mobile money account only.', 500)
  return post(payload, req, { extraLines: input.extraLines,
    accountId: input.accountId, direction: 'credit', amount: input.amount, type: input.kind === 'credit' ? 'deposit' : 'reversal', contra: input.contra, allowApproved: input.kind === 'credit',
    relatedReference: input.relatedReference, narrative: input.narrative.slice(0, 200), groupId: randomUUID(), reference: input.reference,
  })
}

/**
 * Post a counter cash deposit or withdrawal against cash in teller drawers (1011). Call only inside a ledger
 * transaction: the teller code (src/lib/teller.ts) owns that, and moves the drawer's cash in the same transaction.
 */
export async function postTellerEntry(payload: Payload, req: Partial<PayloadRequest>, input: { kind: 'deposit' | 'withdrawal'; accountId: number | string; amount: number; reference: string; narrative: string }) {
  return post(payload, req, {
    accountId: input.accountId, direction: input.kind === 'deposit' ? 'credit' : 'debit', amount: input.amount, type: input.kind, contra: '1011', allowApproved: input.kind === 'deposit',
    narrative: input.narrative.slice(0, 200), groupId: randomUUID(), reference: input.reference,
  })
}

/**
 * Post a card purchase capture (debit, spending its hold) or a card refund (credit), against card scheme settlement
 * payable (2400). Call only inside a ledger transaction: the card processing code (src/lib/card-auth.ts) owns that.
 */
export async function postCardEntry(payload: Payload, req: Partial<PayloadRequest>, input: { kind: 'card-purchase' | 'card-refund'; accountId: number | string; amount: number; holdId?: number | string; networkReference: string; merchantName: string }) {
  const purchase = input.kind === 'card-purchase'
  if (purchase && input.holdId === undefined) throw new APIError('A card purchase must capture its authorisation hold.', 500)
  return post(payload, req, {
    accountId: input.accountId, direction: purchase ? 'debit' : 'credit', amount: input.amount, type: input.kind, contra: '2400',
    captureHold: purchase ? input.holdId : undefined, allowApproved: false,
    narrative: `${purchase ? 'Card payment' : 'Card refund'}: ${input.merchantName}`.slice(0, 200), groupId: randomUUID(), reference: `CRD-${input.networkReference}`,
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Cash at an ATM from a quote (multi-currency withdrawal engine, src/lib/atm-cash.ts).
// ---------------------------------------------------------------------------------------------------------------------
type QuoteDoc = { id: number | string; reference: string; status: string; expiresAt: string; terminal: unknown; account: unknown; cashCurrency: string; accountCurrency: string; cashAmount: number; notes: unknown; cost: number; fxFee: number; atmFee: number; debitAmount: number; converted?: boolean | null }
const idOfRel = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))

/**
 * The customer's side and the bank's side of cash from a quote, as journal lines (for the payout, or mirrored for a
 * reversal). Same currency: the account against ATM cash (1020), the ATM fee to fee income (4100). Converted: the
 * account against the foreign exchange position (1970) in the account currency, fees to FX income (4300) and fee
 * income (4100); then a second journal in the banknote currency, position (1970) against ATM cash (1020).
 */
function quoteLines(q: QuoteDoc, payout: boolean) {
  const out = payout ? 'credit' : 'debit', back = payout ? 'debit' : 'credit'
  const fees = q.fxFee + q.atmFee
  const extra: JournalLine[] = q.converted
    ? [...(fees ? [{ code: '1970' as GlCode, side: back, amount: fees } as JournalLine] : []), ...(q.fxFee ? [{ code: '4300' as GlCode, side: out, amount: q.fxFee } as JournalLine] : []), ...(q.atmFee ? [{ code: '4100' as GlCode, side: out, amount: q.atmFee } as JournalLine] : [])]
    : q.atmFee ? [{ code: '1020', side: back, amount: q.atmFee }, { code: '4100', side: out, amount: q.atmFee }] : []
  const cashLines: JournalLine[] = [{ code: '1970', side: back, amount: q.cashAmount }, { code: '1020', side: out, amount: q.cashAmount }]
  return { contra: (q.converted ? '1970' : '1020') as GlCode, extra, cashLines }
}

/**
 * Pay cash from a quote: in one database transaction, use the quote once (refused if used, expired, or for another
 * account or machine), apply the customer's compliance position, take the total from the account, take the notes from
 * the cassettes, write the journals, and record the ATM transaction (authorised until the machine confirms).
 */
export async function postAtmCashWithdrawal(payload: Payload, input: { quoteReference: string; accountId: number | string; atmId: number | string; reference: string; ownerId: number | string; record: (entry: Awaited<ReturnType<typeof post>>, quote: QuoteDoc, req: Partial<PayloadRequest>) => Promise<unknown> }) {
  requireBankingLive()
  requirePayoutsOpen()
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const q = (await payload.find({ collection: 'atm-quotes', req: r, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: input.quoteReference } } })).docs[0] as unknown as QuoteDoc | undefined
    if (!q || String(idOfRel(q.account)) !== String(input.accountId) || String(idOfRel(q.terminal)) !== String(input.atmId)) throw new APIError('This quote is not valid. Please start again.', 409)
    if (q.status !== 'open') throw new APIError('This quote has already been used.', 409)
    if (Date.parse(q.expiresAt) <= Date.now()) throw new APIError('This quote has expired. Get a new quote: the rate may have changed.', 409)
    await payload.update({ collection: 'atm-quotes', id: q.id, req: r, depth: 0, overrideAccess: true, data: { status: 'used', transaction: input.reference } as never })
    await payoutAllowed(payload, r, input.accountId, q.debitAmount, undefined)
    const notes = notesFromJournal(q.notes)
    if (valueMinor(notes) !== q.cashAmount) throw new APIError('The notes do not add up to the amount.', 500)
    const { contra, extra, cashLines } = quoteLines(q, true)
    const cashCurrency = q.cashCurrency as LedgerCurrency
    const entry = await post(payload, req, {
      accountId: input.accountId, direction: 'debit', amount: q.debitAmount, type: 'withdrawal', contra, extraLines: extra,
      cassette: q.converted ? undefined : { atmId: input.atmId, notes, direction: 'remove', atMachine: true, currency: cashCurrency },
      narrative: `ATM cash ${formatLedgerAmount(q.cashAmount, cashCurrency)} (quote ${q.reference})`, groupId: randomUUID(), reference: `WDR-${input.reference}`,
    })
    if (q.converted) {
      // The banknote side, in the banknote currency: the notes leave the cassettes with the position movement.
      await applyCassette(payload, req, { atmId: input.atmId, notes, direction: 'remove', atMachine: true, currency: cashCurrency })
      await writeJournal(payload, req, { reference: `WDR-${input.reference}-${cashCurrency}`, groupId: `atm-${input.reference}`, source: 'atm-cash', narrative: `ATM cash ${formatLedgerAmount(q.cashAmount, cashCurrency)} sold (quote ${q.reference})`, currency: cashCurrency, lines: cashLines })
    }
    await input.record(entry, q, req)
    return { entry, quote: q }
  })
}

/**
 * The machine did not pay out (it reported so, or staff found the cash still there): return everything taken (the cost
 * and both fees) and put the notes back, once. Decided from the ATM transaction read inside this transaction: one that
 * is already completed (cash paid) or reversed is left alone.
 */
export async function reverseAtmCashWithdrawal(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { transactionId: number | string; reason: string; resolution?: Record<string, unknown>; onlyUnconfirmed?: boolean }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const r = request as PayloadRequest
    const tx = await payload.findByID({ collection: 'atm-transactions', id: input.transactionId, req: r, depth: 0, overrideAccess: true })
    if (tx.status === 'completed') throw new APIError('This payout was already settled as paid. Nothing was refunded.', 409)
    if (tx.status !== 'authorized' && tx.status !== 'unconfirmed') throw new APIError('This payout was already settled.', 409)
    if (input.onlyUnconfirmed && tx.status !== 'unconfirmed') throw new APIError('This payout was settled meanwhile. Reload it before deciding.', 409)
    const q = (await payload.find({ collection: 'atm-quotes', req: r, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: tx.quote } } })).docs[0] as unknown as QuoteDoc | undefined
    if (!q) throw new APIError('The quote for this payout is missing. Settle it by adjustment and an ATM cash count.', 409)
    const atmId = idOfRel(tx.terminal), accountId = idOfRel(tx.account)
    const notes = notesFromJournal(q.notes)
    const { contra, extra, cashLines } = quoteLines(q, false)
    const cashCurrency = q.cashCurrency as LedgerCurrency
    const entry = await post(payload, request, {
      accountId, direction: 'credit', amount: q.debitAmount, type: 'reversal', relatedReference: tx.ledgerReference ?? undefined, contra, extraLines: extra,
      cassette: q.converted ? undefined : { atmId, notes, direction: 'add', currency: cashCurrency },
      narrative: `${input.reason} (${tx.reference})`.slice(0, 200), groupId: randomUUID(), reference: `REV-${tx.reference}`,
    })
    if (q.converted) {
      await applyCassette(payload, request, { atmId, notes, direction: 'add', currency: cashCurrency })
      await writeJournal(payload, request, { reference: `REV-${tx.reference}-${cashCurrency}`, groupId: `atm-${tx.reference}`, source: 'atm-cash', narrative: `ATM cash ${formatLedgerAmount(q.cashAmount, cashCurrency)} not paid out (${tx.reference})`, currency: cashCurrency, lines: cashLines })
    }
    await payload.update({ collection: 'atm-transactions', id: tx.id, req: r, depth: 0, overrideAccess: true, context: { atmSettlement: true }, data: { status: 'reversed', ...(input.resolution ?? {}) } as never })
    return entry
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// Treasury transfers (src/lib/treasury.ts): moves between the bank's own accounts and exchange deals, maker-checker.
// ---------------------------------------------------------------------------------------------------------------------
/** A general ledger account's balance in one currency, on its natural side. */
export async function glBalance(payload: Payload, req: Partial<PayloadRequest> | undefined, code: GlCode, currency: LedgerCurrency): Promise<number> {
  let total = 0, page = 1
  for (;;) {
    const res = await payload.find({ collection: 'journal-entries', req, depth: 0, limit: 500, page, overrideAccess: true, select: { lines: true }, where: { and: [{ currency: { equals: currency } }, { 'lines.code': { equals: code } }] } })
    for (const j of res.docs) for (const l of j.lines ?? []) if (l.code === code) total += (l.debit ?? 0) - (l.credit ?? 0)
    if (!res.hasNextPage) break
    page++
  }
  const t = CHART[code].type
  return t === 'asset' || t === 'expense' ? total : -total
}

/**
 * Approve (post) or reject a treasury transfer, once, by someone other than the person who recorded it. Approval posts
 * the journals in the same database transaction as the decision, after checking that each account drawn down has the
 * money (an asset account cannot go below zero; the card scheme cannot be paid more than is owed).
 */
export async function decideTreasuryTransfer(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { id: number | string; decision: 'approved' | 'rejected'; decidedBy: number | string; note?: string | null }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const r = request as PayloadRequest
    const t = await payload.findByID({ collection: 'treasury-transfers', id: input.id, req: r, depth: 0, overrideAccess: true })
    if (t.status !== 'pending') throw new APIError('This treasury transfer has already been decided and cannot be changed.', 409)
    const maker = typeof t.requestedBy === 'object' && t.requestedBy ? t.requestedBy.id : t.requestedBy
    if (String(maker) === String(input.decidedBy)) throw new APIError('A different staff member must approve this. You cannot approve your own treasury transfer.', 403)
    const decided = { status: input.decision === 'approved' ? 'posted' : 'rejected', decidedBy: input.decidedBy as number, decidedAt: new Date().toISOString(), decisionNote: input.note || null }
    const save = (data: Record<string, unknown>) => payload.update({ collection: 'treasury-transfers', id: t.id, req: r, depth: 0, overrideAccess: true, context: { treasuryDecision: true }, data: data as never })
    if (input.decision === 'rejected') return save(decided)
    requirePayoutsOpen()
    const request_ = t as unknown as TreasuryRequest
    for (const d of drawdowns(request_)) {
      const have = await glBalance(payload, r, d.code, d.currency)
      if (have < d.amount) throw new APIError(`Not enough on ${d.code} ${CHART[d.code].name} (${formatLedgerAmount(have, d.currency)}) for ${formatLedgerAmount(d.amount, d.currency)}.`, 409)
    }
    const journals = treasuryJournals(request_)
    const refs: string[] = []
    for (const [i, j] of journals.entries()) {
      const reference = journals.length > 1 ? `JE-${t.reference}-${j.currency}` : `JE-${t.reference}`
      await writeJournal(payload, r, { reference, groupId: `treasury-${t.reference}`, source: 'treasury', narrative: `${TREASURY_KINDS[request_.kind].label} (${t.reference})${journals.length > 1 ? ` leg ${i + 1}` : ''}`.slice(0, 200), currency: j.currency, lines: j.lines })
      refs.push(reference)
    }
    return save({ ...decided, journalReference: refs.join(',') })
  })
}
