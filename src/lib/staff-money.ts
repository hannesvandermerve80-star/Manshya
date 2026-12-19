import { APIError, type Payload, type PayloadRequest } from 'payload'
import { randomUUID } from 'node:crypto'
import { availableBalance, inLedgerTransaction, payoutRecovery, placeHold, postAdjustment, postDeposit, postLoanDisbursement, postWithdrawal, raiseFlag, releaseHold, riskLimits, type CassetteChange } from './ledger'
import { looksLikeStructuring, requireOutflowAllowed } from './compliance'
import { assessOutflow, flagForReview, refuseBlocked, type FraudContext } from './fraud'
import { checkPin, hashPin } from './pin-hash'
import { emailAlert } from './alerts'
import { sendPush } from './push'
import { cashCodeMatches, cashOutLimitNgwee, cashSendHours, hashCashCode, isCashCodeFormat, MAX_CASH_PIN_FAILS, newCashCode, withdrawalPinProblem } from './cash-code'
import { formatMoney } from './money'
import { notifyEmail } from './notify'
import type { Staff } from './staff-decisions'
import { loanInstalment, loanInstalmentEarlier, loanInstalmentFloat } from './loans'

/**
 * Staff workflows that move money, each in one ledger transaction: the checks, the posting and the record (deposit,
 * adjustment, loan, cash code) commit together, or nothing does. Emails go out only after the transaction commits.
 * The collections refuse these changes from any other path (admin panel, REST API, server code without the
 * `staffDecision` context), so a failed save can never leave money moved without its record, or a record without
 * its money.
 */

const role = (s: Staff) => s.role ?? null
const is = (s: Staff, ...roles: string[]) => role(s) === 'super-admin' || roles.includes(String(role(s)))
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string | null | undefined)) ?? null
const decided = { staffDecision: true }
const kwachaToNgwee = (v: unknown) => { const n = Math.round(Number(v) * 100); return Number.isSafeInteger(n) && n > 0 ? n : null }
type NoticeKind = 'money' | 'account'
/** Alerts that may only go out once the decision has committed: push and email, from data captured inside it. */
type After = { push: [number, NoticeKind][]; email: (() => Promise<unknown>)[] }
const after = (): After => ({ push: [], email: [] })
/**
 * The in-app notice is written in the decision's own transaction and is not caught: if it cannot be saved, the
 * decision rolls back with it. Push and email are queued for after the commit.
 */
async function noticeInTransaction(payload: Payload, req: Partial<PayloadRequest>, queue: After, owner: number, title: string, body: string, kind: NoticeKind) {
  await payload.create({ collection: 'notifications', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { owner, title, body, kind } })
  queue.push.push([owner, kind])
  queue.email.push(() => emailAlert(payload, owner, title, body))
}
/** Best effort, after commit: nothing here can make a committed decision look failed. */
function sendAfterCommit(payload: Payload, queue: After) {
  for (const [owner, kind] of queue.push) void Promise.resolve().then(() => sendPush(payload, owner, kind)).catch(() => {})
  for (const send of queue.email) void Promise.resolve().then(send).catch(() => {})
}
const ownerOf = async (payload: Payload, req: Partial<PayloadRequest> | undefined, accountId: number | string) => {
  const account = await payload.findByID({ collection: 'accounts', id: accountId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  return { account, owner: idOf(account.owner) as number }
}

// ---- Deposits ----

/**
 * Money received (bank transfer, mobile money, cash, cheque), confirmed by a teller or operations, as before this
 * workflow moved here. Each external reference credits once.
 */
export async function recordDeposit(payload: Payload, staff: Staff, input: { accountId: number | string; amountKwacha: unknown; method: string; externalReference: string; receivedAt?: string; note?: string }) {
  if (!is(staff, 'teller', 'operations')) throw new APIError('Only tellers and operations record deposits.', 403)
  const amount = kwachaToNgwee(input.amountKwacha)
  if (!amount) throw new APIError('Enter the amount received in kwacha.', 400)
  if (!['bank-transfer', 'mobile-money', 'cash', 'cheque'].includes(input.method)) throw new APIError('Choose how the money was received.', 400)
  const externalReference = String(input.externalReference ?? '').trim()
  // Any reference the provider or receipt gives, exactly as given (as before), up to an input bound.
  if (!externalReference) throw new APIError('Enter the bank, mobile money or receipt reference.', 400)
  if (externalReference.length > 1000) throw new APIError('That reference is too long. Copy it exactly from the receipt.', 400)
  // When the money arrived, as evidence on the record: a real calendar date (YYYY-MM-DD), not after today in Lusaka.
  const receivedAt = input.receivedAt ? receiptDate(input.receivedAt) : null
  const queue = after()
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const duplicate = await payload.count({ collection: 'transactions', req: req as PayloadRequest, overrideAccess: true, where: { reference: { equals: `DEP-${externalReference}` } } })
    if (duplicate.totalDocs) throw new APIError('A deposit with this reference has already been credited.', 409)
    const entry = await postDeposit(payload, req, { accountId: input.accountId, amount, method: input.method, externalReference })
    const account = await payload.findByID({ collection: 'accounts', id: input.accountId, req: req as PayloadRequest, depth: 1, overrideAccess: true })
    const email = typeof account.owner === 'object' && account.owner ? account.owner.email : null
    if (email) queue.email.push(() => notifyEmail(email, 'Manshya: deposit received', `We received ${formatMoney(amount)} into account ${account.accountNumber}. Sign in to see your balance.`))
    return payload.create({ collection: 'deposits', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: {
      account: input.accountId as number, amountKwacha: amount / 100, method: input.method as 'cheque', externalReference, receivedAt: receivedAt ?? undefined, note: input.note?.slice(0, 500), transaction: entry.id, createdBy: staff.id as number,
    } })
  })
  sendAfterCommit(payload, queue)
  return result
}

const lusakaToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lusaka', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
/** A receipt date: exactly YYYY-MM-DD, a date that exists (no 30 February), and not after today's date in Lusaka. */
export function receiptDate(value: string, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value).trim())
  const day = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null
  if (!m || !day || day.getUTCFullYear() !== Number(m[1]) || day.getUTCMonth() !== Number(m[2]) - 1 || day.getUTCDate() !== Number(m[3])) throw new APIError('Enter the date the money was received as YYYY-MM-DD.', 400)
  if (m[0] > lusakaToday(now)) throw new APIError('The date received cannot be after today.', 400)
  return day.toISOString()
}

// ---- Adjustments ----

/**
 * A fee, refund, reversal or correction. Credits post at once; debits wait for a different operations user to approve
 * (staff can never debit a customer on their own).
 */
export async function createAdjustment(payload: Payload, staff: Staff, input: { accountId: number | string; kind: string; direction?: string; amountKwacha: unknown; reason: string; relatedReference?: string }) {
  if (!is(staff, 'operations')) throw new APIError('Only operations staff post adjustments.', 403)
  if (!['fee', 'refund', 'reversal', 'adjustment'].includes(input.kind)) throw new APIError('Choose the kind of adjustment.', 400)
  const amount = kwachaToNgwee(input.amountKwacha)
  if (!amount) throw new APIError('Enter the amount in kwacha.', 400)
  const direction = input.kind === 'fee' ? 'debit' : input.kind === 'refund' ? 'credit' : input.direction
  if (direction !== 'credit' && direction !== 'debit') throw new APIError('Choose whether this credits or debits the account.', 400)
  const reason = String(input.reason ?? '').trim()
  if (reason.length < 3 || reason.length > 200) throw new APIError('Give a reason the customer will see (up to 200 characters).', 400)
  // The reference names the exact posting to correct: never shortened, refused when too long.
  const relatedReference = input.relatedReference ? String(input.relatedReference).trim() : undefined
  if (relatedReference && relatedReference.length > 1100) /* a posting reference: a prefix such as DEP- plus a receipt reference of up to 1,000 */ throw new APIError('That transaction reference is too long. Copy it exactly from the transaction.', 400)
  if (input.kind === 'reversal' && !relatedReference) throw new APIError('Enter the reference of the transaction you are reversing.', 400)
  const base = { account: input.accountId as number, kind: input.kind as 'fee', direction: direction as 'credit', amountKwacha: amount / 100, reason, relatedReference, createdBy: staff.id as number }
  const queue = after()
  const result = await inLedgerTransaction(payload, undefined, async req => {
    if (direction === 'debit') return payload.create({ collection: 'adjustments', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { ...base, status: 'pending-approval' } })
    const entry = await postAdjustment(payload, req, { accountId: input.accountId, kind: input.kind as 'fee', direction, amount, reason, relatedReference })
    const doc = await payload.create({ collection: 'adjustments', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { ...base, status: 'posted', transaction: entry.id as number } })
    await adjustmentNotice(payload, req, queue, doc)
    return doc
  })
  sendAfterCommit(payload, queue)
  return result
}

