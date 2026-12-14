import { createHash } from 'node:crypto'
import { mastercardRequest, type ApiResult, type ProcessingConfig } from './client'

/**
 * Mastercard Processing Core: card issuing. A card is ordered in three calls, each using the id returned by the one
 * before (Mastercard's "Order a Virtual Card" flow): createClient (POST /clients), createAccountContract
 * (POST /accounts), createCardContract (POST /cards). Card status: PUT /cards/{id}/status and PUT /cards/{id}/active.
 * Full card numbers (PANs), CVC2 and PINs are never requested or stored by Manshya's server.
 */
type Id = number
const isId = (v: unknown): v is Id => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1
/** The new resource's id from the body ({clientId: …}) or, failing that, the Location header (/clients/123). */
function idFrom(r: Extract<ApiResult<Record<string, unknown> | null>, { ok: true }>, key: string): Id | null {
  const v = r.data?.[key]
  if (isId(v)) return v
  const m = r.location?.match(/\/(\d{1,18})\/?$/)
  return m ? Number(m[1]) : null
}
export class MastercardError extends Error {
  step: string; status: number; reasonCode: string
  constructor(step: string, status: number, reasonCode: string, description: string) { super(`${step}: ${reasonCode} (${description})`); this.step = step; this.status = status; this.reasonCode = reasonCode }
}
async function create(config: ProcessingConfig, step: string, path: string, body: unknown, key: string, idempotencyKey: string): Promise<Id> {
  const r = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'POST', path, body, idempotencyKey })
  if (!r.ok) throw new MastercardError(step, r.status, r.reasonCode, r.description)
  const id = idFrom(r, key)
  if (!id) throw new MastercardError(step, r.status, 'NO_IDENTIFIER', `The response had no ${key}.`)
  return id
}

/**
 * Embossing rules: capital letters and spaces only, title + first + last name at most 26 characters (a long first
 * name is shortened to its initial, then the whole line is cut). Accents are removed (É → E).
 */
export function embossedName(fullName: string): { firstName: string; lastName: string } {
  // Split on spaces first so a hyphenated surname (Mwanza-Banda) stays the surname, then keep only capitals.
  const tokens = fullName.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().split(/\s+/).map(t => t.replace(/[^A-Z]+/g, ' ').trim()).filter(Boolean)
  const parts = tokens.slice(0, -1).flatMap(t => t.split(' '))
  let lastName = (tokens.at(-1) ?? 'CARDHOLDER').slice(0, 26)
  let firstName = parts.join(' ')
  if (`${firstName} ${lastName}`.trim().length > 26) firstName = parts.map(p => p[0]).join(' ')
  if (`${firstName} ${lastName}`.trim().length > 26) firstName = (parts[0] ?? '').slice(0, Math.max(0, 25 - lastName.length))
  if (!lastName) lastName = 'CARDHOLDER'
  return { firstName: firstName.trim(), lastName }
}

