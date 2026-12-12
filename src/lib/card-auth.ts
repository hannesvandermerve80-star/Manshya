import { createHash, randomUUID } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { startOfLusakaDay } from './atm'
import { inLedgerTransaction, limits, payoutsPaused, placeHold, postCardEntry, raiseFlag, releaseHold, requireBankingLive, riskLimits } from './ledger'
import { looksLikeStructuring, outflowRefusal } from './compliance'

/**
 * Card payment processing, independent of any card network. A network adapter (src/lib/card-network.ts) turns the
 * network's messages into these calls. Every operation:
 * - runs under the ledger lock in one database transaction, so holds, postings and records move together;
 * - is idempotent on the network's reference: a repeated message returns the first outcome and changes nothing;
 * - identifies the card by the processor's token only. No card number, CVV or PIN reaches this code.
 *
 * Money flow: an approved authorisation places a hold (available balance falls, balance does not). A capture posts
 * the debit against card scheme settlement payable (2400) and closes the hold; any uncaptured remainder is freed.
 * A reversal releases the hold. A refund credits the customer against 2400.
 */

export type CardChannel = 'pos' | 'contactless' | 'online' | 'atm'
export type AuthorizeInput = {
  networkReference: string; cardToken: string; amount: number; currency: string
  merchant: { name: string; category?: string; country: string }; channel: CardChannel; adapter: string
}
export type CardOutcome = { approved: boolean; code: string; networkReference: string; status: string }

export const declineCodes = [
  'invalid_request', 'unknown_card', 'card_not_active', 'account_not_active', 'currency_not_supported', 'atm_not_supported',
  'online_disabled', 'contactless_disabled', 'international_disabled', 'daily_limit', 'insufficient_funds', 'service_paused',
  'kyc_limit', 'compliance_review',
] as const

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
const holdDays = () => Math.min(Math.max(Number(process.env.CARD_HOLD_DAYS || 7), 1), 30)
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
// `approved` and `code` are the first decision, which never changes; `status` is where the payment stands now (for
// example "reversed" after an approved authorisation was reversed). A sender must read both.
const outcome = (tx: { status?: string | null; declineReason?: string | null; networkReference: string }): CardOutcome =>
  ({ approved: tx.status !== 'declined', code: tx.status === 'declined' ? (tx.declineReason ?? 'declined') : 'approved', networkReference: tx.networkReference, status: tx.status ?? 'declined' })

async function findTx(payload: Payload, req: Partial<PayloadRequest>, networkReference: string) {
  return (await payload.find({ collection: 'card-transactions', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { networkReference: { equals: networkReference } } })).docs[0]
}

/** Card purchases authorised today (Lusaka time; counted by the day of authorisation), for the daily card limit. */
async function spentToday(payload: Payload, req: Partial<PayloadRequest>, cardId: number | string) {
  let total = 0
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'card-transactions', req: req as PayloadRequest, depth: 0, limit: 200, page, overrideAccess: true, select: { amount: true, capturedAmount: true, status: true },
      where: { and: [{ card: { equals: cardId } }, { kind: { equals: 'purchase' } }, { status: { in: ['authorized', 'captured', 'refunded'] } }, { createdAt: { greater_than_equal: startOfLusakaDay() } }] } })
    for (const t of res.docs) total += t.status === 'authorized' ? (t.amount ?? 0) : (t.capturedAmount ?? 0)
    if (!res.hasNextPage) break
  }
  return total
}

export function validAuthorize(input: Partial<AuthorizeInput>): input is AuthorizeInput {
  return typeof input.networkReference === 'string' && /^[A-Za-z0-9._:-]{6,64}$/.test(input.networkReference)
    && typeof input.cardToken === 'string' && input.cardToken.length >= 6 && input.cardToken.length <= 80
    && Number.isSafeInteger(input.amount) && (input.amount ?? 0) > 0 && (input.amount ?? 0) <= 100_000_000
    && typeof input.currency === 'string' && /^[A-Z]{3}$/.test(input.currency)
    && !!input.merchant && typeof input.merchant.name === 'string' && input.merchant.name.trim().length > 0
    && typeof input.merchant.country === 'string' && /^[A-Z]{2}$/.test(input.merchant.country)
    && (input.merchant.category === undefined || (typeof input.merchant.category === 'string' && /^\d{4}$/.test(input.merchant.category)))
    && typeof input.channel === 'string' && ['pos', 'contactless', 'online', 'atm'].includes(input.channel)
}