/** A different operations user approves (posts) or rejects a pending debit, once. */
export async function decideAdjustment(payload: Payload, staff: Staff, input: { id: number | string; decision: 'approve' | 'reject'; note?: string }) {
  if (!is(staff, 'operations')) throw new APIError('Only operations staff approve debits.', 403)
  const queue = after()
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const doc = await payload.findByID({ collection: 'adjustments', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (doc.status !== 'pending-approval') throw new APIError('This adjustment has already been decided and cannot be changed.', 409)
    if (String(idOf(doc.createdBy)) === String(staff.id)) throw new APIError('A different staff member must approve this debit. You cannot approve your own entry.', 403)
    const decidedFields = { approvedBy: staff.id as number, decidedAt: new Date().toISOString() }
    if (input.decision === 'reject') {
      const note = String(input.note ?? '').trim()
      if (!note) throw new APIError('Say why you are rejecting this debit.', 400)
      if (note.length > 200) throw new APIError('Keep the note to 200 characters.', 400)
      return payload.update({ collection: 'adjustments', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { ...decidedFields, status: 'rejected', decisionNote: note } })
    }
    // The amount, account and kind are the ones recorded: an approver can never change them.
    const entry = await postAdjustment(payload, req, { accountId: idOf(doc.account)!, kind: doc.kind as 'fee', direction: 'debit', amount: Math.round(Number(doc.amountKwacha) * 100), reason: String(doc.reason).trim(), relatedReference: doc.relatedReference ? String(doc.relatedReference).trim() : undefined })
    const posted = await payload.update({ collection: 'adjustments', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { ...decidedFields, status: 'posted', transaction: entry.id as number } })
    await adjustmentNotice(payload, req, queue, posted)
    return posted
  })
  sendAfterCommit(payload, queue)
  return result
}

async function adjustmentNotice(payload: Payload, req: Partial<PayloadRequest>, queue: After, doc: { account: unknown; kind: string; direction?: string | null; amountKwacha: number; reason: string }) {
  const { account, owner } = await ownerOf(payload, req, idOf(doc.account)!)
  const title = doc.kind === 'fee' ? 'Bank charge' : doc.kind === 'refund' ? 'Refund received' : 'Account adjustment'
  const body = `${formatMoney(Math.round(doc.amountKwacha * 100))} ${doc.direction === 'credit' ? 'credited to' : 'debited from'} account ${account.accountNumber}. ${doc.reason}`
  await noticeInTransaction(payload, req, queue, owner, title, body, 'money')
}

// ---- Loans ----

export type LoanDecision = 'review' | 'approve' | 'decline' | 'disburse'

/**
 * Loan decisions: review, approve or decline (with a note to the customer), and pay out by a different operations
 * user (with the agreed rate and the signed agreement on file). An approved loan is declined only after its payout was
 * reversed in full. The payout and the loan's disbursed state commit together.
 */
