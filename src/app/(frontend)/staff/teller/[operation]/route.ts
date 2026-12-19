import { APIError, getPayload } from 'payload'
import { isStaffUser, MFA_PENDING_MESSAGE } from '@/lib/staff-mfa'
import config from '@payload-config'
import { checkOrigin, rateLimit, readJsonObject } from '@/lib/request-security'
import { rateLimitSubject } from '@/lib/rate-limit'
import { branchOf, roleOf } from '@/collections/banking-access'
import { decideDrawerClose, decideTellerTransaction, openDrawer, recordTellerTransaction, requestDrawerClose, type TellerKind } from '@/lib/teller'
import { parseKwacha } from '@/lib/money'

/**
 * Teller actions for signed-in staff: open, record, close (tellers); decide, decide-close (operations). Same-origin
 * requests only. Every rule (roles, two people, cash in the drawer, limits) is enforced in src/lib/teller.ts.
 */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    checkOrigin(request)
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: request.headers })
    if (!user || !isStaffUser(user as never)) { if (user?.collection === 'admins') return json({ error: MFA_PENDING_MESSAGE }, 403); rateLimit(request, 'teller-auth'); return json({ error: 'Sign in as staff first.' }, 401) }
    rateLimitSubject(`admin:${user.id}`, 'teller-action')
    const staff = { id: user.id, role: roleOf({ user }), branch: branchOf(user) }
    const { operation } = await context.params
    const body = await readJsonObject(request)
    const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
    if (operation === 'open') return json({ ok: true, drawer: await openDrawer(payload, staff, { branch: text(body.branch, 80) }) })
    if (operation === 'record') {
      const amount = parseKwacha(body.amount)
      if (!amount) return json({ error: 'Enter a valid amount.' }, 400)
      const tx = await recordTellerTransaction(payload, staff, { kind: text(body.kind, 20) as TellerKind, amount, accountNumber: text(body.accountNumber, 20), identityChecked: text(body.identityChecked, 20) || undefined, note: text(body.note) })
      return json({ ok: true, reference: tx.reference, status: tx.status })
    }
    if (operation === 'close') {
      // A count may be zero (an empty drawer), written as 0, 0.0 or 0.00; anything else must be a valid amount.
      const raw = typeof body.countedCash === 'number' ? String(body.countedCash) : String(body.countedCash ?? '').trim()
      const counted = /^0+(\.0{1,2})?$/.test(raw) ? 0 : parseKwacha(raw)
      if (counted === null) return json({ error: 'Enter the cash you counted.' }, 400)
      return json({ ok: true, drawer: await requestDrawerClose(payload, staff, { countedCash: counted }) })
    }
    const decision = typeof body.decision === 'string' && (body.decision === 'approve' || body.decision === 'reject') ? body.decision : null
    if (!decision) return json({ error: 'Approve or reject.' }, 400)
    if (operation === 'decide') return json({ ok: true, tx: await decideTellerTransaction(payload, staff, { id: String(body.id ?? ''), decision, note: text(body.note) }) })
    if (operation === 'decide-close') return json({ ok: true, drawer: await decideDrawerClose(payload, staff, { drawerId: String(body.id ?? ''), decision, note: text(body.note) }) })
    return json({ error: 'Unknown action.' }, 404)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('Teller action failed', error instanceof Error ? error.message : error)
    return json({ error: 'The action could not be completed.' }, 500)
  }
}
