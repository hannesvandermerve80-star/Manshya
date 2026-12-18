import 'server-only'
import { createHash } from 'node:crypto'
import { APIError } from 'payload'

/** In-instance abuse guard; production edge/WAF limits are still recommended. */
const windows = new Map<string, { count: number; expires: number }>()
export function checkOrigin(request: Request) {
  let supplied: URL
  try { supplied = new URL(request.headers.get('origin') || '') }
  catch { throw new APIError('Request origin is not allowed.', 403) }
  if (!['https:', 'http:'].includes(supplied.protocol)) throw new APIError('Request origin is not allowed.', 403)
  const configured = [process.env.FIGMA_PUBLIC_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(Boolean).flatMap(value => {
    try { return [new URL(value!).origin] } catch { return [] }
  })
  // Without a configured site URL, trust the host the client actually addressed.
  // request.url can carry the server's bind address (for example 0.0.0.0) instead.
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim()
  const requestHost = host ? [new URL(`${supplied.protocol}//${host}`).origin] : [new URL(request.url).origin]
  const allowed = configured.length ? configured : requestHost
  if (!allowed.includes(supplied.origin) || supplied.origin !== supplied.href.replace(/\/$/, '')) throw new APIError('Request origin is not allowed.', 403)
}
export function rateLimit(request: Request, operation: string) {
  const now = Date.now()
  for (const [key, value] of windows) if (value.expires < now) windows.delete(key)
  const auth = ['login', 'signup', 'change-password'].includes(operation)
  const sensitive = ['lookup', 'transfer', 'withdraw', 'otp-send', 'otp-verify', 'reset-request', 'reset-confirm', 'bill-pay', 'contact-change-send', 'contact-change-verify', 'address-save', 'beneficiary-save', 'careers-apply', 'careers-track', 'careers-track-upload', 'whatsapp-claim', 'app-unlock', 'app-lock'].includes(operation)
  const limit = operation === 'support' ? 5 : auth ? 12 : sensitive ? 20 : 60
  const duration = operation === 'support' || auth || sensitive ? 10 * 60_000 : 60_000
  // The first x-forwarded-for entry is whatever the caller typed, so it would let anyone dodge the limit by changing it.
  // The platform sets x-real-ip itself; otherwise use the entry its own proxy appended, which is the last one.
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').map(part => part.trim()).filter(Boolean).pop()
  const address = (request.headers.get('x-real-ip') || forwarded || 'unknown').trim().slice(0, 128)
  const key = createHash('sha256').update(`${operation}:${address}`).digest('hex')
  const value = windows.get(key) ?? { count: 0, expires: now + duration }
  value.count += 1
  windows.set(key, value)
  if (windows.size > 2000) windows.delete(windows.keys().next().value!)
  if (value.count > limit) throw new APIError('Too many requests. Please wait a few minutes and try again.', 429)
}
/** The caller's address as the platform reports it (x-real-ip, else the entry its proxy appended last). */
export function clientIp(request: Request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').map(part => part.trim()).filter(Boolean).pop()
  return (request.headers.get('x-real-ip') || forwarded || '').trim().slice(0, 64) || null
}
export async function readBody(request: Request, maxBytes: number) {
  const length = request.headers.get('content-length')
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw new APIError('The request is too large.', 413)
  if (!request.body) throw new APIError('The request body is missing.', 400)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) { await reader.cancel(); throw new APIError('The request is too large.', 413) }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  return Buffer.concat(chunks)
}
export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new APIError('Send JSON data.', 415)
  let value: unknown
  try { value = JSON.parse((await readBody(request, 16 * 1024)).toString('utf8')) }
  catch (error) { if (error instanceof APIError) throw error; throw new APIError('Invalid JSON data.', 400) }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new APIError('Send a JSON object.', 400)
  return value as Record<string, unknown>
}
export async function readMultipart(request: Request, maxBytes = 6 * 1024 * 1024) {
  const contentType = request.headers.get('content-type')
  if (!contentType?.toLowerCase().startsWith('multipart/form-data;')) throw new APIError('Choose a document to upload.', 415)
  const body = await readBody(request, maxBytes)
  try { return await new Response(new Uint8Array(body), { headers: { 'Content-Type': contentType } }).formData() }
  catch { throw new APIError('The upload could not be read. Please choose the file again.', 400) }
}