export async function decideLoan(payload: Payload, staff: Staff, input: { id: number | string; decision: LoanDecision; note?: string; interestRatePct?: unknown; agreementSigned?: boolean }) {
  if (input.decision === 'disburse' ? !is(staff, 'operations') : !is(staff, 'operations', 'compliance')) throw new APIError(input.decision === 'disburse' ? 'Only operations staff can pay out a loan.' : 'Only operations or compliance staff decide loans.', 403)
  const queue = after()
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const loan = await payload.findByID({ collection: 'loan-applications', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (['declined', 'disbursed', 'repaid'].includes(String(loan.status))) throw new APIError('This application is closed.', 409)
    const save = (data: Record<string, unknown>) => payload.update({ collection: 'loan-applications', id: loan.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: data as never })
    const update = async (data: Record<string, unknown>) => { const doc = await save(data); await loanNotice(payload, req, queue, doc); return doc }
    const note = String(input.note ?? '').trim()
    if (note.length > 500) throw new APIError('Keep the note to 500 characters.', 400)
    if (input.decision === 'review') {
      if (loan.status !== 'submitted') throw new APIError('Only a submitted application can be put in review.', 409)
      return update({ status: 'in-review' })
    }
    if (input.decision === 'decline' && loan.status === 'approved') {
      // Only a verified, full recovery of this loan's own payout, on the same account, allows a new decision.
      const recovery = await payoutRecovery(payload, req, `LOAN-${loan.reference}`)
      if (!recovery.payout || !recovery.full) throw new APIError(recovery.payout ? `This loan's payout is not fully reversed (${(recovery.recovered / 100).toFixed(2)} of ${(recovery.payout.amount / 100).toFixed(2)} recovered). Reverse the rest first.` : 'This loan is approved. Pay it out, or reverse its payout in full before declining it.', 409)
      if (!note || note === String(loan.staffNote ?? '').trim()) throw new APIError('Add a new note explaining why the loan is declined after its payout was reversed.', 400)
      return update({ status: 'declined', staffNote: note, decidedBy: staff.id, decidedAt: new Date().toISOString() })
    }
    if (input.decision === 'approve' || input.decision === 'decline') {
      if (loan.status === 'approved') throw new APIError('This application has already been decided. Approved loans can only be paid out.', 409)
      if (!note) throw new APIError('Add a note for the customer explaining the decision, including next steps.', 400)
      return update({ status: input.decision === 'approve' ? 'approved' : 'declined', staffNote: note, decidedBy: staff.id, decidedAt: new Date().toISOString() })
    }
    // Pay out.
    if (loan.status !== 'approved') throw new APIError('Approve the application first. A different staff member then pays it out.', 409)
    const decider = idOf(loan.decidedBy)
    if (!decider || String(decider) === String(staff.id)) throw new APIError('A different staff member must pay out this loan. You approved it, so you cannot also pay it out.', 403)
    const rawRate = input.interestRatePct ?? loan.interestRatePct
    const rate = rawRate === null || rawRate === undefined || rawRate === '' ? NaN : Number(rawRate)
    if (!Number.isFinite(rate) || rate < 0 || rate > 60) throw new APIError('Enter the yearly interest rate (0 to 60) before paying out.', 400)
    const signed = input.agreementSigned ?? loan.agreementSigned
    if (!signed) throw new APIError('Confirm the signed loan agreement is on file before paying out.', 400)
    const principal = Number(loan.amount), n = Number(loan.termMonths)
    // Annuity instalment (src/lib/loans.ts, checked against independent results in tests/golden).
    let instalment = loanInstalment(principal, n, rate)
    // Completing a payout that already committed (loan still approved): it may have been booked with an earlier
    // floating-point formula, which can differ by a ngwee. Keep the terms actually booked when they match one exactly.
    const older = [loanInstalmentFloat(principal, n, rate), loanInstalmentEarlier(principal, n, rate)].filter(x => x !== instalment)
    if (older.length) {
      const paid = (await payload.find({ collection: 'transactions', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: `LOAN-${loan.reference}` } } })).docs[0]
      const journal = paid ? (await payload.find({ collection: 'journal-entries', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { transaction: { equals: paid.id } } })).docs[0] : undefined
      const booked = (journal?.lines ?? []).filter(l => l.code === '1200').reduce((t, l) => t + (l.debit ?? 0), 0)
      const match = journal ? older.find(x => booked === x * n) : undefined
      if (match !== undefined) instalment = match
    }
    if (!Number.isFinite(instalment) || instalment * n < principal) throw new APIError('These terms do not repay the amount lent. Check the rate and the term.', 400)
    await save({ agreementSigned: true, interestRatePct: rate })
    await postLoanDisbursement(payload, req, { accountId: idOf(loan.account)!, amount: principal, loanReference: loan.reference!, totalRepayable: instalment * n, loan: { id: loan.id, interestRatePct: rate, monthlyInstalment: instalment, disbursedBy: staff.id } })
    const done = await payload.findByID({ collection: 'loan-applications', id: loan.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    await loanNotice(payload, req, queue, done)
    return done
  })
  sendAfterCommit(payload, queue)
  return result
}

