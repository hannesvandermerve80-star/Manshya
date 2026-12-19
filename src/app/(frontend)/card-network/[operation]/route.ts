import { APIError, getPayload } from 'payload'
import config from '@payload-config'
import { activeCardNetwork } from '@/lib/card-network'
import { handleCardMessage } from '@/lib/card-network-handler'
import { rateLimit, readBody } from '@/lib/request-security'

/**
 * Inbound card network messages: authorize, capture, reverse, refund. Accepted only through the active network
 * adapter (CARD_NETWORK), which authenticates every message. Without an adapter, every request gets 503 and nothing
 * else is read. Card numbers, CVVs and PINs are never part of these messages: cards are identified by processor token.
 */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const MAX_BODY = 16_384

export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    const adapter = activeCardNetwork()
    if (!adapter) return json({ error: 'The card network is not configured.' }, 503)
    const { operation } = await context.params
    // Bounded read: refuses an oversized Content-Length and stops reading past the limit, before any authentication work.
    const raw = (await readBody(request, MAX_BODY)).toString('utf8')
    const parsed = adapter.parse(operation, raw, request.headers)
    if (!parsed.ok) {
      if (parsed.status === 401) rateLimit(request, 'card-network-auth')
      return json({ error: parsed.error }, parsed.status)
    }
    const payload = await getPayload({ config })
    const answer = await handleCardMessage(payload, parsed, adapter.name)
    if (adapter.reply) return adapter.reply(parsed, answer)
    if ('error' in answer) return json({ error: answer.error }, answer.status)
    const { httpStatus, ...outcome } = answer.outcome
    return json(outcome, typeof httpStatus === 'number' ? httpStatus : 200)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('Card network error', error instanceof Error ? error.message : error)
    return json({ error: 'The card message could not be processed.' }, 500)
  }
}
