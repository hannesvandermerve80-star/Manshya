import { APIError, getPayload } from 'payload'
import config from '@payload-config'
import { checkOrigin, clientIp, rateLimit, readJsonObject } from '@/lib/request-security'
import { rateLimitSubject } from '@/lib/rate-limit'
import { confirmSession, confirmSetup, mfaStatus, resetMfa, startSetup } from '@/lib/staff-mfa-server'

/**
 * Staff two-step sign-in, same-origin only: status, setup-start, setup-confirm, verify (confirm this session) and
 * reset (a super admin, for another staff member). Works for a signed-in staff member whose session is not yet
 * confirmed: this is the only staff endpoint that does.
 */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

export async function POST(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  try {
    checkOrigin(request)
    const { operation } = await params
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: request.headers })
    if (!user || user.collection !== 'admins') { rateLimit(request, 'staff-mfa-auth'); return json({ error: 'Sign in to the back office first.' }, 401) }
    rateLimitSubject(`admin:${user.id}`, 'staff-mfa', 20)
    const ip = clientIp(request)
    const body = operation === 'status' ? {} : await readJsonObject(request)
    const admin = user as never
    if (operation === 'status') return json(mfaStatus(admin))
    if (operation === 'setup-start') return json(await startSetup(payload, admin, ip))
    if (operation === 'setup-confirm') return json(await confirmSetup(payload, admin, text(body.code, 12), ip))
    if (operation === 'verify') return json(await confirmSession(payload, admin, text(body.code, 20), ip))
    if (operation === 'reset') return json(await resetMfa(payload, admin, text(body.email, 200), text(body.reason, 500), ip))
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('[staff-mfa]', error instanceof Error ? error.message : error)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
}
