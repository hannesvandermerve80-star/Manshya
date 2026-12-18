import { APIError, type Payload, type PayloadRequest } from 'payload'
import type { Currency } from './currency'
import { moneySetting } from './currency'
import { formatMoney } from './money'

/**
 * Real-time fraud scoring for money a customer sends out (Phase 8). Each outgoing payment made by the customer is
 * scored inside the same ledger transaction as its posting, from signals that together point to account takeover:
 * a burst of payments, an amount far above the customer's usual, a new recipient, a new device, a contact detail
 * changed in the last days, a dormant account suddenly emptied, the middle of the night, a new account.
 *
 *  - Below FRAUD_REVIEW_SCORE (default 40): the payment goes through.
 *  - From FRAUD_REVIEW_SCORE: it goes through and compliance gets a "fraud-review" flag.
 *  - From FRAUD_BLOCK_SCORE (default 70), or over the velocity limits: it is stopped before anything posts. Compliance
 *    gets a "fraud-blocked" flag and the customer a message. When compliance clears that flag (with a note), the same
 *    payment (account, channel, recipient, amount) is let through once within FRAUD_RELEASE_HOURS (default 24).
 *
 * Scoring never moves money and never touches balances: a stopped payment posts nothing.
 */

export type FraudChannel = 'transfer' | 'withdrawal' | 'bill-payment' | 'cash-send' | 'atm-transfer'
export type FraudContext = { channel: FraudChannel; counterparty?: string; device?: { firstSeenAt?: string | null; trustedBy?: string | null } | null }

export type Signals = {
  amount: number
  recentOut10m: number            // the customer's outgoing payments in the last 10 minutes (before this one)
  recentOutHour: number           // and in the last hour
  typicalAmount: number | null    // median of the last 90 days' outgoing payments, null with fewer than 3
  newRecipient: boolean
  deviceAgeHours: number | null   // null when the device is unknown to scoring (ATM) or was the first device
  contactChangedHours: number | null
  dormantDays: number | null      // days since the last outgoing payment, null if there never was one
  balanceShare: number            // amount / available balance before the payment
  hourLusaka: number
  accountAgeDays: number
}

export type Thresholds = { review: number; block: number; max10m: number; maxHour: number; floor: number; large: number }

export function fraudThresholds(currency: Currency, env: Record<string, string | undefined> = process.env): Thresholds {
  const int = (name: string, d: number, lo: number, hi: number) => { const n = Number(env[name]); return Number.isInteger(n) && n >= lo && n <= hi ? n : d }
  const review = int('FRAUD_REVIEW_SCORE', 40, 1, 200)
  const block = Math.max(review + 1, int('FRAUD_BLOCK_SCORE', 70, 2, 300))
  return {
    review, block,
    max10m: int('FRAUD_MAX_PAYMENTS_10MIN', 6, 1, 100),
    maxHour: int('FRAUD_MAX_PAYMENTS_HOUR', 15, 1, 500),
    floor: moneySetting('FRAUD_AMOUNT_FLOOR', currency, { ZMW: 1_000, ZAR: 750 }, env),
    large: moneySetting('RISK_LARGE_AMOUNT', currency, { ZMW: 10_000, ZAR: 7_500 }, env),
  }
}

export type Verdict = { score: number; reasons: string[]; decision: 'allow' | 'review' | 'block'; velocity: boolean }

/** Pure scoring: the same signals always give the same verdict. */
export function scoreOutflow(s: Signals, t: Thresholds): Verdict {
  const reasons: string[] = []
  let score = 0
  const add = (points: number, why: string) => { score += points; reasons.push(`${why} (+${points})`) }
  const velocity = s.recentOut10m + 1 > t.max10m || s.recentOutHour + 1 > t.maxHour
  if (velocity) reasons.push(`more than ${s.recentOut10m + 1 > t.max10m ? `${t.max10m} payments in 10 minutes` : `${t.maxHour} payments in an hour`}`)
  else if (s.recentOut10m + 1 >= 3) add(20, `${s.recentOut10m + 1} payments in 10 minutes`)
  const meaningful = s.amount >= t.floor
  if (meaningful && s.typicalAmount !== null && s.typicalAmount > 0) {
    const ratio = s.amount / s.typicalAmount
    if (ratio >= 10) add(35, `${Math.floor(ratio)} times the usual amount`)
    else if (ratio >= 5) add(25, `${Math.floor(ratio)} times the usual amount`)
  } else if (s.typicalAmount === null && s.amount * 2 >= t.large) add(15, 'large amount with no payment history')
  if (s.newRecipient) add(15, 'first payment to this recipient')
  if (s.deviceAgeHours !== null && s.deviceAgeHours < 72) add(20, 'device first seen in the last 3 days')
  if (s.contactChangedHours !== null && s.contactChangedHours < 72) add(30, 'email or phone changed in the last 3 days')
  if (s.dormantDays !== null && s.dormantDays >= 90 && meaningful) add(15, `no payments for ${Math.floor(s.dormantDays)} days`)
  if (s.balanceShare >= 0.9 && meaningful) add(15, 'empties the account')
  if (s.hourLusaka < 5) add(10, 'between midnight and 5am')
  if (s.accountAgeDays < 30 && meaningful) add(10, 'account opened in the last 30 days')
  const decision = velocity || score >= t.block ? 'block' : score >= t.review ? 'review' : 'allow'
  return { score, reasons, decision, velocity }
}

