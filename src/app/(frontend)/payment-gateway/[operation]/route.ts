import { APIError, getPayload } from 'payload'
import config from '@payload-config'
import { activeGateway, receiveCredit, receivePayoutResult, validCredit, validPayoutResult } from '@/lib/payment-gateway'
import { rateLimit, readBody } from '@/lib/request-security'

/**
 * Inbound payment provider messages: credit (money received for a customer) and payout-result (a released payout
 * settled or came back). Accepted only through the active gateway adapter (PAYMENT_GATEWAY), which authenticates every
 * message. Without an adapter, every request gets 503 and nothing else is read. Nothing here sends money out.
 */
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
const MAX_BODY = 16_384

export async function POST(request: Request, context: { params: Promise<{ operation: string }> }) {
  try {
    const adapter = activeGateway()
    if (!adapter) return json({ error: 'The payment gateway is not configured.' }, 503)
    const { operation } = await context.params
    // Bounded read: refuses an oversized Content-Length and stops reading past the limit, before any authentication work.
    const raw = (await readBody(request, MAX_BODY)).toString('utf8')
    const parsed = adapter.parse(operation, raw, request.headers)
    if (!parsed.ok) {
      if (parsed.status === 401) rateLimit(request, 'payment-gateway-auth')
      return json({ error: parsed.error }, parsed.status)
    }
    const payload = await getPayload({ config })
    const { message } = parsed
    if (message.operation === 'credit') {
      if (!validCredit({ ...message.data, adapter: adapter.name })) return json({ error: 'The message is not valid.' }, 400)
      return json(await receiveCredit(payload, { ...message.data, adapter: adapter.name }))
    }
    if (!validPayoutResult({ ...message.data, adapter: adapter.name })) return json({ error: 'The message is not valid.' }, 400)
    return json(await receivePayoutResult(payload, { ...message.data, adapter: adapter.name }))
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message }, error.status)
    console.error('Payment gateway error', error instanceof Error ? error.message : error)
    return json({ error: 'The payment message could not be processed.' }, 500)
  }
}