/** Approve (placing a hold) or decline a purchase. A repeated network reference returns the first answer. */
export async function authorizeCardPayment(payload: Payload, input: AuthorizeInput): Promise<CardOutcome> {
  requireBankingLive()
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const cards = (await payload.find({ collection: 'cards', req: r, depth: 0, limit: 2, overrideAccess: true, where: { processorRef: { equals: input.cardToken } } })).docs
    const card = cards.length === 1 ? cards[0] : undefined
    // A repeated reference gets the first answer only if it is the same purchase (same card and amount). Anything else
    // reusing the reference is refused: it must not borrow another message's approval.
    const existing = await findTx(payload, req, input.networkReference)
    if (existing) {
      // Same card (an unknown-card decline has none, and replays even if the token was bound since), amount, currency,
      // channel and merchant. Anything else reusing the reference is a different message.
      // The same token as the first message (by fingerprint), so an unknown-card decline also stays tied to its token.
      const sameCard = existing.cardTokenHash ? existing.cardTokenHash === tokenHash(input.cardToken) : String(idOf(existing.card) ?? '') === String(card?.id ?? '')
      const same = existing.kind === 'purchase' && sameCard && existing.amount === input.amount && existing.currency === input.currency
        && existing.channel === input.channel && existing.merchantCountry === input.merchant.country && existing.merchantName === input.merchant.name.trim().slice(0, 120)
        && (existing.merchantCategory ?? null) === (input.merchant.category ?? null)
      if (!same) throw new APIError('This network reference was already used for a different message.', 409)
      // An approval whose hold has since expired no longer holds funds: say so instead of "authorized".
      if (existing.status === 'authorized' && existing.hold) {
        const hold = await payload.findByID({ collection: 'holds', id: idOf(existing.hold), req: r, depth: 0, overrideAccess: true })
        if (hold.status !== 'active' || new Date(hold.expiresAt) <= new Date()) return { ...outcome(existing), status: 'expired' }
      }
      return outcome(existing)
    }
    const base = {
      networkReference: input.networkReference, kind: 'purchase' as const, amount: input.amount, currency: input.currency,
      merchantName: input.merchant.name.trim().slice(0, 120), merchantCategory: input.merchant.category, merchantCountry: input.merchant.country,
      channel: input.channel, adapter: input.adapter, cardTokenHash: tokenHash(input.cardToken), card: card?.id, account: card ? idOf(card.account) : undefined, owner: card ? idOf(card.owner) : undefined,
    }
    const decline = async (code: (typeof declineCodes)[number]) =>
      outcome(await payload.create({ collection: 'card-transactions', req: r, depth: 0, overrideAccess: true, data: { ...base, status: 'declined', declineReason: code } as never }))

    if (!card) return decline('unknown_card')
    // While payouts are paused no new card commitment is made; captures, reversals and refunds still complete.
    if (payoutsPaused()) return decline('service_paused')
    if (card.status !== 'active') return decline('card_not_active')
    if (input.currency !== 'ZMW') return decline('currency_not_supported')
    if (input.channel === 'atm') return decline('atm_not_supported')
    if (input.channel === 'online' && card.onlineEnabled === false) return decline('online_disabled')
    if (input.channel === 'contactless' && card.contactlessEnabled === false) return decline('contactless_disabled')
    if (input.merchant.country !== 'ZM' && card.internationalEnabled !== true) return decline('international_disabled')
    const dailyLimit = card.dailyLimit ?? limits().perDay
    if (await spentToday(payload, req, card.id) + input.amount > dailyLimit) return decline('daily_limit')
    // The customer's KYC level limits and any open compliance check, across all their accounts and channels.
    const refusal = await outflowRefusal(payload, req, idOf(card.owner), input.amount)
    if (refusal) return decline(refusal.code === 'compliance_review' ? 'compliance_review' : 'kyc_limit')
    const structuring = await looksLikeStructuring(payload, req, idOf(card.owner), input.amount, riskLimits().largeAmount)
    let hold
    try {
      hold = await placeHold(payload, req, { accountId: idOf(card.account), amount: input.amount, sourceReference: input.networkReference, expiresAt: new Date(Date.now() + holdDays() * 86_400_000) })
    } catch (error) {
      if (error instanceof APIError && error.status === 409) return decline(error.message === 'Insufficient funds.' ? 'insufficient_funds' : 'account_not_active')
      throw error
    }
    // Monitoring sees card payments too: approved authorisations only (a declined or repeated message raises nothing).
    if (structuring) await raiseFlag(payload, req, idOf(card.account), 'structuring', `Several payments out today just under the large-amount threshold; latest a card payment of ${input.amount} ngwee at ${input.merchant.name} (${input.networkReference})`, input.networkReference)
    return outcome(await payload.create({ collection: 'card-transactions', req: r, depth: 0, overrideAccess: true, data: { ...base, status: 'authorized', hold: hold.id } as never }))
  })
}

/**
 * Capture an authorised purchase for up to the authorised amount: posts the debit and closes the hold (an uncaptured
 * remainder is freed). Once only. A capture after the hold expired is refused: the authorisation is reversed.
 */
