import { APIError, type Payload, type PayloadRequest } from 'payload'
import { startOfLusakaDay } from './atm'
import { currencyOf, formatAmount, moneySetting, type Currency } from './currency'

/**
 * Compliance controls:
 * - KYC levels (basic, standard, enhanced) with a per-transaction and a daily outflow limit for each, across all of a
 *   customer's accounts. Enforced where a customer moves money out: transfers to others, withdrawal requests, bill
 *   payments, cash codes and card authorisations. Money coming in is never refused for KYC reasons.
 * - Sanctions screening of customers against the list compliance maintains. An open match blocks the customer's
 *   outflows (never inflows) until compliance clears it (false positive) or confirms it.
 * - Structuring monitoring: several outflows in a day, each just under the large-amount threshold, raise a flag.
 * Limits are in kwacha in the environment and in ngwee here.
 */

export const kycLevels = ['basic', 'standard', 'enhanced'] as const
export type KycLevel = (typeof kycLevels)[number]

/**
 * KYC limits per level and currency, in major units in the environment (KYC_BASIC_PER_TX_ZMW, KYC_BASIC_PER_TX_ZAR, ...)
 * and in minor units here. A customer's rand and kwacha outflows are limited separately, each against its own currency's
 * limits. The rand defaults are placeholders for compliance to set.
 */
export const kycLimits = (level: KycLevel, currency: Currency = 'ZMW') => ({
  basic: { perTransaction: moneySetting('KYC_BASIC_PER_TX', currency, { ZMW: 1_000, ZAR: 750 }), daily: moneySetting('KYC_BASIC_DAILY', currency, { ZMW: 2_000, ZAR: 1_500 }) },
  standard: { perTransaction: moneySetting('KYC_STANDARD_PER_TX', currency, { ZMW: 20_000, ZAR: 15_000 }), daily: moneySetting('KYC_STANDARD_DAILY', currency, { ZMW: 50_000, ZAR: 40_000 }) },
  enhanced: { perTransaction: moneySetting('KYC_ENHANCED_PER_TX', currency, { ZMW: 200_000, ZAR: 150_000 }), daily: moneySetting('KYC_ENHANCED_DAILY', currency, { ZMW: 500_000, ZAR: 400_000 }) },
}[level])

/** The customer's accounts in one currency (any status): outflow totals and patterns are counted per currency. */
async function accountIdsIn(payload: Payload, req: Partial<PayloadRequest> | undefined, ownerId: number | string, currency: Currency) {
  const res = await payload.find({ collection: 'accounts', req: req as PayloadRequest, depth: 0, limit: 50, pagination: false, overrideAccess: true, select: { currency: true }, where: { owner: { equals: ownerId } } })
  return res.docs.filter(a => currencyOf(a.currency) === currency).map(a => a.id)
}

/** Postings that take money out of the customer's hands (moving money between their own accounts is not an outflow). */
const outflowTypes = ['transfer-out', 'withdrawal', 'payment', 'card-purchase'] as const

/**
 * What a customer has moved out today (Lusaka time), across all their accounts: posted outflows plus funds still held
 * for outflows started today and not yet expired (card authorisations, withdrawal requests, bill payments, Cash Send). A held amount that is later
 * posted is counted once: the hold closes when it is captured.
 */
export async function outflowToday(payload: Payload, req: Partial<PayloadRequest> | undefined, ownerId: number | string, excludeHoldId?: number | string, currency: Currency = 'ZMW') {
  const since = startOfLusakaDay()
  let total = 0
  const ids = await accountIdsIn(payload, req, ownerId, currency)
  if (!ids.length) return 0
  for (const [collection, where] of [
    ['transactions', { and: [{ owner: { equals: ownerId } }, { account: { in: ids } }, { direction: { equals: 'debit' } }, { type: { in: [...outflowTypes] } }, { createdAt: { greater_than_equal: since } }] }],
    // An expired hold reserves nothing (it can no longer be spent or captured), so it no longer counts as outflow.
    ['holds', { and: [{ owner: { equals: ownerId } }, { account: { in: ids } }, { status: { equals: 'active' } }, { createdAt: { greater_than_equal: since } }, { expiresAt: { greater_than: new Date().toISOString() } }, ...(excludeHoldId !== undefined ? [{ id: { not_equals: excludeHoldId } }] : [])] }],
  ] as const) {
    for (let page = 1; ; page++) {
      const res = await payload.find({ collection, req: req as PayloadRequest, depth: 0, limit: 200, page, sort: 'id', overrideAccess: true, select: { amount: true }, where: where as never })
      for (const d of res.docs) total += (d as { amount?: number }).amount ?? 0
      if (!res.hasNextPage) break
    }
  }
  return total
}

export type OutflowRefusal = { code: 'kyc_per_transaction' | 'kyc_daily' | 'compliance_review'; message: string }

/**
 * Whether the customer may move this amount out now. Returns the reason it may not, or null. Call inside the ledger
 * transaction that moves or reserves the money, so two outflows cannot both pass the daily check on the same headroom.
 */
