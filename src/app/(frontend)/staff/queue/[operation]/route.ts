import { APIError, getPayload } from 'payload'
import config from '@payload-config'
import { checkOrigin, rateLimit, readJsonObject } from '@/lib/request-security'
import { rateLimitSubject } from '@/lib/rate-limit'
import { roleOf } from '@/collections/banking-access'
import { decideRequest, decideScreeningHit, setKycLevel, type RequestDecision } from '@/lib/staff-decisions'
import { cancelCashCode, collectCashCode, createAdjustment, decideAdjustment, decideLoan, recordDeposit, type LoanDecision } from '@/lib/staff-money'

/**
 * Staff decisions for signed-in staff, same-origin only: request (withdrawal requests and bill payments), match
 * (sanctions matches), kyc (KYC levels), adjustment and adjustment-decision, loan, deposit, and cash-code (pay out
 * or cancel at the counter). Roles, two-person rules and every money rule are enforced in
 * src/lib/staff-decisions.ts and src/lib/staff-money.ts, each decision in one ledger transaction.
 */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    checkOrigin(request)
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: request.headers })
    if (!user || user.collection !== 'admins') { rateLimit(request, 'queue-auth'); return json({ error: 'Sign in as staff first.' }, 401) }
    // Signed-in staff are rate-limited too, before the body is read.
    rateLimitSubject(`admin:${user.id}`, 'queue-decision')
    // The same role reading as the rest of the staff area (an account from before roles existed has full access).
    const staff = { id: user.id, role: roleOf({ user }) }
    const { operation } = await context.params
    const body = await readJsonObject(request)
    const text = (v: unknown, max = 1000) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
    if (operation === 'request') {
      const collection = body.collection === 'bill-payments' ? 'bill-payments' : body.collection === 'withdrawal-requests' ? 'withdrawal-requests' : null
      // Scalar values only: an array or object is refused here, never coerced into some other decision.
      const decision = typeof body.decision === 'string' && ['approve', 'pay', 'reject'].includes(body.decision) ? body.decision as RequestDecision : null
      if (!collection || !decision) return json({ error: 'Choose what to decide.' }, 400)
      if (typeof body.id !== 'string' && typeof body.id !== 'number') return json({ error: 'Choose what to decide.' }, 400)
      const doc = await decideRequest(payload, staff, { collection, id: text(String(body.id), 40), decision, note: text(body.note, 600) || undefined })
      return json({ ok: true, status: doc.status })
    }
    if (operation === 'match') {
      const decision = typeof body.decision === 'string' && (body.decision === 'clear' || body.decision === 'confirm') ? body.decision : null
      if (!decision) return json({ error: 'Clear or confirm the match.' }, 400)
      const doc = await decideScreeningHit(payload, staff, { id: text(body.id, 40), decision, note: text(body.note) })
      return json({ ok: true, status: doc.status })
    }
    if (operation === 'kyc') {
      const email = text(body.email, 200).toLowerCase()
      const found = email ? (await payload.find({ collection: 'users', user, overrideAccess: false, depth: 0, limit: 1, where: { email: { equals: email } } })).docs[0] : undefined
      if (!found) return json({ error: 'No customer with this email.' }, 404)
      const doc = await setKycLevel(payload, staff, { userId: found.id, level: text(body.level, 20), note: text(body.note, 200) || undefined })
      return json({ ok: true, status: doc.kycLevel })
    }
    const pick = <T extends string>(v: unknown, allowed: readonly T[]) => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? v as T : null)
    const idOf = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? text(String(v), 40) : '')
    // Accounts are named by their account number, read with the staff member's own access.
    const accountByNumber = async (v: unknown) => {
      const number = text(v, 20)
      const found = number ? (await payload.find({ collection: 'accounts', user, overrideAccess: false, depth: 0, limit: 1, where: { accountNumber: { equals: number } } })).docs[0] : undefined
      if (!found) throw new APIError('No account with this number.', 404)
      return found.id
    }
    // Amounts arrive as numbers or plain decimal text only.
    const amount = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && /^\d{1,9}(\.\d{1,2})?$/.test(v.trim())) ? Number(v) : NaN)
    if (operation === 'adjustment') {
      const kind = pick(body.kind, ['fee', 'refund', 'reversal', 'adjustment'] as const)
      if (!kind) return json({ error: 'Choose the kind of adjustment.' }, 400)
      const doc = await createAdjustment(payload, staff, { accountId: await accountByNumber(body.accountNumber), kind, direction: pick(body.direction, ['credit', 'debit'] as const) ?? undefined, amountKwacha: amount(body.amountKwacha), reason: text(body.reason, 300), relatedReference: text(body.relatedReference, 80) || undefined })
      return json({ ok: true, status: doc.status })
    }
    if (operation === 'adjustment-decision') {
      const decision = pick(body.decision, ['approve', 'reject'] as const)
      if (!decision || !idOf(body.id)) return json({ error: 'Approve or reject the adjustment.' }, 400)
      const doc = await decideAdjustment(payload, staff, { id: idOf(body.id), decision, note: text(body.note, 300) || undefined })
      return json({ ok: true, status: doc.status })
    }
    if (operation === 'loan') {
      const decision = pick(body.decision, ['review', 'approve', 'decline', 'disburse'] as const) as LoanDecision | null
      if (!decision || !idOf(body.id)) return json({ error: 'Choose what to decide.' }, 400)
      // A yearly rate with up to 4 decimal places (the workflow checks 0 to 60).
      const rate = body.interestRatePct === undefined || body.interestRatePct === '' ? undefined
        : typeof body.interestRatePct === 'number' || (typeof body.interestRatePct === 'string' && /^\d{1,2}(\.\d{1,4})?$/.test(body.interestRatePct.trim())) ? Number(body.interestRatePct) : NaN
      // The agreement is confirmed only by an explicit yes. Any other value sent (such as "Not yet") is a no; an
      // omitted field leaves the loan's own record to decide.
      const agreementSigned = body.agreementSigned === undefined ? undefined : body.agreementSigned === true || body.agreementSigned === 'yes'
      const doc = await decideLoan(payload, staff, { id: idOf(body.id), decision, note: text(body.note, 600) || undefined, interestRatePct: rate, agreementSigned })
      return json({ ok: true, status: doc.status })
    }
    if (operation === 'deposit') {
      if (body.method === 'cash') return json({ error: 'Record cash at the counter through your teller drawer.' }, 400)
      const method = pick(body.method, ['bank-transfer', 'mobile-money', 'cheque'] as const)
      if (!method) return json({ error: 'Choose how the money was received.' }, 400)
      await recordDeposit(payload, staff, { accountId: await accountByNumber(body.accountNumber), amountKwacha: amount(body.amountKwacha), method, externalReference: text(body.externalReference, 200), receivedAt: text(body.receivedAt, 40) || undefined, note: text(body.note, 500) || undefined })
      return json({ ok: true, status: 'credited' })
    }
    if (operation === 'cash-code') {
      const reference = text(body.reference, 40)
      const found = reference ? (await payload.find({ collection: 'cash-out-codes', user, overrideAccess: false, depth: 0, limit: 1, where: { reference: { equals: reference } } })).docs[0] : undefined
      if (!found) return json({ error: 'No cash code with this reference.' }, 404)
      if (body.decision === 'cancel') { const doc = await cancelCashCode(payload, { id: found.id, staff }); return json({ ok: true, status: doc.status }) }
      if (body.decision !== 'collect') return json({ error: 'Pay out or cancel the code.' }, 400)
      const doc = await collectCashCode(payload, { id: found.id, code: text(body.code, 12), staff })
      return json({ ok: true, status: doc.status })
    }
    return json({ error: 'Unknown action.' }, 404)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('Staff decision failed', error instanceof Error ? error.message : error)
    return json({ error: 'The decision could not be completed.' }, 500)
  }
}
