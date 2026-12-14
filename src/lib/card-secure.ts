/**
 * Cardholder card services (see card, PIN, physical card): checks that do not need the database, kept here so they
 * can be tested on their own. The banking operation adds ownership, App PIN and rate limits.
 */
import { createPublicKey } from 'node:crypto'
import { yymmFromExpiry } from './mastercard/core'

export const cardSecureActions = ['details', 'pin-key', 'pin-set', 'pin-show', 'physical'] as const
export type CardSecureAction = (typeof cardSecureActions)[number]
export const isCardSecureAction = (v: unknown): v is CardSecureAction => typeof v === 'string' && (cardSecureActions as readonly string[]).includes(v)

/**
 * The device's one-time public key: hex X.509 DER of an RSA key of 2048 to 4096 bits. Returned in capitals, as the
 * Customer-Public-Rsa-Key header expects, or null.
 */
export function deviceKeyHex(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 500 || value.length > 1200 || !/^[0-9A-Fa-f]+$/.test(value) || value.length % 2) return null
  try {
    const key = createPublicKey({ key: Buffer.from(value, 'hex'), format: 'der', type: 'spki' })
    const bits = key.asymmetricKeyDetails?.modulusLength ?? 0
    if (key.asymmetricKeyType !== 'rsa' || bits < 2048 || bits > 4096) return null
  } catch { return null }
  return value.toUpperCase()
}

/** A PIN block already encrypted on the device to the processor's key, and the key index it used. */
export function encryptedPinInput(body: Record<string, unknown>): { keyIndex: string; newPinBlock: string } | null {
  const keyIndex = typeof body.keyIndex === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(body.keyIndex) ? body.keyIndex : null
  const block = typeof body.pinBlock === 'string' && /^[0-9a-f]{512,1024}$/.test(body.pinBlock) ? body.pinBlock : null
  return keyIndex && block ? { keyIndex, newPinBlock: block } : null
}

/** Which card states allow each action. */
export function cardSecureProblem(action: CardSecureAction, card: { status?: string | null; processorRef?: string | null; expiry?: string | null; physicalOrderedAt?: string | null }): { status: number; error: string } | null {
  if (!card.processorRef || !yymmFromExpiry(card.expiry)) return { status: 409, error: 'This card is not available here yet.' }
  if (action === 'pin-key' || action === 'pin-set') return ['issued', 'active'].includes(card.status ?? '') ? null : { status: 409, error: 'A PIN can be set on an issued or active card.' }
  if (card.status !== 'active') return { status: 409, error: 'Activate your card first.' }
  if (action === 'physical' && card.physicalOrderedAt) return { status: 409, error: 'Your physical card is already ordered.' }
  return null
}

/** The processor's answer as a message for the customer. Nothing from the processor is echoed. */
export function cardSecureError(action: CardSecureAction, reasonCode: string | undefined): { status: number; error: string } {
  switch (reasonCode) {
    case 'PIN_NOT_FOUND': return { status: 409, error: action === 'physical' ? 'Set your card PIN first.' : 'No PIN is set on this card yet.' }
    case 'CARD_CONTRACT_STATUS_IS_WRONG': return { status: 409, error: 'This card cannot do that right now.' }
    case 'REISSUE_TYPE_NOT_SUPPORTED': return { status: 409, error: 'A physical card cannot be ordered for this card.' }
    case 'REQUEST_VALIDATION': return { status: 400, error: 'That could not be read. Try again.' }
    default: return { status: 502, error: 'The card service did not answer. Try again shortly.' }
  }
}