/** A stable Idempotency-Key (UUID format) for one step of one card order, so a retry never creates a second record. */
export const idempotencyKey = (cardReference: string, step: string) => {
  const h = createHash('sha256').update(`manshya:${cardReference}:${step}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** Mastercard's expiry (YYMM) as Manshya's MM/YY. */
export const expiryFromYymm = (yymm: unknown) => (typeof yymm === 'string' && /^\d{2}(0[1-9]|1[0-2])$/.test(yymm) ? `${yymm.slice(2)}/${yymm.slice(0, 2)}` : null)
/** The last 4 digits of a masked PAN such as 123456______3456. */
export const last4FromMasked = (pan: unknown) => (typeof pan === 'string' && /\d{4}$/.test(pan) ? pan.slice(-4) : null)

export type IssueSettings = { clientPrefix: string; clientType: string; accountProductCode: string; cardProductCode: string; currency: string }
export function issueSettings(env: NodeJS.ProcessEnv = process.env): { ok: true; settings: IssueSettings } | { ok: false; reason: string } {
  const accountProductCode = env.MASTERCARD_ACCOUNT_PRODUCT_CODE?.trim(), cardProductCode = env.MASTERCARD_CARD_PRODUCT_CODE?.trim()
  if (!accountProductCode || !cardProductCode) return { ok: false, reason: 'MASTERCARD_ACCOUNT_PRODUCT_CODE and MASTERCARD_CARD_PRODUCT_CODE are required (from Mastercard Processing onboarding).' }
  const clientPrefix = (env.MASTERCARD_CLIENT_PREFIX ?? 'MNS_').trim(), clientType = (env.MASTERCARD_CLIENT_TYPE ?? 'PR').trim(), currency = (env.MASTERCARD_CURRENCY ?? 'ZMW').trim().toUpperCase()
  if (!/^[A-Z0-9_]{1,8}$/.test(clientPrefix)) return { ok: false, reason: 'MASTERCARD_CLIENT_PREFIX must be 1 to 8 capital letters, digits or _.' }
  if (!['PR', 'PNR', 'CR', 'CNR'].includes(clientType)) return { ok: false, reason: 'MASTERCARD_CLIENT_TYPE must be PR, PNR, CR or CNR.' }
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, reason: 'MASTERCARD_CURRENCY must be an ISO 4217 code.' }
  if (accountProductCode.length > 32 || cardProductCode.length > 32) return { ok: false, reason: 'Product codes are at most 32 characters.' }
  return { ok: true, settings: { clientPrefix, clientType, accountProductCode, cardProductCode, currency } }
}

export type IssuedContract = { clientId: Id; accountContractId: Id; cardContractId: Id; last4: string; expiry: string }

/**
 * Order a virtual card. Reuses the customer's client and the account's account contract when Manshya already has them
 * (from an earlier card), so a customer is one client and an account one account contract at Mastercard.
 */
export async function orderCard(config: ProcessingConfig, settings: IssueSettings, input: { cardReference: string; customerId: string | number; holderName: string; accountNumber: string; existingClientId?: Id | null; existingAccountContractId?: Id | null }): Promise<IssuedContract> {
  const embossed = embossedName(input.holderName)
  const clientId = input.existingClientId ?? await create(config, 'createClient', '/clients', {
    clientNumber: `${settings.clientPrefix}${input.customerId}`.slice(0, 32),
    clientType: settings.clientType,
    embossedData: embossed,
  }, 'clientId', idempotencyKey(input.cardReference, 'client'))
  const accountContractId = input.existingAccountContractId ?? await create(config, 'createAccountContract', '/accounts', {
    accountContractData: { accountContractNumber: `${settings.clientPrefix}${input.accountNumber}`.slice(0, 32), productCode: settings.accountProductCode, clientId, currency: settings.currency, cbsNumber: input.accountNumber },
  }, 'accountContractId', idempotencyKey(input.cardReference, 'account'))
  const cardContractId = await create(config, 'createCardContract', '/cards', {
    accountContractId,
    clientId,
    cardContract: { productCode: settings.cardProductCode, cbsNumber: input.cardReference, embossedData: embossed },
  }, 'cardContractId', idempotencyKey(input.cardReference, 'card'))
  const card = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'GET', path: `/cards/${cardContractId}` })
  if (!card.ok) throw new MastercardError('getCardContract', card.status, card.reasonCode, card.description)
  const last4 = last4FromMasked(card.data?.cardContractNumber), expiry = expiryFromYymm(card.data?.cardExpiryDate)
  if (!last4 || !expiry) throw new MastercardError('getCardContract', card.status, 'INCOMPLETE_CARD', 'The card was created but its last 4 digits or expiry were not returned.')
  return { clientId, accountContractId, cardContractId, last4, expiry }
}

export type CardStatus = 'active' | 'blocked' | 'lost' | 'cancelled'
/** Manshya status to the issuer's CMS status code. Codes are configured per issuer at onboarding; defaults are the generic ones. */
export function statusCode(status: CardStatus, env: NodeJS.ProcessEnv = process.env): string {
  const defaults: Record<CardStatus, string> = { active: '00', blocked: '05', lost: '41', cancelled: '57' }
  const configured = env[`MASTERCARD_STATUS_${status.toUpperCase()}`]?.trim()
  return configured && /^[A-Za-z0-9]{1,5}$/.test(configured) ? configured : defaults[status]
}

export async function setCardStatus(config: ProcessingConfig, cardContractId: Id, status: CardStatus, reason: string) {
  const r = await mastercardRequest<null>(config, 'core', { method: 'PUT', path: `/cards/${cardContractId}/status`, body: { statusCode: statusCode(status), reason: reason.slice(0, 128) } })
  if (!r.ok) throw new MastercardError('changeCardContractStatus', r.status, r.reasonCode, r.description)
}
export async function activateCard(config: ProcessingConfig, cardContractId: Id) {
  const r = await mastercardRequest<null>(config, 'core', { method: 'PUT', path: `/cards/${cardContractId}/active`, body: { activated: true } })
  if (!r.ok) throw new MastercardError('activateCard', r.status, r.reasonCode, r.description)
}

/**
 * Manshya's processor reference for a Mastercard Processing card: mpc:<clientId>.<accountContractId>.<cardContractId>.
 * In the sandbox, whose mock answers return the same ids for every order, the card reference is appended so each
 * Manshya card keeps a unique reference.
 */
export const processorRefFor = (c: Pick<IssuedContract, 'clientId' | 'accountContractId' | 'cardContractId'>, sandboxCardReference?: string) =>
  `mpc:${c.clientId}.${c.accountContractId}.${c.cardContractId}${sandboxCardReference ? `:${sandboxCardReference}` : ''}`
export function parseProcessorRef(ref: unknown): { clientId: Id; accountContractId: Id; cardContractId: Id } | null {
  const m = typeof ref === 'string' ? ref.match(/^mpc:(\d{1,18})\.(\d{1,18})\.(\d{1,18})(?::[A-Z0-9-]{1,40})?$/) : null
  return m ? { clientId: Number(m[1]), accountContractId: Number(m[2]), cardContractId: Number(m[3]) } : null
}

// ---------------------------------------------------------------------------------------------------------------------
// Cardholder-only data. Card number, CVC2 and PIN are returned by Mastercard Processing encrypted with a one-time RSA
// key generated in the customer's app (Customer-Public-Rsa-Key: hex DER), so Manshya's server only relays ciphertext.
// A new PIN is sent as an ISO 9564 format 1 PIN block encrypted in the app with Mastercard's current public key.
// ---------------------------------------------------------------------------------------------------------------------
const HEX = /^[0-9A-Fa-f]+$/
/** A ciphertext field from Mastercard: hex, bounded, or null. */
const cipher = (v: unknown, max = 4096) => (typeof v === 'string' && v.length > 0 && v.length <= max && HEX.test(v) ? v : null)

/** Manshya's MM/YY as Mastercard's YYMM. */
export const yymmFromExpiry = (mmyy: string | null | undefined) => (typeof mmyy === 'string' && /^(0[1-9]|1[0-2])\/\d{2}$/.test(mmyy) ? `${mmyy.slice(3)}${mmyy.slice(0, 2)}` : null)

export type EncryptedCardDetails = { encryptedCardContractNumber: string; encryptedCardVerificationCode: string; cardExpiryDate: string }
/** The card number (GET /cards/{id}) and CVC2 (POST …/card-verification-codes/searches), both encrypted to the app's key. */
export async function getEncryptedCardDetails(config: ProcessingConfig, cardContractId: Id, customerKeyHex: string, cardExpiryDate: string): Promise<EncryptedCardDetails> {
  const headers = { 'Customer-Public-Rsa-Key': customerKeyHex }
  const card = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'GET', path: `/cards/${cardContractId}?fields=encryptedCardContractNumber,cardExpiryDate`, headers })
  if (!card.ok) throw new MastercardError('getCardContract', card.status, card.reasonCode, card.description)
  const cvc = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'POST', path: `/cards/${cardContractId}/card-verification-codes/searches`, body: { cardExpiryDate }, headers })
  if (!cvc.ok) throw new MastercardError('getCvc', cvc.status, cvc.reasonCode, cvc.description)
  const pan = cipher(card.data?.encryptedCardContractNumber), code = cipher(cvc.data?.encryptedCardVerificationCode ?? cvc.data?.ecnryptedCardVerificationCode)
  // Only ciphertext is ever relayed: a response carrying the card number or CVC2 in clear is refused, not forwarded.
  if (!pan || !code) throw new MastercardError('getCardDetails', 200, 'NOT_ENCRYPTED', 'The card details were not returned encrypted to the app key.')
  return { encryptedCardContractNumber: pan, encryptedCardVerificationCode: code, cardExpiryDate: typeof card.data?.cardExpiryDate === 'string' ? card.data.cardExpiryDate : cardExpiryDate }
}

/** Mastercard Processing's current RSA key for PIN blocks (rotated about every 15 minutes): GET /public-keys. */
export async function getPinPublicKey(config: ProcessingConfig): Promise<{ keyIndex: string; publicRsaKey: string }> {
  const r = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'GET', path: '/public-keys?data_type_to_secure=PIN_BLOCK' })
  if (!r.ok) throw new MastercardError('getPublicRsaKey', r.status, r.reasonCode, r.description)
  const keyIndex = typeof r.data?.keyIndex === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.data.keyIndex) ? r.data.keyIndex : null
  const publicRsaKey = cipher(r.data?.publicRsaKey, 2048)
  if (!keyIndex || !publicRsaKey) throw new MastercardError('getPublicRsaKey', r.status, 'INVALID_KEY', 'No usable PIN key was returned.')
  return { keyIndex, publicRsaKey }
}

/** Set the card's PIN: PUT /cards/{id}/pin with the Key-Index used and the encrypted ISO 9564-1 format 1 PIN block. */
export async function setPin(config: ProcessingConfig, cardContractId: Id, input: { keyIndex: string; newPinBlock: string; cardExpiryDate: string }) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(input.keyIndex) || !cipher(input.newPinBlock, 2048)) throw new MastercardError('setPin', 400, 'REQUEST_VALIDATION', 'Invalid PIN block or key index.')
  const r = await mastercardRequest<null>(config, 'core', { method: 'PUT', path: `/cards/${cardContractId}/pin`, headers: { 'Key-Index': input.keyIndex }, body: { newPinBlock: input.newPinBlock, cardExpiryDate: input.cardExpiryDate } })
  if (!r.ok) throw new MastercardError('setPin', r.status, r.reasonCode, r.description)
}

export type EncryptedPin = { encryptedCardContractNumber: string; encryptedZpk: string; encryptedPinBlock: string }
/** Display the PIN: POST /cards/{id}/pins/searches; card number and ZPK come encrypted to the app's key. */
export async function getEncryptedPin(config: ProcessingConfig, cardContractId: Id, customerKeyHex: string, cardExpiryDate: string): Promise<EncryptedPin> {
  const r = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'POST', path: `/cards/${cardContractId}/pins/searches`, headers: { 'Customer-Public-Rsa-Key': customerKeyHex }, body: { cardExpiryDate } })
  if (!r.ok) throw new MastercardError('getPin', r.status, r.reasonCode, r.description)
  const pan = cipher(r.data?.encryptedCardContractNumber), zpk = cipher(r.data?.encryptedZpk), block = cipher(r.data?.encryptedPinBlock, 64)
  if (!pan || !zpk || !block) throw new MastercardError('getPin', 200, 'NOT_ENCRYPTED', 'The PIN was not returned encrypted to the app key.')
  return { encryptedCardContractNumber: pan, encryptedZpk: zpk, encryptedPinBlock: block }
}

/** Order a physical card to the virtual card (POST /cards/{id}/plastics, reissueType REISSUE). A PIN must be set first. */
export async function orderPhysicalCard(config: ProcessingConfig, cardContractId: Id, cardReference: string): Promise<{ newCardExpiryDate: string | null; newSequenceNumber: string | null }> {
  const r = await mastercardRequest<Record<string, unknown> | null>(config, 'core', { method: 'POST', path: `/cards/${cardContractId}/plastics`, body: { reissueType: 'REISSUE', newCbsNumber: `${cardReference}-P`.slice(0, 64) }, idempotencyKey: idempotencyKey(cardReference, 'physical') })
  if (!r.ok) throw new MastercardError('orderPlastic', r.status, r.reasonCode, r.description)
  const exp = r.data?.newCardExpiryDate, seq = r.data?.newSequenceNumber
  return { newCardExpiryDate: typeof exp === 'string' ? exp : null, newSequenceNumber: typeof seq === 'string' || typeof seq === 'number' ? String(seq) : null }
}
