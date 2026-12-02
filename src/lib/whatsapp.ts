import { createHmac, timingSafeEqual } from 'node:crypto'

/** WhatsApp Business Cloud API client. Every call is a no-op error until the four settings below exist. */
const base = () => (process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com/v21.0').replace(/\/$/, '')
export const whatsappReady = () => Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_APP_SECRET && process.env.WHATSAPP_VERIFY_TOKEN)
/** The public number people chat with, digits only with country code, for example 260955548500. */
export const whatsappNumber = () => (process.env.WHATSAPP_NUMBER ?? '').replace(/\D/g, '')

/** Meta signs every webhook with the app secret. Anything else is refused. */
export function validSignature(raw: string, header: string | null) {
  const secret = process.env.WHATSAPP_APP_SECRET
  if (!secret || !header?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', secret).update(raw).digest()
  const given = Buffer.from(header.slice(7), 'hex')
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export type Button = { id: string; title: string }
export type Row = { id: string; title: string; description?: string }
export type Reply =
  | { type: 'text'; text: string }
  | { type: 'buttons'; text: string; buttons: Button[] }
  | { type: 'list'; text: string; button: string; rows: Row[] }

async function graph(path: string, init: RequestInit & { json?: unknown } = {}) {
  const response = await fetch(`${base()}/${path}`, {
    ...init, headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, ...(init.json ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    ...(init.json ? { body: JSON.stringify(init.json) } : {}), signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`WhatsApp API returned ${response.status}`)
  return response
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** `to` is the sender's WhatsApp id: country code and number, digits only. */
export async function sendReply(to: string, reply: Reply) {
  const common = { messaging_product: 'whatsapp', to }
  const payload = reply.type === 'text'
    ? { ...common, type: 'text', text: { body: clip(reply.text, 4000), preview_url: true } }
    : reply.type === 'buttons'
      ? { ...common, type: 'interactive', interactive: { type: 'button', body: { text: clip(reply.text, 1000) }, action: { buttons: reply.buttons.slice(0, 3).map(b => ({ type: 'reply', reply: { id: b.id, title: clip(b.title, 20) } })) } } }
      : { ...common, type: 'interactive', interactive: { type: 'list', body: { text: clip(reply.text, 1000) }, action: { button: clip(reply.button, 20), sections: [{ title: 'Choose one', rows: reply.rows.slice(0, 10).map(r => ({ id: r.id, title: clip(r.title, 24), ...(r.description ? { description: clip(r.description, 72) } : {}) })) }] } } }
  await graph(`${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, { method: 'POST', json: payload })
}

/** Downloads a photo or document the person sent. Media links need the same access token and expire quickly. */
export async function downloadMedia(mediaId: string, maxBytes: number) {
  const meta = await (await graph(encodeURIComponent(mediaId))).json() as { url?: string; mime_type?: string; file_size?: number }
  if (!meta.url || !meta.mime_type) throw new Error('Media not available')
  if (meta.file_size && meta.file_size > maxBytes) throw new Error('Media too large')
  const file = await fetch(meta.url, { headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` }, signal: AbortSignal.timeout(30_000) })
  if (!file.ok) throw new Error(`Media download returned ${file.status}`)
  const bytes = Buffer.from(await file.arrayBuffer())
  if (bytes.length > maxBytes) throw new Error('Media too large')
  return { bytes, mime: meta.mime_type.split(';')[0] }
}