type LoanDoc = { owner: unknown; status?: string | null; reference?: string | null; staffNote?: string | null; interestRatePct?: number | null; monthlyInstalment?: number | null; termMonths: number; totalRepayable?: number | null }
/** The customer hears about an approval, a decline or a payout: in the app with the decision, by push and email after it commits. */
async function loanNotice(payload: Payload, req: Partial<PayloadRequest>, queue: After, doc: LoanDoc) {
  if (!['approved', 'declined', 'disbursed'].includes(String(doc.status))) return
  const title = doc.status === 'approved' ? 'Your loan application was approved' : doc.status === 'declined' ? 'Your loan application was not approved' : 'Your loan has been paid into your account'
  const body = doc.status === 'disbursed'
    ? `Loan ${doc.reference}: ${doc.interestRatePct}% a year, K${((doc.monthlyInstalment ?? 0) / 100).toFixed(2)} a month over ${doc.termMonths} months, K${((doc.totalRepayable ?? 0) / 100).toFixed(2)} in total. Repay from the Loans page.`
    : `Application ${doc.reference}. ${doc.staffNote ?? ''}`.trim()
  await noticeInTransaction(payload, req, queue, idOf(doc.owner) as number, title, body, 'account')
}

// ---- Cash codes (Cash Send) ----

export type AtmRedemption = { location: string; cassette: CassetteChange; record: (posted: { reference: string }, req: Partial<PayloadRequest>) => Promise<unknown> }

/**
 * Create a Cash Send code, in one ledger transaction: the customer's limits and compliance checks, the reservation of
 * the amount (a hold, so the available balance drops at once and the money cannot be spent twice) and the code record
 * commit together. The code is 10 random digits, unique among codes that can still be redeemed; only keyed hashes of the
 * code and of the withdrawal PIN are stored. A repeated request (same request key) returns the first code's reference
 * and reserves nothing again; the code itself is shown only once.
 */
export async function createCashSend(payload: Payload, input: { ownerId: number | string; accountId: number | string; amount: number; pin: string; requestKey: string; fraud?: FraudContext }) {
  if (!/^[0-9a-f-]{36}$/i.test(input.requestKey)) throw new APIError('Refresh the page and try again.', 400)
  const pinProblem = withdrawalPinProblem(input.pin)
  if (pinProblem) throw new APIError(pinProblem, 400)
  if (!Number.isSafeInteger(input.amount) || input.amount < 1000) throw new APIError('Enter an amount of at least K 10.', 400)
  if (input.amount > cashOutLimitNgwee()) throw new APIError(`The most you can send in one Cash Send is ${formatMoney(cashOutLimitNgwee())}.`, 400)
  const pinHash = hashPin(input.pin) // slow by design: done before the ledger lock is taken
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const repeat = (await payload.find({ collection: 'cash-out-codes', req: r, depth: 0, limit: 1, overrideAccess: true, where: { requestKey: { equals: input.requestKey } } })).docs[0]
    if (repeat) {
      if (String(idOf(repeat.owner)) !== String(input.ownerId)) throw new APIError('Refresh the page and try again.', 409)
      return { repeated: true as const, reference: repeat.reference!, amount: repeat.amount, expiresAt: repeat.expiresAt, code: null }
    }
    const now = new Date()
    const open = await payload.count({ collection: 'cash-out-codes', req: r, overrideAccess: true, where: { and: [{ account: { equals: input.accountId } }, { status: { equals: 'ready' } }, { expiresAt: { greater_than: now.toISOString() } }] } })
    if (open.totalDocs >= 3) throw new APIError('You already have 3 Cash Sends waiting to be collected. Cancel one or wait for it to be collected.', 409)
    await requireOutflowAllowed(payload, req, input.ownerId, input.amount)
    // Fraud scoring (Phase 8): a stopped Cash Send reserves nothing and creates no code.
    const verdict = input.fraud ? await assessOutflow(payload, req, { ownerId: input.ownerId, accountId: input.accountId, amount: input.amount, currency: 'ZMW', available: await availableBalance(payload, req, input.accountId), context: input.fraud }) : null
    if (verdict?.decision === 'block') return { blocked: verdict }
    if (await looksLikeStructuring(payload, req, input.ownerId, input.amount, riskLimits().largeAmount)) await raiseFlag(payload, req, input.accountId, 'structuring', `Several payments out today just under ${formatMoney(riskLimits().largeAmount)}; latest a ${formatMoney(input.amount)} Cash Send`)
    const reference = `CS-${randomUUID().slice(0, 8).toUpperCase()}`
    const expiresAt = new Date(now.getTime() + cashSendHours() * 3_600_000)
    // The reservation ends exactly when the code expires: from then on the money is the sender's again (and an expired
    // code cannot be collected).
    const hold = await placeHold(payload, req, { accountId: input.accountId, amount: input.amount, sourceReference: reference, expiresAt, source: 'cash-send' })
    // Unique among codes that can still be redeemed (a collision is about 1 in 10^10 per live code; retry if one happens).
    const live = (await payload.find({ collection: 'cash-out-codes', req: r, depth: 0, limit: 0, pagination: false, overrideAccess: true, where: { and: [{ status: { equals: 'ready' } }, { expiresAt: { greater_than: now.toISOString() } }] } })).docs
    let code = ''
    for (let i = 0; i < 5 && !code; i++) { const c = newCashCode(); if (!live.some(d => d.codeHash && cashCodeMatches(payload, d.reference!, c, d.codeHash))) code = c }
    if (!code) throw new APIError('We could not create a code just now. Please try again.', 503)
    await payload.create({ collection: 'cash-out-codes', req: r, depth: 0, overrideAccess: true, data: {
      reference, account: input.accountId as number, owner: input.ownerId as number, amount: input.amount, codeHash: hashCashCode(payload, reference, code),
      pinHash, pinFails: 0, hold: hold.id as number, requestKey: input.requestKey, expiresAt: expiresAt.toISOString(), status: 'ready', channel: 'counter',
    } })
    if (input.amount >= riskLimits().largeAmount) await raiseFlag(payload, req, input.accountId, 'large-withdrawal', `${formatMoney(input.amount)} Cash Send created (${reference})`, reference)
    if (verdict) await flagForReview(payload, req, verdict, reference)
    return { repeated: false as const, reference, amount: input.amount, expiresAt: expiresAt.toISOString(), code }
  })
  if ('blocked' in result && result.blocked) return refuseBlocked(payload, result.blocked)
  return result
}

