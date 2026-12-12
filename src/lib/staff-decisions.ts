import { APIError, type Payload, type PayloadRequest } from 'payload'
import { inLedgerTransaction, postPayment, postWithdrawal, releaseRequestHold } from './ledger'
import { kycLevels, logCompliance } from './compliance'
import { emailAlert } from './alerts'
import { formatMoney } from './money'

/**
 * Staff decisions that change a record's state, each made in one ledger transaction: the checks, the record's new
 * state, any money moving (with its hold) and any audit event commit together, or nothing does. The collections refuse
 * these changes from any other path (the admin panel, the REST API), so a partial save, a validation failure after a
 * side effect, or a stale edit from another screen can never leave a record out of step with the money or the log.
 *
 * - Withdrawal requests and bill payments: approve, then pay (a different person), or reject / mark failed.
 * - Sanctions matches: clear or confirm, once, with a note.
 * - KYC levels: changed by compliance, logged.
 */

export type Staff = { id: number | string; role?: string | null }
const ops = (s: Staff) => s.role === 'operations' || s.role === 'super-admin'
const compliance = (s: Staff) => s.role === 'compliance' || s.role === 'super-admin'
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string | null | undefined)) ?? null
const decided = { staffDecision: true }

export type RequestDecision = 'approve' | 'pay' | 'reject'

/** Decide a withdrawal request or bill payment. Two people: one approves, a different one pays. */
export async function decideRequest(payload: Payload, staff: Staff, input: { collection: 'withdrawal-requests' | 'bill-payments'; id: number | string; decision: RequestDecision; note?: string }) {
  if (!ops(staff)) throw new APIError('Only operations staff decide payments.', 403)
  const withdrawal = input.collection === 'withdrawal-requests'
  const closed = withdrawal ? 'rejected' : 'failed'
  const result = await inLedgerTransaction(payload, undefined, async req => {
    const doc = await payload.findByID({ collection: input.collection, id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (doc.status === 'paid' || doc.status === closed) throw new APIError(withdrawal ? 'This request is already closed.' : 'This payment is already closed.', 409)
    const update = (data: Record<string, unknown>) => payload.update({ collection: input.collection, id: doc.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: data as never })
    const now = new Date().toISOString()
    if (input.decision === 'approve') {
      if (doc.status !== 'pending') throw new APIError(withdrawal ? 'Only a pending request can be approved.' : 'Only a pending payment can be approved.', 409)
      return update(withdrawal ? { status: 'approved', approvedBy: staff.id, approvedAt: now } : { status: 'approved', approvedBy: staff.id })
    }
    if (input.decision === 'pay') {
      const approver = idOf(doc.approvedBy)
      if (doc.status !== 'approved' || !approver) throw new APIError('Approve this first. A different staff member then releases the payment.', 409)
      if (String(approver) === String(staff.id)) throw new APIError('A different staff member must release this payment. You approved it, so you cannot also pay it.', 403)
      const accountId = idOf(doc.account)!
      const entry = withdrawal
        ? await postWithdrawal(payload, req, { accountId, amount: doc.amount, reference: doc.reference!, payout: (doc as { payoutMethod: string }).payoutMethod, holdId: idOf(doc.hold) })
        : await postPayment(payload, req, { accountId, amount: doc.amount, reference: doc.reference!, narrative: `Payment ${doc.reference}: ${(doc as { biller: string }).biller} (${(doc as { customerReference: string }).customerReference})`, holdId: idOf(doc.hold) })
      return update({ status: 'paid', paidBy: staff.id, transaction: entry.id })
    }
    const note = String(input.note ?? doc.staffNote ?? '').trim()
    if (!note) throw new APIError(withdrawal ? 'Add a note for the customer explaining why the request was rejected.' : 'Add a note for the customer explaining why the payment failed.', 400)
    if (note.length > 500) throw new APIError('Keep the note to 500 characters.', 400)
    const saved = await update({ status: closed, staffNote: note })
    // The reservation is released in the same transaction as the decision.
    await releaseRequestHold(payload, req, idOf(doc.hold))
    return saved
  })
  // Emails only after the decision has committed.
  if (!withdrawal && (result.status === 'paid' || result.status === 'failed')) {
    const b = result as { owner: unknown; amount: number; biller: string; reference?: string | null; staffNote?: string | null }
    const paid = result.status === 'paid'
    void emailAlert(payload, idOf(b.owner) as number, paid ? 'Payment made' : 'Payment could not be made', paid ? `${formatMoney(b.amount)} was paid to ${b.biller} (${b.reference}).` : `Your payment ${b.reference} to ${b.biller} was not made. ${b.staffNote ?? ''}`)
  }
  return result
}

/** Clear or confirm a possible sanctions match, once, with a note. The decision and its audit event commit together. */
export async function decideScreeningHit(payload: Payload, staff: Staff, input: { id: number | string; decision: 'clear' | 'confirm'; note: string }) {
  if (!compliance(staff)) throw new APIError('Only compliance decides sanctions matches.', 403)
  const note = String(input.note ?? '').trim()
  if (note.length < 10) throw new APIError('Record what you checked (at least 10 characters) before deciding.', 400)
  if (note.length > 1000) throw new APIError('Keep the note to 1,000 characters.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const hit = await payload.findByID({ collection: 'screening-hits', id: input.id, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (hit.status !== 'open') throw new APIError('This match has already been decided.', 409)
    const status = input.decision === 'clear' ? 'cleared' : 'confirmed'
    const saved = await payload.update({ collection: 'screening-hits', id: hit.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { status, decisionNote: note, decidedBy: staff.id as number, decidedAt: new Date().toISOString() } })
    await logCompliance(payload, req, { kind: 'hit-decision', user: idOf(hit.user), staff: staff.id, detail: `Match "${hit.screenedName}" / "${hit.listedName}" ${status}: ${note}` })
    return saved
  })
}

/** Change a customer's KYC level. The level and its audit event commit together. */
export async function setKycLevel(payload: Payload, staff: Staff, input: { userId: number | string; level: string; note?: string }) {
  if (!compliance(staff)) throw new APIError('Only compliance changes KYC levels.', 403)
  if (!(kycLevels as readonly string[]).includes(input.level)) throw new APIError('Choose a KYC level.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const user = await payload.findByID({ collection: 'users', id: input.userId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
    if (user.kycLevel === input.level) return user
    const saved = await payload.update({ collection: 'users', id: user.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: decided, data: { kycLevel: input.level as 'basic', kycReviewedBy: staff.id as number, kycReviewedAt: new Date().toISOString() } })
    await logCompliance(payload, req, { kind: 'kyc-level', user: user.id, staff: staff.id, detail: `KYC level ${user.kycLevel ?? 'unset'} -> ${input.level}${input.note ? `: ${String(input.note).trim().slice(0, 200)}` : ''}` })
    return saved
  })
}
