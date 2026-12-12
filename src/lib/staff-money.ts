import { APIError, type Payload, type PayloadRequest } from 'payload'
import { inLedgerTransaction, payoutRecovery, postAdjustment, postDeposit, postLoanDisbursement, postWithdrawal, type CassetteChange } from './ledger'
import { addNotification, emailAlert } from './alerts'
import { cashCodeMatches } from './cash-code'
import { formatMoney } from './money'
import { notifyEmail } from './notify'
import type { Staff } from './staff-decisions'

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
const ownerOf = async (payload: Payload, req: Partial<PayloadRequest> | undefined, accountId: number | string) => {
  const account = await payload.findByID({ collection: 'accounts', id: accountId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  return { account, owner: idOf(account.owner) as number }
}

// ---- Deposits ----

/** Money received from outside (bank transfer, mobile money, cash, cheque), confirmed by a teller or operations. */
export async function recordDeposit(payload: Payload, staff: Staff, input: { accountId: number | string; amountKwacha: unknown; method: string; externalReference: string; receivedAt?: string; note?: string }) {
  if (!is(staff, 'teller', 'operations')) throw new APIError('Only tellers and operations record deposits.', 403)
  const amount = kwachaToNgwee(input.amountKwacha)
  if (!amount) throw new APIError('Enter the amount received in kwacha.', 400)
  if (!['bank-transfer', 'mobile-money', 'cash', 'cheque'].includes(input.method)) throw new APIError('Choose how the money was received.', 400)
  const externalReference = String(input.externalReference ?? '').trim()
  if (externalReference.length < 3 || externalReference.length > 80) throw new APIError('Enter the bank, mobile money or receipt reference.', 400)
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const duplicate = await payload.count({ collection: 'transactions', req: req as PayloadRequest, overrideAccess: true, where: { reference: { equals: `DEP-${externalReference}` } } })
    if (duplicate.totalDocs) throw new APIError('A deposit with this reference has already been credited.', 409)
    const entry = await postDeposit(payload, req, { accountId: input.accountId, amount, method: input.method, externalReference })
    return payload.create({ collection: 'deposits', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: {
      account: input.accountId as number, amountKwacha: amount / 100, method: input.method as 'cash', externalReference, receivedAt: input.receivedAt, note: input.note?.slice(0, 500), transaction: entry.id, createdBy: staff.id as number,
    } })
  })
  const account = await payload.findByID({ collection: 'accounts', id: input.accountId, depth: 1, overrideAccess: true })
  const owner = typeof account.owner === 'object' ? account.owner : null
  if (owner?.email) void notifyEmail(owner.email, 'Manshya: deposit received', `We received ${formatMoney(amount)} into account ${account.accountNumber}. Sign in to see your balance.`)
  return result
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
  const relatedReference = input.relatedReference ? String(input.relatedReference).trim().slice(0, 80) : undefined
  if (input.kind === 'reversal' && !relatedReference) throw new APIError('Enter the reference of the transaction you are reversing.', 400)
  const base = { account: input.accountId as number, kind: input.kind as 'fee', direction: direction as 'credit', amountKwacha: amount / 100, reason, relatedReference, createdBy: staff.id as number }
  const result = await inLedgerTransaction(payload, undefined, async req => {
    if (direction === 'debit') return payload.create({ collection: 'adjustments', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { ...base, status: 'pending-approval' } })
    const entry = await postAdjustment(payload, req, { accountId: input.accountId, kind: input.kind as 'fee', direction, amount, reason, relatedReference })
    const doc = await payload.create({ collection: 'adjustments', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { ...base, status: 'posted', transaction: entry.id as number } })
    await adjustmentNotice(payload, req, doc)
    return doc
  })
  if (result.status === 'posted') await adjustmentNotice(payload, undefined, result, true)
  return result
}

/** A different operations user approves (posts) or rejects a pending debit, once. */
export async function decideAdjustment(payload: Payload, staff: Staff, input: { id: number | string; decision: 'approve' | 'reject'; note?: string }) {
  if (!is(staff, 'operations')) throw new APIError('Only operations staff approve debits.', 403)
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
    await adjustmentNotice(payload, req, posted)
    return posted
  })
  if (result.status === 'posted') await adjustmentNotice(payload, undefined, result, true)
  return result
}

