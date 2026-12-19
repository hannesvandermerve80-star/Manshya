import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { AuthorizeInput } from './card-auth'
import { buildResponse, decodeIso, encodeIso, IsoError, toOperation, type IsoMessage } from './iso8583'

/**
 * Card network adapters. An adapter authenticates a message from the card network (or processor) and turns it into one
 * of the four normalised operations handled by src/lib/card-auth.ts. Exactly one adapter is active, chosen by
 * CARD_NETWORK. Only the sandbox simulator ("mock") exists today: a real processor's adapter is added here once a
 * contract is signed and its credentials are configured as environment variables (never in code).
 */
export type CardNetworkMessage =
  | { operation: 'authorize'; data: Omit<AuthorizeInput, 'adapter'> }
  | { operation: 'capture'; data: { networkReference: string; amount: number } }
  | { operation: 'reverse'; data: { networkReference: string } }
  | { operation: 'refund'; data: { networkReference: string; originalReference: string; amount: number } }
export type Parsed = { ok: true; message: CardNetworkMessage; iso?: IsoMessage } | { ok: true; echo: true; iso: IsoMessage } | { ok: false; status: number; error: string }
/** What the card handlers answered: an outcome object, or an error (status and message). */
export type Answer = { outcome: Record<string, unknown> } | { status: number; error: string }

export interface CardNetworkAdapter {
  name: string
  parse(operation: string, rawBody: string, headers: Headers): Parsed
  /** Format the answer for the network (default: JSON). */
  reply?(parsed: Extract<Parsed, { ok: true }>, answer: Answer): Response
}

const operations = ['authorize', 'capture', 'reverse', 'refund'] as const
const MAX_SKEW_SECONDS = 300

/**
 * HMAC-SHA256 over "<unix seconds>.<operation>.<raw body>", hex. The operation is signed so a valid authorisation
 * cannot be replayed as a capture (or any other operation). Used by the simulator to sign and the adapter to verify.
 */
export const signMockMessage = (secret: string, timestamp: number, operation: string, rawBody: string) => createHmac('sha256', secret).update(`${timestamp}.${operation}.${rawBody}`).digest('hex')

/**
 * Sandbox simulator adapter. Messages are JSON, signed with CARD_NETWORK_WEBHOOK_SECRET (at least 32 characters) in
 * x-card-signature over x-card-timestamp, the operation and the raw body. Refused in production: it is for development and the
 * sandbox environment only. Replays are bounded by the timestamp window and made harmless by idempotent references.
 */
export const mockAdapter: CardNetworkAdapter = {
  name: 'mock',
  parse(operation, rawBody, headers) {
    const secret = process.env.CARD_NETWORK_WEBHOOK_SECRET ?? ''
    if (secret.length < 32) return { ok: false, status: 503, error: 'The card network is not configured.' }
    const ts = Number(headers.get('x-card-timestamp'))
    const sig = headers.get('x-card-signature') ?? ''
    if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) return { ok: false, status: 401, error: 'Invalid signature.' }
    if (!(operations as readonly string[]).includes(operation)) return { ok: false, status: 404, error: 'Unknown operation.' }
    const expected = Buffer.from(signMockMessage(secret, ts, operation, rawBody), 'hex')
    const given = /^[0-9a-f]{64}$/.test(sig) ? Buffer.from(sig, 'hex') : Buffer.alloc(0)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, status: 401, error: 'Invalid signature.' }
    let body: unknown
    try { body = JSON.parse(rawBody) } catch { return { ok: false, status: 400, error: 'The message is not valid JSON.' } }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400, error: 'The message is not valid.' }
    return { ok: true, message: { operation, data: body } as CardNetworkMessage }
  },
}

/** Authenticates a sandbox message: HMAC over timestamp, operation and body (as the mock adapter). */
function verifySandbox(operation: string, rawBody: string, headers: Headers): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.CARD_NETWORK_WEBHOOK_SECRET ?? ''
  if (secret.length < 32) return { ok: false, status: 503, error: 'The card network is not configured.' }
  const ts = Number(headers.get('x-card-timestamp'))
  const sig = headers.get('x-card-signature') ?? ''
  if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) return { ok: false, status: 401, error: 'Invalid signature.' }
  const expected = Buffer.from(signMockMessage(secret, ts, operation, rawBody), 'hex')
  const given = /^[0-9a-f]{64}$/.test(sig) ? Buffer.from(sig, 'hex') : Buffer.alloc(0)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, status: 401, error: 'Invalid signature.' }
  return { ok: true }
}

/** Response code for an answer from the card handlers. */
function codeOf(answer: Answer): { code: string; authId?: string } {
  if ('error' in answer) return { code: answer.status === 404 ? '25' : answer.status === 503 ? 'service_paused' : answer.status === 409 ? '94' : answer.status === 400 ? 'format_error' : 'system_error' }
  const o = answer.outcome
  // Approval code: six characters derived from the operation and its reference, so a repeated message gets the same code.
  const authId = (kind: string) => createHash('sha256').update(`${kind}:${String(o.networkReference ?? '')}`).digest('hex').slice(0, 6).toUpperCase()
  if ('approved' in o) return o.approved ? { code: 'approved', authId: authId('authorize') } : { code: String(o.code ?? '05') }
  for (const k of ['captured', 'reversed', 'refunded']) if (k in o) return o[k] ? { code: 'approved', authId: authId(k) } : { code: String(o.code ?? '05') }
  return { code: 'system_error' }
}

/**
 * ISO 8583 sandbox adapter (CARD_NETWORK=iso8583-sandbox): POST /card-network/iso8583 with one ASCII ISO 8583 message
 * (src/lib/iso8583.ts), signed like the mock adapter. Answers with the ISO response message (text/plain). Refused in
 * production: a live network connection needs the network's own security (MACs, keys) and a signed contract.
 */
export const iso8583SandboxAdapter: CardNetworkAdapter = {
  name: 'iso8583-sandbox',
  parse(operation, rawBody, headers) {
    if (operation !== 'iso8583') return { ok: false, status: 404, error: 'Unknown operation.' }
    const auth = verifySandbox(operation, rawBody, headers)
    if (!auth.ok) return auth
    try {
      const iso = decodeIso(rawBody)
      const op = toOperation(iso)
      if (op.operation === 'echo') return { ok: true, echo: true, iso }
      return { ok: true, message: op as CardNetworkMessage, iso }
    } catch (error) {
      return { ok: false, status: 400, error: error instanceof IsoError ? error.message : 'The message is not valid ISO 8583.' }
    }
  },
  reply(parsed, answer) {
    const iso = parsed.iso!
    const { code, authId } = 'echo' in parsed ? { code: 'approved', authId: undefined } : codeOf(answer)
    return new Response(encodeIso(buildResponse(iso, code, authId)), { headers: { 'Content-Type': 'text/plain; charset=us-ascii', 'Cache-Control': 'no-store' } })
  },
}

const adapters: Record<string, CardNetworkAdapter> = { mock: mockAdapter, 'iso8583-sandbox': iso8583SandboxAdapter }

/** The active adapter, or null when card network messages are not accepted on this deployment. */
export function activeCardNetwork(): CardNetworkAdapter | null {
  const name = (process.env.CARD_NETWORK ?? '').trim().toLowerCase()
  if (!name) return null
  if ((name === 'mock' || name.endsWith('-sandbox')) && process.env.NODE_ENV === 'production') return null
  return adapters[name] ?? null
}