export async function outflowRefusal(payload: Payload, req: Partial<PayloadRequest> | undefined, ownerId: number | string, amount: number, excludeHoldId?: number | string, currency: Currency = 'ZMW'): Promise<OutflowRefusal | null> {
  const user = await payload.findByID({ collection: 'users', id: ownerId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  // An open match blocks outflows, and so does a confirmed one (until compliance freezes the accounts, the block stays).
  // The customer is also screened live against the active list here, so a screening that failed part-way (a name
  // change, a list change) can never leave a listed customer unblocked: a new match opens a hit and blocks.
  const blocking = await payload.count({ collection: 'screening-hits', req: req as PayloadRequest, overrideAccess: true, where: { and: [{ user: { equals: ownerId } }, { status: { in: ['open', 'confirmed'] } }] } })
  if (blocking.totalDocs > 0) return { code: 'compliance_review', message: 'Payments out of your account are on hold while we complete a routine compliance check. Please contact us.' }
  if ((await screenCustomer(payload, req, ownerId)) > 0) {
    // The match opened here is part of the caller's transaction, which a refused payment rolls back. Record it again
    // once that transaction has ended (under the ledger lock), so compliance always sees it; recording is idempotent.
    setImmediate(() => { void import('./ledger').then(({ inLedgerTransaction }) => inLedgerTransaction(payload, undefined, tx => screenCustomer(payload, tx, ownerId))).catch(error => console.error('[screening] recording a live match failed:', error instanceof Error ? error.message : error)) })
    return { code: 'compliance_review', message: 'Payments out of your account are on hold while we complete a routine compliance check. Please contact us.' }
  }
  // A match may have been opened by another screening since the first look: check again before allowing.
  const again = await payload.count({ collection: 'screening-hits', req: req as PayloadRequest, overrideAccess: true, where: { and: [{ user: { equals: ownerId } }, { status: { in: ['open', 'confirmed'] } }] } })
  if (again.totalDocs > 0) return { code: 'compliance_review', message: 'Payments out of your account are on hold while we complete a routine compliance check. Please contact us.' }
  const level = (kycLevels as readonly string[]).includes(String(user.kycLevel)) ? user.kycLevel as KycLevel : 'basic'
  const limit = kycLimits(level, currency)
  if (amount > limit.perTransaction) return { code: 'kyc_per_transaction', message: `This is more than your verification level allows in one payment (${formatAmount(limit.perTransaction, currency)}). Contact us to upgrade your verification.` }
  if (await outflowToday(payload, req, ownerId, excludeHoldId, currency) + amount > limit.daily) return { code: 'kyc_daily', message: `This would take you over your daily limit for your verification level (${formatAmount(limit.daily, currency)}). Contact us to upgrade your verification.` }
  return null
}

/** Refuse (403) an outflow the customer's KYC level or an open compliance check does not allow. */
export async function requireOutflowAllowed(payload: Payload, req: Partial<PayloadRequest> | undefined, ownerId: number | string, amount: number, excludeHoldId?: number | string, currency: Currency = 'ZMW') {
  const refusal = await outflowRefusal(payload, req, ownerId, amount, excludeHoldId, currency)
  if (refusal) throw new APIError(refusal.message, 403)
}

// ---- Structuring ----

/**
 * Several outflows today, each at least 80% of the large-amount threshold but below it, look like splitting a large
 * payment to stay under monitoring. Returns true when this outflow makes the third such one today.
 */
export async function looksLikeStructuring(payload: Payload, req: Partial<PayloadRequest> | undefined, ownerId: number | string, amount: number, largeAmount: number, excludeHoldId?: number | string, currency: Currency = 'ZMW') {
  const low = Math.ceil(largeAmount * 0.8)
  if (amount < low || amount >= largeAmount) return false
  const ids = await accountIdsIn(payload, req, ownerId, currency)
  if (!ids.length) return false
  const res = await payload.count({ collection: 'transactions', req: req as PayloadRequest, overrideAccess: true,
    where: { and: [{ owner: { equals: ownerId } }, { account: { in: ids } }, { direction: { equals: 'debit' } }, { type: { in: [...outflowTypes] } }, { amount: { greater_than_equal: low } }, { amount: { less_than: largeAmount } }, { createdAt: { greater_than_equal: startOfLusakaDay() } }] } })
  const held = await payload.count({ collection: 'holds', req: req as PayloadRequest, overrideAccess: true,
    where: { and: [{ owner: { equals: ownerId } }, { account: { in: ids } }, { status: { equals: 'active' } }, { amount: { greater_than_equal: low } }, { amount: { less_than: largeAmount } }, { createdAt: { greater_than_equal: startOfLusakaDay() } }, ...(excludeHoldId !== undefined ? [{ id: { not_equals: excludeHoldId } }] : [])] } })
  return res.totalDocs + held.totalDocs + 1 >= 3
}

// ---- Sanctions screening ----

/** Lower case, accents removed, punctuation dropped, split into words. */
// Letters and digits of any script are kept (Cyrillic, Chinese, Arabic...); accents and other combining marks are dropped.
export const nameTokens = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(t => t.length > 1 || /[^\p{Script=Latin}\p{N}]/u.test(t))

/**
 * A listed name matches when every word of it appears in the customer's name (in any order). Single-word listed names
 * must match the customer's whole name, so a common first name alone never matches. Deliberately broad: compliance
 * reviews every match, and a false positive is cleared with a note.
 */
export function namesMatch(customerName: string, listedName: string) {
  const customer = new Set(nameTokens(customerName)), listed = nameTokens(listedName)
  if (!listed.length || !customer.size) return false
  if (listed.length === 1) return customer.size === 1 && customer.has(listed[0])
  return listed.every(t => customer.has(t))
}

/** Screen one customer against every active list entry; opens a hit for each new match. Returns the number opened. */
/** Active sanctions entries that match a name (for people who are not customers, such as beneficial owners). */
export async function sanctionsMatches(payload: Payload, req: Partial<PayloadRequest> | undefined, name: string) {
  const found: { entryId: number | string; listed: string }[] = []
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'sanctions-entries', req: req as PayloadRequest, depth: 0, limit: 200, page, sort: 'id', overrideAccess: true, where: { active: { equals: true } } })
    for (const entry of res.docs) {
      const matched = [entry.name, ...String(entry.aliases ?? '').split('\n')].map(s => s.trim()).filter(Boolean).find(n => namesMatch(name, n))
      if (matched) found.push({ entryId: entry.id, listed: matched })
    }
    if (!res.hasNextPage) break
  }
  return found
}