/** The in-app notice commits with the posting; the email (`email: true`) goes out only after the commit. */
async function adjustmentNotice(payload: Payload, req: Partial<PayloadRequest> | undefined, doc: { account: unknown; kind: string; direction?: string | null; amountKwacha: number; reason: string }, email = false) {
  const { account, owner } = await ownerOf(payload, req, idOf(doc.account)!)
  const title = doc.kind === 'fee' ? 'Bank charge' : doc.kind === 'refund' ? 'Refund received' : 'Account adjustment'
  const body = `${formatMoney(Math.round(doc.amountKwacha * 100))} ${doc.direction === 'credit' ? 'credited to' : 'debited from'} account ${account.accountNumber}. ${doc.reason}`
  if (email) void emailAlert(payload, owner, title, body)
  else await addNotification(payload, req as PayloadRequest, owner, title, body, 'money')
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
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const loan = await payload.findByID({ collection: 'loan-applications', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (['declined', 'disbursed', 'repaid'].includes(String(loan.status))) throw new APIError('This application is closed.', 409)
    const save = (data: Record<string, unknown>) => payload.update({ collection: 'loan-applications', id: loan.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: data as never })
    const update = async (data: Record<string, unknown>) => { const doc = await save(data); await loanNotice(payload, req, doc); return doc }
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
    const principal = Number(loan.amount), n = Number(loan.termMonths), r = rate / 100 / 12
    const instalment = Math.ceil(r === 0 ? principal / n : (principal * r) / (1 - (1 + r) ** -n))
    await save({ agreementSigned: true, interestRatePct: rate })
    await postLoanDisbursement(payload, req, { accountId: idOf(loan.account)!, amount: principal, loanReference: loan.reference!, totalRepayable: instalment * n, loan: { id: loan.id, interestRatePct: rate, monthlyInstalment: instalment, disbursedBy: staff.id } })
    const done = await payload.findByID({ collection: 'loan-applications', id: loan.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    await loanNotice(payload, req, done)
    return done
  })
  await loanNotice(payload, undefined, result, true)
  return result
}

type LoanDoc = { owner: unknown; status?: string | null; reference?: string | null; staffNote?: string | null; interestRatePct?: number | null; monthlyInstalment?: number | null; termMonths: number; totalRepayable?: number | null }
/** The customer hears about an approval, a decline or a payout: in the app with the decision, by email after it commits. */
async function loanNotice(payload: Payload, req: Partial<PayloadRequest> | undefined, doc: LoanDoc, email = false) {
  if (!['approved', 'declined', 'disbursed'].includes(String(doc.status))) return
  const title = doc.status === 'approved' ? 'Your loan application was approved' : doc.status === 'declined' ? 'Your loan application was not approved' : 'Your loan has been paid into your account'
  const body = doc.status === 'disbursed'
    ? `Loan ${doc.reference}: ${doc.interestRatePct}% a year, K${((doc.monthlyInstalment ?? 0) / 100).toFixed(2)} a month over ${doc.termMonths} months, K${((doc.totalRepayable ?? 0) / 100).toFixed(2)} in total. Repay from the Loans page.`
    : `Application ${doc.reference}. ${doc.staffNote ?? ''}`.trim()
  if (email) void emailAlert(payload, idOf(doc.owner) as number, title, body)
  else await addNotification(payload, req as PayloadRequest, idOf(doc.owner) as number, title, body, 'account')
}

// ---- Cash codes ----

export type AtmRedemption = { location: string; cassette: CassetteChange; record: (posted: { reference: string }, req: Partial<PayloadRequest>) => Promise<unknown> }

/**
 * Pay out a cash code: at the counter (a teller or operations user, from the vault) or at an ATM (the machine, from its
 * cassettes, with its payout record written in the same transaction). The code the customer reads out must match and
 * not have expired; the debit, the notes and the code's collected state commit together.
 */
export async function collectCashCode(payload: Payload, input: { id: number | string; code: string; staff?: Staff; atm?: AtmRedemption }) {
  if (!input.atm && !(input.staff && is(input.staff, 'operations'))) throw new APIError('Only operations staff pay out cash codes at the counter.', 403)
  if (input.atm && (!input.atm.cassette || input.atm.cassette.direction !== 'remove')) throw new APIError('The ATM did not say which notes it is paying out.', 500)
  if (input.atm && typeof input.atm.record !== 'function') throw new APIError('The ATM did not provide its payout record.', 500)
  return inLedgerTransaction(payload, undefined, async req => {
    const doc = await payload.findByID({ collection: 'cash-out-codes', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (doc.status !== 'ready') throw new APIError('This cash code is already closed. It cannot be collected again.', 409)
    if (new Date(doc.expiresAt).getTime() < Date.now()) throw new APIError('This cash code has expired. Cancel it and ask the customer for a new one.', 409)
    const presented = String(input.code ?? '').replace(/\s/g, '')
    if (!/^\d{8}$/.test(presented) || !cashCodeMatches(payload, doc.reference!, presented, doc.codeHash)) throw new APIError('Enter the 8-digit code the customer reads out. It does not match.', 400)
    const entry = await postWithdrawal(payload, req, { accountId: idOf(doc.account)!, amount: doc.amount, reference: doc.reference!, payout: input.atm ? input.atm.location : 'cash code', cassette: input.atm?.cassette, then: input.atm?.record })
    return payload.update({ collection: 'cash-out-codes', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { status: 'collected', transaction: entry.id as number, collectedAt: new Date().toISOString() } })
  })
}

/** Cancel a ready cash code: by its owner, or by staff. No money moves. */
export async function cancelCashCode(payload: Payload, input: { id: number | string; ownerId?: number | string; staff?: Staff }) {
  if (!input.ownerId && !(input.staff && is(input.staff, 'operations'))) throw new APIError('Only the customer or operations staff can cancel a cash code.', 403)
  return inLedgerTransaction(payload, undefined, async req => {
    const doc = await payload.findByID({ collection: 'cash-out-codes', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (input.ownerId && String(idOf(doc.owner)) !== String(input.ownerId)) throw new APIError('Cash code not found.', 404)
    if (doc.status !== 'ready') throw new APIError('This cash code is already closed.', 409)
    return payload.update({ collection: 'cash-out-codes', id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { status: 'cancelled' } })
  })
}
