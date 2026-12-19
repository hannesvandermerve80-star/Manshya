import { APIError, type Payload } from 'payload'
import { authorizeCardPayment, captureCardPayment, refundCardPayment, reverseCardAuthorization, validAuthorize } from './card-auth'
import type { Answer, Parsed } from './card-network'

/** Runs one normalised operation; errors become an answer so the adapter can format them for its network. */
export async function handleCardMessage(payload: Payload, parsed: Extract<Parsed, { ok: true }>, adapterName: string): Promise<Answer> {
  if ('echo' in parsed) return { outcome: { echo: true } }
  const { message } = parsed
  try {
    if (message.operation === 'authorize') {
      if (!validAuthorize(message.data)) return { outcome: { approved: false, code: 'invalid_request', httpStatus: 400 } }
      return { outcome: await authorizeCardPayment(payload, { ...message.data, adapter: adapterName }) }
    }
    const ref = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9._:-]{6,64}$/.test(v)
    if (message.operation === 'capture') {
      if (!ref(message.data.networkReference) || !Number.isSafeInteger(message.data.amount)) return { status: 400, error: 'The message is not valid.' }
      return { outcome: await captureCardPayment(payload, message.data) }
    }
    if (message.operation === 'reverse') {
      if (!ref(message.data.networkReference)) return { status: 400, error: 'The message is not valid.' }
      return { outcome: await reverseCardAuthorization(payload, message.data) }
    }
    if (!ref(message.data.networkReference) || !ref(message.data.originalReference) || !Number.isSafeInteger(message.data.amount)) return { status: 400, error: 'The message is not valid.' }
    return { outcome: await refundCardPayment(payload, { ...message.data, adapter: adapterName }) }
  } catch (error) {
    if (error instanceof APIError) return { status: error.status, error: error.message }
    throw error
  }
}