export async function screenCustomer(payload: Payload, req: Partial<PayloadRequest> | undefined, userId: number | string) {
  const user = await payload.findByID({ collection: 'users', id: userId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  let opened = 0
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'sanctions-entries', req: req as PayloadRequest, depth: 0, limit: 200, page, sort: 'id', overrideAccess: true, where: { active: { equals: true } } })
    for (const entry of res.docs) {
      const names = [entry.name, ...String(entry.aliases ?? '').split('\n')].map(s => s.trim()).filter(Boolean)
      const matched = names.find(n => namesMatch(user.name, n))
      if (matched) opened += await openHit(payload, req, user.id, entry.id, user.name, matched)
    }
    if (!res.hasNextPage) break
  }
  return opened
}

/** Screen every customer against one list entry (a new or changed entry). Returns the number of hits opened. */
export async function screenAllAgainst(payload: Payload, req: Partial<PayloadRequest> | undefined, entryId: number | string) {
  const entry = await payload.findByID({ collection: 'sanctions-entries', id: entryId, req: req as PayloadRequest, depth: 0, overrideAccess: true })
  if (!entry.active) return 0
  const names = [entry.name, ...String(entry.aliases ?? '').split('\n')].map(s => s.trim()).filter(Boolean)
  let opened = 0
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'users', req: req as PayloadRequest, depth: 0, limit: 200, page, sort: 'id', overrideAccess: true, select: { name: true } })
    for (const u of res.docs) {
      const matched = names.find(n => namesMatch(u.name, n))
      if (matched) opened += await openHit(payload, req, u.id, entry.id, u.name, matched)
    }
    if (!res.hasNextPage) break
  }
  return opened
}

async function openHit(payload: Payload, req: Partial<PayloadRequest> | undefined, userId: number | string, entryId: number | string, customerName: string, listedName: string) {
  // One open or confirmed hit per customer and entry. A clearance covers only what was reviewed: the same customer name
  // against the same listed name. A changed customer name or a changed listed name or alias is a new match.
  const prior = await payload.find({ collection: 'screening-hits', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { and: [{ user: { equals: userId } }, { entry: { equals: entryId } }, { or: [{ status: { in: ['open', 'confirmed'] } }, { and: [{ status: { equals: 'cleared' } }, { screenedName: { equals: customerName } }, { listedName: { equals: listedName } }] }] }] } })
  if (prior.docs.length) return 0
  await payload.create({ collection: 'screening-hits', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { user: userId as number, entry: entryId as number, screenedName: customerName, listedName, status: 'open' } })
  await logCompliance(payload, req, { kind: 'screening-hit', user: userId, detail: `Possible sanctions match: "${customerName}" against "${listedName}"` })
  return 1
}

/** Append to the compliance log. Entries are immutable. */
export async function logCompliance(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { kind: 'kyc-level' | 'screening-hit' | 'hit-decision' | 'list-change'; user?: number | string | null; staff?: number | string | null; detail: string }) {
  await payload.create({ collection: 'compliance-log', req: req as PayloadRequest, depth: 0, overrideAccess: true, context: { complianceLog: true }, data: { kind: input.kind, user: (input.user ?? undefined) as number | undefined, staff: (input.staff ?? undefined) as number | undefined, detail: input.detail.slice(0, 500) } })
}