/**
 * Count a wrong withdrawal PIN on the code. The count and the blocking decision come from one fresh read inside a ledger
 * transaction, so concurrent attempts are serialised and each counts exactly once; the refusal is raised only after
 * the count commits. The third wrong PIN blocks the code: the release of its reservation, the blocked status and the
 * sender's notice commit together.
 */
async function wrongCashPin(payload: Payload, id: number | string): Promise<never> {
  const outcome = await inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const fresh = await payload.findByID({ collection: 'cash-out-codes', id, req: r, depth: 0, overrideAccess: true })
    if (fresh.status !== 'ready') return { closed: true as const }
    const fails = (fresh.pinFails ?? 0) + 1
    if (fails < MAX_CASH_PIN_FAILS) {
      await payload.update({ collection: 'cash-out-codes', id, req: r, depth: 0, overrideAccess: true, data: { pinFails: fails } as never })
      return { left: MAX_CASH_PIN_FAILS - fails }
    }
    if (fresh.hold) await releaseHold(payload, req, idOf(fresh.hold)!)
    await payload.update({ collection: 'cash-out-codes', id, req: r, depth: 0, overrideAccess: true, context: decided, data: { status: 'blocked', pinFails: fails } as never })
    return { blocked: { owner: idOf(fresh.owner) as number, reference: fresh.reference, amount: fresh.amount } }
  })
  // The block and the released reservation have committed; the sender's notice follows, best effort, so a notice that
  // cannot be saved never leaves the code open to more PIN attempts.
  if ('blocked' in outcome && outcome.blocked) {
    const b = outcome.blocked
    try { await payload.create({ collection: 'notifications', depth: 0, overrideAccess: true, data: { owner: b.owner, title: 'Cash Send blocked', body: `Cash Send ${b.reference} was blocked after ${MAX_CASH_PIN_FAILS} wrong withdrawal PINs. ${formatMoney(b.amount)} is available in your account again.`, kind: 'security' } }) }
    catch (error) { payload.logger.warn(`[cash-send] block notice for ${b.reference} not saved: ${error instanceof Error ? error.message : 'unknown error'}`) }
  }
  if ('closed' in outcome) throw new APIError('This cash code is already closed. It cannot be collected again.', 409)
  if ('blocked' in outcome) throw new APIError(`The withdrawal PIN was wrong ${MAX_CASH_PIN_FAILS} times. This code is now blocked and the money has gone back to the sender.`, 403)
  throw new APIError(`The withdrawal PIN is not correct. ${outcome.left} attempt${outcome.left === 1 ? '' : 's'} left before this code is blocked.`, 403)
}

