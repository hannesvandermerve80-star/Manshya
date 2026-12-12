import { APIError, getPayload } from 'payload'
import config from '@payload-config'
import { checkOrigin, rateLimit, readJsonObject } from '@/lib/request-security'
import { rateLimitSubject } from '@/lib/rate-limit'
import { roleOf } from '@/collections/banking-access'
import { decideRequest, decideScreeningHit, setKycLevel, type RequestDecision } from '@/lib/staff-decisions'

/**
 * Staff decisions for signed-in staff, same-origin only: request (withdrawal requests and bill payments), match
 * (sanctions matches), kyc (KYC levels). Roles, two-person rules and every money rule are enforced in
 * src/lib/staff-decisions.ts, each decision in one ledger transaction.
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
    return json({ error: 'Unknown action.' }, 404)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('Staff decision failed', error instanceof Error ? error.message : error)
    return json({ error: 'The decision could not be completed.' }, 500)
  }
}