export const lusakaHour = (now = Date.now()) => new Date(now + 2 * 3_600_000).getUTCHours()
export const releaseHours = (env: Record<string, string | undefined> = process.env) => { const n = Number(env.FRAUD_RELEASE_HOURS); return Number.isInteger(n) && n >= 1 && n <= 72 ? n : 24 }
export const fingerprintOf = (input: { channel: FraudChannel; accountId: number | string; counterparty?: string; amount: number }) => `${input.channel}|${input.accountId}|${(input.counterparty ?? '').slice(0, 120)}|${input.amount}`

const OUT_TYPES = ['transfer-out', 'withdrawal', 'payment']
const HELD_SOURCES = ['withdrawal', 'bill-payment', 'cash-send']
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2) }

type Req = Partial<PayloadRequest>
const r = (req: Req) => req as PayloadRequest

/** The signals for one outgoing payment, read inside the caller's ledger transaction. */
export async function gatherSignals(payload: Payload, req: Req, input: { ownerId: number | string; accountId: number | string; amount: number; context: FraudContext; available: number; now?: number }): Promise<Signals> {
  const now = input.now ?? Date.now()
  const since = (ms: number) => new Date(now - ms).toISOString()
  const owner = { owner: { equals: input.ownerId } }
  const outflows = (from: string) => ({ and: [owner, { direction: { equals: 'debit' } }, { type: { in: OUT_TYPES } }, { createdAt: { greater_than_equal: from } }] })
  const held = (from: string) => ({ and: [owner, { source: { in: HELD_SOURCES } }, { createdAt: { greater_than_equal: from } }] })
  const count = async (ms: number) => (await payload.count({ collection: 'transactions', req: r(req), overrideAccess: true, where: outflows(since(ms)) as never })).totalDocs
    + (await payload.count({ collection: 'holds', req: r(req), overrideAccess: true, where: held(since(ms)) as never })).totalDocs
  const [recentOut10m, recentOutHour] = [await count(10 * 60_000), await count(3_600_000)]
  const history = await payload.find({ collection: 'transactions', req: r(req), depth: 0, limit: 200, pagination: false, overrideAccess: true, select: { amount: true }, where: outflows(since(90 * 86_400_000)) as never })
  const amounts = history.docs.map(d => d.amount).filter(n => Number.isFinite(n) && n > 0)
  const last = (await payload.find({ collection: 'transactions', req: r(req), depth: 0, limit: 1, overrideAccess: true, sort: '-createdAt', select: { createdAt: true }, where: { and: [owner, { direction: { equals: 'debit' } }, { type: { in: OUT_TYPES } }] } as never })).docs[0]
  let newRecipient = false
  if ((input.context.channel === 'transfer' || input.context.channel === 'atm-transfer') && input.context.counterparty) {
    newRecipient = (await payload.count({ collection: 'transactions', req: r(req), overrideAccess: true, where: { and: [owner, { type: { equals: 'transfer-out' } }, { counterpartyAccount: { equals: input.context.counterparty } }] } as never })).totalDocs === 0
  }
  const user = await payload.findByID({ collection: 'users', id: input.ownerId, req: r(req), depth: 0, overrideAccess: true, select: { contactChangedAt: true } as never }) as { contactChangedAt?: string | null }
  const account = await payload.findByID({ collection: 'accounts', id: input.accountId, req: r(req), depth: 0, overrideAccess: true, select: { createdAt: true } })
  const hours = (iso: string | null | undefined) => iso ? (now - Date.parse(iso)) / 3_600_000 : null
  const device = input.context.device
  return {
    amount: input.amount,
    recentOut10m, recentOutHour,
    typicalAmount: amounts.length >= 3 ? median(amounts) : null,
    newRecipient,
    deviceAgeHours: device && device.trustedBy !== 'first-device' ? hours(device.firstSeenAt) : null,
    contactChangedHours: hours(user?.contactChangedAt),
    dormantDays: last ? (now - Date.parse(last.createdAt)) / 86_400_000 : null,
    balanceShare: input.available > 0 ? input.amount / input.available : 1,
    hourLusaka: lusakaHour(now),
    accountAgeDays: (now - Date.parse(account.createdAt)) / 86_400_000,
  }
}

export type Assessment = Verdict & { fingerprint: string; accountId: number | string; ownerId: number | string; channel: FraudChannel; amount: number; currency: Currency; released: boolean }

