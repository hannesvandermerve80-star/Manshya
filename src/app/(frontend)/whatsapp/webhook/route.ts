import { timingSafeEqual } from 'node:crypto'
import { after } from 'next/server'
import { getPayloadClient } from '@/lib/payload'
import { validSignature, whatsappReady } from '@/lib/whatsapp'
import { handleMessage, parseMessages, sweepSessions } from '@/lib/whatsapp-handler'

export const dynamic = 'force-dynamic'
const MAX_BODY = 1024 * 1024
const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y) }

/** Meta calls this once when the webhook is registered, to prove we own the endpoint. */
export async function GET(request: Request) {
  if (!whatsappReady()) return new Response('Not configured', { status: 503 })
  const q = new URL(request.url).searchParams
  const token = q.get('hub.verify_token') ?? ''
  if (q.get('hub.mode') === 'subscribe' && safeEqual(token, process.env.WHATSAPP_VERIFY_TOKEN!)) return new Response(q.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } })
  return new Response('Forbidden', { status: 403 })
}

export async function POST(request: Request) {
  if (!whatsappReady()) return new Response('Not configured', { status: 503 })
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > MAX_BODY) return new Response('Too large', { status: 413 })
  const raw = await request.text()
  if (raw.length > MAX_BODY) return new Response('Too large', { status: 413 })
  // The signature is checked on the exact bytes received, before anything is parsed or acted on.
  if (!validSignature(raw, request.headers.get('x-hub-signature-256'))) return new Response('Forbidden', { status: 403 })
  let body: unknown
  try { body = JSON.parse(raw) } catch { return new Response('Bad request', { status: 400 }) }
  const messages = parseMessages(body)
  // Answer Meta straight away; the conversation continues after the response so it never times out a delivery.
  after(async () => {
    const payload = await getPayloadClient()
    for (const m of messages) await handleMessage(payload, m).catch(e => console.error('[whatsapp] message failed', e instanceof Error ? e.message : e))
    if (messages.length && Math.random() < 0.05) await sweepSessions(payload)
  })
  return new Response('OK', { status: 200 })
}