export async function captureCardPayment(payload: Payload, input: { networkReference: string; amount: number }) {
  requireBankingLive()
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new APIError('Enter a valid amount.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const tx = await findTx(payload, req, input.networkReference)
    if (!tx || tx.kind !== 'purchase') throw new APIError('Unknown card authorisation.', 404)
    if (tx.status === 'captured' || tx.status === 'refunded') {
      if (tx.capturedAmount === input.amount) return { captured: true, networkReference: tx.networkReference, ledgerReference: tx.ledgerReference }
      throw new APIError('This card payment has already been captured.', 409)
    }
    // A capture that already failed because the authorisation had expired replays that outcome.
    if (tx.status === 'reversed' && tx.declineReason === 'authorization_expired') return { captured: false, code: 'authorization_expired', networkReference: tx.networkReference }
    if (tx.status !== 'authorized') throw new APIError(`This card authorisation is ${tx.status}: it cannot be captured.`, 409)
    if (input.amount > tx.amount) throw new APIError('A capture cannot be more than the amount authorised.', 409)
    const hold = await payload.findByID({ collection: 'holds', id: idOf(tx.hold), req: r, depth: 0, overrideAccess: true })
    if (hold.status !== 'active' || new Date(hold.expiresAt) <= new Date()) {
      await releaseHold(payload, req, hold.id)
      await payload.update({ collection: 'card-transactions', id: tx.id, req: r, depth: 0, overrideAccess: true, data: { status: 'reversed', declineReason: 'authorization_expired' } })
      return { captured: false, code: 'authorization_expired', networkReference: tx.networkReference }
    }
    const entry = await postCardEntry(payload, req, { kind: 'card-purchase', accountId: idOf(tx.account), amount: input.amount, holdId: hold.id, networkReference: tx.networkReference, merchantName: tx.merchantName ?? 'Card payment' })
    await payload.update({ collection: 'card-transactions', id: tx.id, req: r, depth: 0, overrideAccess: true, data: { status: 'captured', capturedAmount: input.amount, ledgerReference: entry.reference } })
    return { captured: true, networkReference: tx.networkReference, ledgerReference: entry.reference }
  })
}

/** Reverse (void) an authorisation that has not been captured: the hold is released. Repeating it changes nothing. */
export async function reverseCardAuthorization(payload: Payload, input: { networkReference: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, undefined, async req => {
    const tx = await findTx(payload, req, input.networkReference)
    if (!tx || tx.kind !== 'purchase') throw new APIError('Unknown card authorisation.', 404)
    if (tx.status === 'reversed' || tx.status === 'declined') return { reversed: true, networkReference: tx.networkReference }
    if (tx.status !== 'authorized') throw new APIError('This card payment has been captured: send a refund instead.', 409)
    await releaseHold(payload, req, idOf(tx.hold))
    await payload.update({ collection: 'card-transactions', id: tx.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { status: 'reversed' } })
    return { reversed: true, networkReference: tx.networkReference }
  })
}

/**
 * Refund all or part of a captured purchase to the customer's account. The refunds on one purchase can never add up
 * to more than was captured. A repeated refund reference returns the first result.
 */
export async function refundCardPayment(payload: Payload, input: { networkReference: string; originalReference: string; amount: number; adapter: string }) {
  requireBankingLive()
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) throw new APIError('Enter a valid amount.', 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const again = await findTx(payload, req, input.networkReference)
    if (again) {
      if (again.kind === 'refund' && again.originalReference === input.originalReference && again.amount === input.amount) return { refunded: true, networkReference: again.networkReference, ledgerReference: again.ledgerReference }
      throw new APIError('This network reference was already used for a different message.', 409)
    }
    const original = await findTx(payload, req, input.originalReference)
    if (!original || original.kind !== 'purchase') throw new APIError('Unknown card payment to refund.', 404)
    if (original.status !== 'captured' && original.status !== 'refunded') throw new APIError('Only a captured card payment can be refunded.', 409)
    const refunded = (original.refundedAmount ?? 0) + input.amount
    if (refunded > (original.capturedAmount ?? 0)) throw new APIError('Refunds cannot add up to more than the card payment.', 409)
    const entry = await postCardEntry(payload, req, { kind: 'card-refund', accountId: idOf(original.account), amount: input.amount, networkReference: input.networkReference, merchantName: original.merchantName ?? 'Card refund' })
    await payload.create({ collection: 'card-transactions', req: r, depth: 0, overrideAccess: true, data: {
      networkReference: input.networkReference, kind: 'refund', amount: input.amount, capturedAmount: input.amount, currency: 'ZMW', status: 'refunded', originalReference: original.networkReference,
      card: idOf(original.card), account: idOf(original.account), owner: idOf(original.owner), merchantName: original.merchantName, merchantCategory: original.merchantCategory, merchantCountry: original.merchantCountry,
      channel: original.channel, ledgerReference: entry.reference, adapter: input.adapter,
    } as never })
    await payload.update({ collection: 'card-transactions', id: original.id, req: r, depth: 0, overrideAccess: true, data: { refundedAmount: refunded, status: refunded === original.capturedAmount ? 'refunded' : 'captured' } })
    return { refunded: true, networkReference: input.networkReference, ledgerReference: entry.reference }
  })
}

export const newNetworkReference = () => `SIM-${randomUUID()}`