/**
 * Score one outgoing payment inside its ledger transaction. A payment compliance released (a cleared fraud-blocked
 * flag for the same fingerprint, within FRAUD_RELEASE_HOURS, not yet used) goes through, and the release is used up
 * in the same transaction as the posting, so it lets exactly one payment through.
 */
export async function assessOutflow(payload: Payload, req: Req, input: { ownerId: number | string; accountId: number | string; amount: number; currency: Currency; available: number; context: FraudContext }): Promise<Assessment> {
  const fingerprint = fingerprintOf({ channel: input.context.channel, accountId: input.accountId, counterparty: input.context.counterparty, amount: input.amount })
  const base = { fingerprint, accountId: input.accountId, ownerId: input.ownerId, channel: input.context.channel, amount: input.amount, currency: input.currency }
  const release = (await payload.find({ collection: 'risk-flags', req: r(req), depth: 0, limit: 1, overrideAccess: true, sort: '-clearedAt', where: { and: [{ rule: { equals: 'fraud-blocked' } }, { fingerprint: { equals: fingerprint } }, { status: { equals: 'cleared' } }, { releaseUsedAt: { exists: false } }, { clearedAt: { greater_than_equal: new Date(Date.now() - releaseHours() * 3_600_000).toISOString() } }] } as never })).docs[0]
  if (release) {
    await payload.update({ collection: 'risk-flags', id: release.id, req: r(req), depth: 0, overrideAccess: true, context: { fraudRelease: true }, data: { releaseUsedAt: new Date().toISOString() } as never })
    return { ...base, score: 0, reasons: ['released by compliance'], decision: 'allow', velocity: false, released: true }
  }
  const signals = await gatherSignals(payload, req, input)
  return { ...base, ...scoreOutflow(signals, fraudThresholds(input.currency)), released: false }
}

const channelName: Record<FraudChannel, string> = { transfer: 'transfer', withdrawal: 'withdrawal', 'bill-payment': 'bill payment', 'cash-send': 'Cash Send', 'atm-transfer': 'ATM transfer' }

/** A payment that went through but scored high: a flag for compliance, written in the posting's transaction. */
export async function flagForReview(payload: Payload, req: Req, a: Assessment, reference?: string) {
  if (a.decision !== 'review') return
  try {
    await payload.create({ collection: 'risk-flags', req: r(req), depth: 0, overrideAccess: true, data: { rule: 'fraud-review', account: a.accountId as number, detail: `${channelName[a.channel]} of ${formatMoney(a.amount, a.currency)} scored ${a.score}`, reasons: a.reasons.join('; '), score: a.score, fingerprint: a.fingerprint, transactionReference: reference, status: 'open' } as never })
  } catch (error) { console.error('[fraud] review flag not saved:', error instanceof Error ? error.message : error) }
}

export const FRAUD_BLOCK_MESSAGE = 'For your protection we stopped this payment. Nothing was taken from your account. We have sent you a message: if you made this payment, contact us and we will check it, then you can send it again.'

/**
 * After the ledger transaction that refused a payment has ended (so the record is kept): the fraud-blocked flag, a
 * message to the customer, and the refusal. One open flag per fingerprint: a retry does not add another.
 */
export async function refuseBlocked(payload: Payload, a: Assessment): Promise<never> {
  try {
    const open = await payload.count({ collection: 'risk-flags', overrideAccess: true, where: { and: [{ rule: { equals: 'fraud-blocked' } }, { fingerprint: { equals: a.fingerprint } }, { status: { equals: 'open' } }] } as never })
    if (!open.totalDocs) {
      await payload.create({ collection: 'risk-flags', depth: 0, overrideAccess: true, data: { rule: 'fraud-blocked', account: a.accountId as number, detail: `${channelName[a.channel]} of ${formatMoney(a.amount, a.currency)} stopped${a.velocity ? ' (too many payments in a short time)' : ''}, score ${a.score}`, reasons: a.reasons.join('; '), score: a.score, fingerprint: a.fingerprint, status: 'open' } as never })
      const { addNotification, emailAlert } = await import('./alerts')
      await addNotification(payload, undefined, Number(a.ownerId), 'Payment stopped for your protection', `We stopped a ${channelName[a.channel]} of ${formatMoney(a.amount, a.currency)}. If this was you, contact us. If it was not, change your password now.`, 'security')
      void emailAlert(payload, Number(a.ownerId), 'We stopped a payment for your protection', `A ${channelName[a.channel]} of ${formatMoney(a.amount, a.currency)} from your Manshya account was stopped. Nothing was taken. If this was you, contact us and we will check it. If it was not, change your password now.`, true)
    }
  } catch (error) { console.error('[fraud] block record not saved:', error instanceof Error ? error.message : error) }
  throw new APIError(a.velocity ? 'You have made a lot of payments in a short time. For your protection, please wait a while before sending more.' : FRAUD_BLOCK_MESSAGE, 409)
}
