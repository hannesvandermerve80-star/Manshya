import { getPayload } from 'payload'
import config from '@payload-config'
import { isBankingLive } from '@/lib/ledger'
import { getFxSnapshot } from '@/lib/fx'
import { rateLimit } from '@/lib/request-security'
import { otpRequired } from '@/lib/otp'

export const dynamic = 'force-dynamic'
type Level = 'operational' | 'degraded' | 'unavailable' | 'not-set-up'
type Check = { id: string; name: string; level: Level; detail: string }
const has = (...names: string[]) => names.every(n => !!process.env[n])

/** Public service status. Reports only what the server can check right now; it never reports history it does not keep. */
export async function GET(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  if ((await params).operation !== 'health') return Response.json({ error: 'Not found.' }, { status: 404 })
  try { rateLimit(request, 'status') } catch { return Response.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429 }) }
  const checks: Check[] = [{ id: 'website', name: 'Website and app', level: 'operational', detail: 'Pages are loading normally.' }]
  const started = Date.now()
  try {
    const payload = await getPayload({ config })
    await payload.count({ collection: 'admins', overrideAccess: true })
    const ms = Date.now() - started
    checks.push({ id: 'database', name: 'Accounts and records', level: ms > 3000 ? 'degraded' : 'operational', detail: ms > 3000 ? 'Responding slowly.' : 'Your accounts and records are available.' })
  } catch { checks.push({ id: 'database', name: 'Accounts and records', level: 'unavailable', detail: 'We cannot reach our records right now. Do not retry payments; check your balance first.' }) }
  checks.push({ id: 'banking', name: 'Money services', level: isBankingLive() ? 'operational' : 'unavailable', detail: isBankingLive() ? 'Transfers, bill payments and withdrawal requests are switched on.' : 'Money services are switched off for maintenance.' })
  const fx = await getFxSnapshot().catch(() => null)
  const age = fx ? Date.now() - +new Date(fx.updatedAt) : null
  checks.push(!fx ? { id: 'fx', name: 'Exchange rates', level: 'unavailable', detail: 'Rates are not available right now. We do not show estimates.' }
    : age! < 5 * 60_000 ? { id: 'fx', name: 'Exchange rates', level: 'operational', detail: 'Live reference rates, updated within the last 5 minutes.' }
    : { id: 'fx', name: 'Exchange rates', level: 'degraded', detail: `Reference rates are available but the provider last published ${age! < 3_600_000 ? `${Math.round(age! / 60_000)} minutes` : `${Math.round(age! / 3_600_000)} hours`} ago.` })
  checks.push({ id: 'scheduled', name: 'Scheduled transfers', level: isBankingLive() && process.env.SCHEDULER !== 'off' ? 'operational' : 'unavailable', detail: isBankingLive() && process.env.SCHEDULER !== 'off' ? 'Due payments are sent automatically every 15 minutes.' : 'Scheduled transfers are paused.' })
  checks.push({ id: 'email', name: 'Email alerts', level: has('RESEND_API_KEY', 'EMAIL_FROM') ? 'operational' : 'not-set-up', detail: has('RESEND_API_KEY', 'EMAIL_FROM') ? 'Alerts and codes can be sent by email.' : 'Email alerts are not switched on yet. You still see every alert in the app.' })
  checks.push({ id: 'push', name: 'Phone alerts', level: has('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY') ? 'operational' : 'not-set-up', detail: has('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY') ? 'Push alerts can be sent to phones that turned them on.' : 'Phone alerts are not switched on yet.' })
  checks.push({ id: 'whatsapp', name: 'WhatsApp applications', level: has('WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET') ? 'operational' : 'not-set-up', detail: has('WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET') ? 'You can apply by chatting with us on WhatsApp.' : 'WhatsApp applications are not switched on yet. Apply on the website.' })
  checks.push({ id: 'otp', name: 'Sign-in verification codes', level: !otpRequired() ? 'not-set-up' : has('RESEND_API_KEY', 'EMAIL_FROM') || has('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN') ? 'operational' : 'degraded', detail: !otpRequired() ? 'Verification codes are switched off.' : 'Codes are sent when you verify your contact details.' })
  const bad = checks.filter(c => c.level === 'unavailable' || c.level === 'degraded')
  const overall = checks.some(c => c.level === 'unavailable' && ['website', 'database', 'banking'].includes(c.id)) ? 'unavailable' : bad.length ? 'degraded' : 'operational'
  return Response.json({ overall, checkedAt: new Date().toISOString(), checks }, { headers: { 'Cache-Control': 'no-store' } })
}
