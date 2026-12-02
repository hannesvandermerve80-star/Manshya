import { APIError } from 'payload'
import { getPayloadClient } from '@/lib/payload'
import { appAuth } from '@/lib/app-auth'
import { checkOrigin, rateLimit, readJsonObject } from '@/lib/request-security'
import { whatsappNumber, whatsappReady } from '@/lib/whatsapp'
import { claimAccount } from '@/lib/whatsapp-handler'

export const dynamic = 'force-dynamic'
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Tells the website whether to show the "Apply on WhatsApp" button. No settings or secrets are ever returned. */
export async function GET(_request: Request, { params }: { params: Promise<{ operation: string }> }) {
  const { operation } = await params
  if (operation !== 'status') return json({ error: 'Not found.' }, 404)
  const ready = whatsappReady() && whatsappNumber().length >= 8
  return json({ botReady: ready, link: ready ? `https://wa.me/${whatsappNumber()}?text=${encodeURIComponent('Hi, I would like to open a Manshya account')}` : null })
}

export async function POST(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  try {
    const { operation } = await params
    if (operation !== 'claim') return json({ error: 'Not found.' }, 404)
    checkOrigin(request)
    rateLimit(request, 'whatsapp-claim')
    const body = await readJsonObject(request)
    const token = typeof body.token === 'string' ? body.token : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (password.length < 12 || password.length > 128) return json({ error: 'Use a password between 12 and 128 characters.' }, 400)
    const payload = await getPayloadClient()
    const claimed = await claimAccount(payload, token, password)
    if (!claimed) return json({ error: 'This link is not valid any more. Message us on WhatsApp and send WEBSITE for a new one.' }, 400)
    await appAuth.login(claimed.email, password)
    return json({ ok: true })
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('[whatsapp-api]', error instanceof Error ? error.message : error)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
}
