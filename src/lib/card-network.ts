import { createHmac, timingSafeEqual } from 'node:crypto'
import type { AuthorizeInput } from './card-auth'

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
export type Parsed = { ok: true; message: CardNetworkMessage } | { ok: false; status: number; error: string }

export interface CardNetworkAdapter {
  name: string
  parse(operation: string, rawBody: string, headers: Headers): Parsed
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

const adapters: Record<string, CardNetworkAdapter> = { mock: mockAdapter }

/** The active adapter, or null when card network messages are not accepted on this deployment. */
export function activeCardNetwork(): CardNetworkAdapter | null {
  const name = (process.env.CARD_NETWORK ?? '').trim().toLowerCase()
  if (!name) return null
  if (name === 'mock' && process.env.NODE_ENV === 'production') return null
  return adapters[name] ?? null
}