/**
 * Pay out a cash code: at the counter (operations staff, from the vault) or at an ATM (the machine, from its cassettes,
 * with its payout record written in the same transaction). The code must match, must not have expired, and a Cash Send
 * code also needs its withdrawal PIN. The debit (spending the code's reservation), the notes and the collected state
 * commit together.
 */
export async function collectCashCode(payload: Payload, input: { id: number | string; code: string; pin?: string; staff?: Staff; atm?: AtmRedemption }) {
  if (!input.atm && !(input.staff && is(input.staff, 'operations'))) throw new APIError('Only operations staff pay out cash codes at the counter.', 403)
  if (input.atm && (!input.atm.cassette || input.atm.cassette.direction !== 'remove')) throw new APIError('The ATM did not say which notes it is paying out.', 500)
  if (input.atm && typeof input.atm.record !== 'function') throw new APIError('The ATM did not provide its payout record.', 500)
  const presented = String(input.code ?? '').replace(/\s/g, '')
  // The PIN is checked before the payout transaction: a wrong PIN must be counted even though the payout is refused.
  const before = await payload.findByID({ collection: 'cash-out-codes', id: input.id, depth: 0, overrideAccess: true, showHiddenFields: true } as never) as unknown as { id: number; status: string; expiresAt: string; reference: string; codeHash: string; pinHash?: string | null; pinFails?: number | null; owner: unknown; amount: number }
  if (before.status !== 'ready') throw new APIError('This cash code is already closed. It cannot be collected again.', 409)
  if (new Date(before.expiresAt).getTime() < Date.now()) throw new APIError('This cash code has expired. The money stays with the sender.', 409)
  if (!isCashCodeFormat(presented) || !cashCodeMatches(payload, before.reference, presented, before.codeHash)) throw new APIError('Enter the code exactly as the sender shared it. It does not match.', 400)
  if (before.pinHash) {
    const pin = String(input.pin ?? '')
    if (!/^\d{4}$/.test(pin) || !checkPin(pin, before.pinHash)) await wrongCashPin(payload, before.id)
  }
  return inLedgerTransaction(payload, undefined, async req => {
    const doc = await payload.findByID({ collection: 'cash-out-codes', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (doc.status !== 'ready') throw new APIError('This cash code is already closed. It cannot be collected again.', 409)
    if (new Date(doc.expiresAt).getTime() < Date.now()) throw new APIError('This cash code has expired. The money stays with the sender.', 409)
    const entry = await postWithdrawal(payload, req, { accountId: idOf(doc.account)!, amount: doc.amount, reference: doc.reference!, payout: input.atm ? input.atm.location : 'cash code', cassette: input.atm?.cassette, holdId: doc.hold ? idOf(doc.hold) : null, requireHold: Boolean(doc.hold), then: input.atm?.record })
    const done = await payload.update({ collection: 'cash-out-codes', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { status: 'collected', transaction: entry.id as number, collectedAt: new Date().toISOString() } })
    // At a counter the cash is handed over now. At an ATM the sender hears once the machine confirms the dispense.
    if (!input.atm) await payload.create({ collection: 'notifications', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { owner: idOf(doc.owner) as number, title: 'Cash Send collected', body: `${formatMoney(doc.amount)} from Cash Send ${doc.reference} was collected at a Manshya counter.`, kind: 'money' } })
    return done
  })
}

/** Cancel a ready cash code: by its owner, or by operations staff. Its reservation is released; no money moves. */
export async function cancelCashCode(payload: Payload, input: { id: number | string; ownerId?: number | string; staff?: Staff }) {
  if (!input.ownerId && !(input.staff && is(input.staff, 'operations'))) throw new APIError('Only the customer or operations staff can cancel a cash code.', 403)
  return inLedgerTransaction(payload, undefined, async req => {
    const doc = await payload.findByID({ collection: 'cash-out-codes', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (input.ownerId && String(idOf(doc.owner)) !== String(input.ownerId)) throw new APIError('Cash code not found.', 404)
    if (doc.status !== 'ready') throw new APIError('This cash code is already closed.', 409)
    if (doc.hold) await releaseHold(payload, req, idOf(doc.hold)!)
    return payload.update({ collection: 'cash-out-codes', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { status: 'cancelled' } })
  })
}

type AtmPayout = { type?: string | null; ledgerReference?: string | null; amount?: number | null }
const cashSendOfAtmPayout = (tx: AtmPayout) => (tx.type === 'cash-code' && tx.ledgerReference?.startsWith('WDR-') ? tx.ledgerReference.slice(4) : null)

/**
 * A Cash Send was paid out at an ATM (the machine confirmed it, or staff settled it as paid): tell the sender it was
 * collected. Called after the payout's completion committed, and best effort: a notice that cannot be saved never undoes
 * the record of cash that was paid out.
 */
export async function cashSendDispensed(payload: Payload, tx: AtmPayout & { terminalLabel?: string }) {
  const ref = cashSendOfAtmPayout(tx)
  if (!ref) return
  try {
    const doc = (await payload.find({ collection: 'cash-out-codes', depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: ref } } })).docs[0]
    if (doc) await payload.create({ collection: 'notifications', depth: 0, overrideAccess: true, data: { owner: idOf(doc.owner) as number, title: 'Cash Send collected', body: `${formatMoney(doc.amount)} from Cash Send ${ref} was collected at ${tx.terminalLabel ?? 'a Manshya ATM'}.`, kind: 'money' } })
  } catch (error) { payload.logger.warn(`[cash-send] collection notice for ${ref} not saved: ${error instanceof Error ? error.message : 'unknown error'}`) }
}

/**
 * An ATM did not pay out a Cash Send (machine report or staff settlement) and the refund has committed: record the code
 * as cancelled rather than collected, and tell the sender the money is back. Runs after the refund, best effort: the
 * refund, the settlement and any cassette correction never depend on it. If the record cannot be saved it is logged,
 * and the customer still sees the send as cancelled: the list derives that from the reversed payout (cashSendShown).
 */
export async function cashSendNotPaid(payload: Payload, tx: AtmPayout) {
  const ref = cashSendOfAtmPayout(tx)
  if (!ref) return
  try {
    const doc = (await payload.find({ collection: 'cash-out-codes', depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: ref } } })).docs[0]
    if (!doc || doc.status !== 'collected') return
    const changed = await inLedgerTransaction(payload, undefined, async req => {
      const fresh = await payload.findByID({ collection: 'cash-out-codes', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
      if (fresh.status !== 'collected') return false
      await payload.update({ collection: 'cash-out-codes', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { status: 'cancelled' } })
      return true
    })
    // Told once: only the call that recorded the cancellation sends the notice.
    if (changed) await payload.create({ collection: 'notifications', depth: 0, overrideAccess: true, data: { owner: idOf(doc.owner) as number, title: 'Cash Send not paid out', body: `The ATM did not pay out Cash Send ${ref}. ${formatMoney(doc.amount)} is back in your account.`, kind: 'money' } })
  } catch (error) { payload.logger.warn(`[cash-send] not-paid record for ${ref} not completed: ${error instanceof Error ? error.message : 'unknown error'}`) }
}

/**
 * The status a customer sees for their Cash Send. A code recorded as collected whose ATM payout was reversed (the
 * machine did not pay out and the money came back) shows as cancelled, even if recording that on the code failed.
 */
export async function cashSendShown(payload: Payload, codes: { reference?: string | null; status?: string | null; expiresAt: string }[]) {
  const collected = codes.filter(c => c.status === 'collected' && c.reference).map(c => `WDR-${c.reference}`)
  const reversed = collected.length ? new Set((await payload.find({ collection: 'atm-transactions', depth: 0, limit: collected.length, pagination: false, overrideAccess: true, where: { and: [{ ledgerReference: { in: collected } }, { status: { equals: 'reversed' } }] } })).docs.map(t => t.ledgerReference)) : new Set<string | null | undefined>()
  return codes.map(c => c.status === 'ready' && new Date(c.expiresAt).getTime() < Date.now() ? 'expired' : c.status === 'collected' && reversed.has(`WDR-${c.reference}`) ? 'cancelled' : c.status)
}
