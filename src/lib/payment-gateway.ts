import { currencyOf } from './currency'
import { accountRestrictions } from './restrictions'
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { writeJournal, type GlCode } from './gl'
import { inLedgerTransaction, isBankingLive, postGatewayEntry, reversedSoFar } from './ledger'

/**
 * Payment gateway: money arriving from, and payout results reported by, external payment rails (EFT through the
 * settlement bank, and mobile money). A provider adapter authenticates each message; the processing below:
 * - runs under the ledger lock in one database transaction, so the message record and its posting move together;
 * - is idempotent on the provider's reference: a repeated message returns the first outcome and changes nothing, and
 *   a reused reference with different content is refused;
 * - never sends money out by itself. Payouts are still released by two staff members (withdrawal requests); the
 *   provider only reports whether a payout settled or came back.
 *
 * Money flow (general ledger):
 * - credit for a known account:   debit 1030 / 1040 (rail), credit the customer's deposit account;
 * - credit with no usable account: debit 1030 / 1040, credit suspense 1900, for operations to allocate (an adjustment
 *   against suspense) or return through the provider;
 * - payout returned:              the part of the paid withdrawal not already restored (staff may have corrected some or
 *   all of it) is credited back: debit 1030 / 1040, credit the customer. If the account is no longer active (frozen,
 *   closed), the returned money goes to suspense 1900 instead and the account keeps its restriction. The provider's
 *   return is always recorded, even when nothing is left to credit.
 */

export type Rail = 'eft' | 'mobile-money'
export const rails: readonly Rail[] = ['eft', 'mobile-money']
export const railAccount = (rail: Rail): GlCode => (rail === 'eft' ? '1030' : '1040')
/** The withdrawal payout method each rail carries. */
const railPayout: Record<Rail, string> = { eft: 'bank-account', 'mobile-money': 'mobile-money' }

export type CreditInput = { rail: Rail; providerReference: string; accountNumber: string; amount: number; currency: string; payerName?: string; narrative?: string; adapter: string }
export type PayoutResultInput = { rail: Rail; providerReference: string; payoutReference: string; result: 'settled' | 'returned'; reason?: string; adapter: string }
export type GatewayOutcome = { status: 'posted' | 'unmatched' | 'settled' | 'returned'; reference: string; repeated: boolean }

const refOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._:-]{6,64}$/.test(v)
const textOk = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length <= max)

export function validCredit(input: Partial<CreditInput>): input is CreditInput {
  return rails.includes(input.rail as Rail) && refOk(input.providerReference)
    && typeof input.accountNumber === 'string' && /^\d{8,20}$/.test(input.accountNumber)
    && Number.isSafeInteger(input.amount) && (input.amount ?? 0) > 0 && (input.amount ?? 0) <= 1_000_000_000
    && input.currency === 'ZMW' && textOk(input.payerName, 120) && textOk(input.narrative, 140)
}
export function validPayoutResult(input: Partial<PayoutResultInput>): input is PayoutResultInput {
  return rails.includes(input.rail as Rail) && refOk(input.providerReference) && typeof input.payoutReference === 'string' && /^[A-Z0-9-]{4,40}$/.test(input.payoutReference)
    && (input.result === 'settled' || input.result === 'returned') && textOk(input.reason, 200)
}

const fingerprint = (fields: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(Object.keys(fields).sort().map(k => [k, fields[k] ?? null]))).digest('hex')
const messageRef = (rail: Rail, providerReference: string) => `${rail}:${providerReference}`
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))

function requireMoneyServices() {
  if (!isBankingLive()) throw new APIError('Money services are not available right now.', 503)
}

async function existing(payload: Payload, req: Partial<PayloadRequest>, reference: string, print: string) {
  const prior = (await payload.find({ collection: 'gateway-messages', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: reference } } })).docs[0]
  if (!prior) return null
  if (prior.fingerprint !== print) throw new APIError('This provider reference was already used for a different message.', 409)
  return { status: prior.status as GatewayOutcome['status'], reference: prior.reference, repeated: true } satisfies GatewayOutcome
}

/** Money received for a customer. Credits the named account, or holds the money in suspense if it cannot. */
export async function receiveCredit(payload: Payload, input: CreditInput): Promise<GatewayOutcome> {
  requireMoneyServices()
  const reference = messageRef(input.rail, input.providerReference)
  const print = fingerprint({ kind: 'credit', rail: input.rail, providerReference: input.providerReference, accountNumber: input.accountNumber, amount: input.amount, currency: input.currency, payerName: input.payerName ?? '', narrative: input.narrative ?? '' })
  return inLedgerTransaction(payload, undefined, async req => {
    const prior = await existing(payload, req, reference, print)
    if (prior) return prior
    const account = (await payload.find({ collection: 'accounts', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { accountNumber: { equals: input.accountNumber } } })).docs[0]
    const base = { reference, rail: input.rail, kind: 'credit' as const, providerReference: input.providerReference, fingerprint: print, amount: input.amount, accountNumber: input.accountNumber, payerName: input.payerName, narrative: input.narrative, adapter: input.adapter }
    const narrative = `${input.rail === 'eft' ? 'Bank transfer' : 'Mobile money'} received${input.payerName ? ` from ${input.payerName}` : ''} (${input.providerReference})`
    // Usable: open, not held against credits, and a kwacha account (these rails carry kwacha only; a rand account never
    // receives kwacha at 1:1). Anything else waits in suspense for operations to allocate or send back.
    const usable = account && (account.status === 'active' || account.status === 'approved') && currencyOf(account.currency) === 'ZMW'
      && !(await accountRestrictions(payload, req, account.id)).noCredits
    if (account && usable) {
      const tx = await postGatewayEntry(payload, req, { kind: 'credit', accountId: account.id, amount: input.amount, contra: railAccount(input.rail), reference: `GW-${input.rail}-${input.providerReference}`, narrative })
      await payload.create({ collection: 'gateway-messages', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ...base, status: 'posted', account: account.id, transaction: tx.id } })
      return { status: 'posted', reference, repeated: false }
    }
    // No usable account (unknown, closed, frozen...): the money is at our settlement bank or wallet, so it is booked
    // to suspense for operations to allocate or send back. No customer balance changes.
    const journalReference = `GW-UNM-${input.rail}-${input.providerReference}`
    await writeJournal(payload, req, { reference: journalReference, groupId: randomUUID(), source: 'gateway-unmatched', narrative: `${narrative}: no matching active account ${input.accountNumber}`,
      lines: [{ code: railAccount(input.rail), side: 'debit', amount: input.amount }, { code: '1900', side: 'credit', amount: input.amount }] })
    await payload.create({ collection: 'gateway-messages', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ...base, status: 'unmatched', account: account?.id, journalReference, detail: account ? `Account is ${account.status}.` : 'No account with this number.' } })
    return { status: 'unmatched', reference, repeated: false }
  })
}

/**
 * The provider's result for a payout staff released (a paid withdrawal request). "settled" records it; "returned"
 * reverses the payout in full, once, crediting the customer back against the rail's account. A return may follow a
 * settlement (bank returns can arrive days later); a settlement cannot follow a return.
 */
export async function receivePayoutResult(payload: Payload, input: PayoutResultInput): Promise<GatewayOutcome> {
  requireMoneyServices()
  const reference = messageRef(input.rail, input.providerReference)
  const print = fingerprint({ kind: 'payout-result', rail: input.rail, providerReference: input.providerReference, payoutReference: input.payoutReference, result: input.result, reason: input.reason ?? '' })
  return inLedgerTransaction(payload, undefined, async req => {
    const prior = await existing(payload, req, reference, print)
    if (prior) return prior
    const w = (await payload.find({ collection: 'withdrawal-requests', req: req as PayloadRequest, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: input.payoutReference } } })).docs[0]
    if (!w) throw new APIError('No payout with this reference.', 404)
    if (w.status !== 'paid') throw new APIError('This payout has not been released.', 409)
    if (w.payoutMethod !== railPayout[input.rail]) throw new APIError('This payout was not sent on this rail.', 409)
    if (w.payoutStatus === 'returned') throw new APIError('This payout has already been returned.', 409)
    if (input.result === 'settled' && w.payoutStatus === 'settled') throw new APIError('This payout is already settled under another provider reference.', 409)
    const base = { reference, rail: input.rail, kind: 'payout-result' as const, providerReference: input.providerReference, fingerprint: print, amount: w.amount, account: idOf(w.account) as number, withdrawal: w.id, detail: input.reason, adapter: input.adapter }
    let transaction: number | undefined, journalReference: string | undefined, detail = input.reason
    if (input.result === 'returned') {
      const payoutRef = `WDR-${w.reference}`
      const so = await reversedSoFar(payload, req, payoutRef)
      if (!so) throw new APIError('The payout posting for this request was not found.', 409)
      const account = await payload.findByID({ collection: 'accounts', id: idOf(w.account), req: req as PayloadRequest, depth: 0, overrideAccess: true })
      const rail = railAccount(input.rail)
      const what = `Payout ${w.reference} returned by the ${input.rail === 'eft' ? 'bank' : 'mobile money provider'}${input.reason ? `: ${input.reason}` : ''}`
      // The provider returns the whole payout to the rail account. Corrections staff already made drew on the rail (a
      // mirrored reversal, so the rail is already restored for them) or on suspense, net of any cancellations (signed:
      // a cancellation booked to suspense leaves a suspense credit). The rail is restored for the rest of the payout;
      // only an active account is credited what is not yet restored; the remainder settles against suspense.
      const railDebit = so.posting.amount - (so.byCode[rail] ?? 0)
      const customerCredit = account.status === 'active' ? so.remaining : 0
      const toSuspense = railDebit - customerCredit
      const suspenseLines = (amount: number) => amount > 0
        ? [{ code: rail, side: 'debit' as const, amount }, { code: '1900' as const, side: 'credit' as const, amount }]
        : amount < 0 ? [{ code: '1900' as const, side: 'debit' as const, amount: -amount }, { code: rail, side: 'credit' as const, amount: -amount }] : []
      const notes: string[] = []
      if (so.reversed > 0) notes.push(`${so.reversed} ngwee already credited back by staff`)
      if (account.status !== 'active' && so.remaining > 0) notes.push(`account ${account.status}: ${so.remaining} ngwee held in suspense`)
      if (customerCredit > 0) {
        const tx = await postGatewayEntry(payload, req, { kind: 'return', accountId: account.id, amount: customerCredit, contra: rail, reference: `GW-RET-${input.rail}-${input.providerReference}`, relatedReference: payoutRef, narrative: what, extraLines: suspenseLines(toSuspense) })
        transaction = tx.id as number
      } else if (toSuspense !== 0) {
        journalReference = `GW-RET-UNM-${input.rail}-${input.providerReference}`
        await writeJournal(payload, req, { reference: journalReference, groupId: randomUUID(), source: account.status === 'active' ? 'gateway-return-suspense' : 'gateway-return-restricted', narrative: `${what}${account.status === 'active' ? ': settles earlier corrections against suspense' : `: account ${account.accountNumber} is ${account.status}, held in suspense`}`, lines: suspenseLines(toSuspense) })
      }
      if (toSuspense !== 0) notes.push(`${Math.abs(toSuspense)} ngwee ${toSuspense > 0 ? 'to' : 'from'} suspense`)
      if (notes.length) detail = `${input.reason ?? 'Returned'} (${notes.join('; ')})`.slice(0, 200)
    }
    await payload.create({ collection: 'gateway-messages', req: req as PayloadRequest, depth: 0, overrideAccess: true, data: { ...base, status: input.result, transaction, journalReference, detail } })
    await payload.update({ collection: 'withdrawal-requests', id: w.id, req: req as PayloadRequest, depth: 0, overrideAccess: true, context: { gateway: true }, data: { payoutStatus: input.result } })
    return { status: input.result, reference, repeated: false }
  })
}

// ---- Provider adapters ----

export type GatewayMessage = { operation: 'credit'; data: Omit<CreditInput, 'adapter'> } | { operation: 'payout-result'; data: Omit<PayoutResultInput, 'adapter'> }
export type ParsedGateway = { ok: true; message: GatewayMessage } | { ok: false; status: number; error: string }
export interface GatewayAdapter { name: string; parse(operation: string, rawBody: string, headers: Headers): ParsedGateway }

const operations = ['credit', 'payout-result'] as const
const MAX_SKEW_SECONDS = 300
/** HMAC-SHA256 over "<unix seconds>.<operation>.<raw body>", hex: the operation is signed, so messages cannot be replayed as another kind. */
export const signGatewayMessage = (secret: string, timestamp: number, operation: string, rawBody: string) => createHmac('sha256', secret).update(`${timestamp}.${operation}.${rawBody}`).digest('hex')

/**
 * Sandbox simulator for both rails. JSON messages signed with PAYMENT_GATEWAY_WEBHOOK_SECRET (at least 32 characters)
 * in x-gateway-signature over x-gateway-timestamp, the operation and the raw body. Refused in production. A real
 * provider's adapter is added here only with a signed contract and its credentials set as environment variables.
 */
export const mockGatewayAdapter: GatewayAdapter = {
  name: 'mock',
  parse(operation, rawBody, headers) {
    const secret = process.env.PAYMENT_GATEWAY_WEBHOOK_SECRET ?? ''
    if (secret.length < 32) return { ok: false, status: 503, error: 'The payment gateway is not configured.' }
    const ts = Number(headers.get('x-gateway-timestamp'))
    const sig = headers.get('x-gateway-signature') ?? ''
    if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SECONDS) return { ok: false, status: 401, error: 'Invalid signature.' }
    if (!(operations as readonly string[]).includes(operation)) return { ok: false, status: 404, error: 'Unknown operation.' }
    const expected = Buffer.from(signGatewayMessage(secret, ts, operation, rawBody), 'hex')
    const given = /^[0-9a-f]{64}$/.test(sig) ? Buffer.from(sig, 'hex') : Buffer.alloc(0)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, status: 401, error: 'Invalid signature.' }
    let body: unknown
    try { body = JSON.parse(rawBody) } catch { return { ok: false, status: 400, error: 'The message is not valid JSON.' } }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400, error: 'The message is not valid.' }
    return { ok: true, message: { operation, data: body } as GatewayMessage }
  },
}

const adapters: Record<string, GatewayAdapter> = { mock: mockGatewayAdapter }
/** The active adapter (PAYMENT_GATEWAY), or null when provider messages are not accepted on this deployment. */
export function activeGateway(): GatewayAdapter | null {
  const name = (process.env.PAYMENT_GATEWAY ?? '').trim().toLowerCase()
  if (!name) return null
  if (name === 'mock' && process.env.NODE_ENV === 'production') return null
  return adapters[name] ?? null
}

// ---- Reconciliation ----

export type RailReport = {
  rail: Rail
  creditsPosted: { count: number; total: number }
  creditsUnmatched: { count: number; total: number }
  payoutsReleased: { count: number; total: number }
  payoutsSettled: { count: number; total: number }
  payoutsReturned: { count: number; total: number }
  awaitingResult: { reference: string; amount: number; paidAt: string }[]
  checks: { name: string; ok: boolean; detail: string }[]
}

/**
 * Per rail, since a date: what providers reported against what the ledger holds. Every posted credit and every return
 * must have its ledger posting for the same amount, every unmatched credit its suspense journal, and payouts released
 * more than two days ago without a provider result are listed for operations to chase.
 */
export async function gatewayReport(payload: Payload, since: Date): Promise<RailReport[]> {
  const all = async <T>(collection: 'gateway-messages' | 'withdrawal-requests', where: object) => {
    const docs: T[] = []
    for (let page = 1; ; page++) {
      const res = await payload.find({ collection, overrideAccess: true, depth: 0, limit: 200, page, sort: 'id', where: where as never })
      docs.push(...(res.docs as T[]))
      if (!res.hasNextPage) return docs
    }
  }
  type Msg = { kind: string; status: string; amount: number; rail: Rail; transaction?: number | string | null; journalReference?: string | null; reference: string; withdrawal?: number | string | null; createdAt: string }
  type Wd = { reference: string; amount: number; payoutMethod: string; payoutStatus?: string | null; paidAt: string }
  const messages = await all<Msg>('gateway-messages', { createdAt: { greater_than_equal: since.toISOString() } })
  // Payouts are dated by their posting (when staff released the money), which never changes: editing a note on the
  // request, or a late provider result, must not move a payout in or out of the period or the overdue list.
  const payouts: Wd[] = []
  for (let page = 1; ; page++) {
    const res = await payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 200, page, sort: 'id', select: { reference: true, createdAt: true }, where: { and: [{ type: { equals: 'withdrawal' } }, { reference: { like: 'WDR-' } }, { createdAt: { greater_than_equal: since.toISOString() } }] } })
    const byTx = new Map(res.docs.map(t => [String(t.id), t.createdAt]))
    if (byTx.size) {
      const reqs = await payload.find({ collection: 'withdrawal-requests', overrideAccess: true, depth: 0, limit: 200, pagination: false, where: { and: [{ status: { equals: 'paid' } }, { transaction: { in: [...byTx.keys()] } }] } })
      for (const w of reqs.docs) payouts.push({ reference: w.reference ?? '', amount: w.amount, payoutMethod: w.payoutMethod, payoutStatus: w.payoutStatus, paidAt: byTx.get(String(idOf(w.transaction))) ?? '' })
    }
    if (!res.hasNextPage) break
  }
  const sum = <T extends { amount: number }>(xs: T[]) => ({ count: xs.length, total: xs.reduce((n, x) => n + (x.amount ?? 0), 0) })
  const stale = Date.now() - 2 * 86_400_000
  const reports: RailReport[] = []
  for (const rail of rails) {
    const mine = messages.filter(m => m.rail === rail)
    const posted = mine.filter(m => m.status === 'posted'), unmatched = mine.filter(m => m.status === 'unmatched')
    const returned = mine.filter(m => m.status === 'returned'), settled = mine.filter(m => m.status === 'settled')
    const released = payouts.filter(p => p.payoutMethod === railPayout[rail])
    const checks: RailReport['checks'] = []
    // Each message's journal must exist, balance, and sit on the right accounts for the right amounts.
    const railCode = railAccount(rail)
    type Line = { code: string; debit?: number | null; credit?: number | null; customerAccount?: unknown }
    const journalFor = async (where: object) => (await payload.find({ collection: 'journal-entries', overrideAccess: true, depth: 0, limit: 2, where: where as never })).docs
    const net = (lines: Line[], code: string, customer = false) => lines.filter(l => l.code === code && Boolean(l.customerAccount) === customer).reduce((n, l) => n + (l.debit ?? 0) - (l.credit ?? 0), 0)
    const customerCredit = (lines: Line[]) => lines.filter(l => l.customerAccount).reduce((n, l) => n + (l.credit ?? 0) - (l.debit ?? 0), 0)
    const balanced = (lines: Line[]) => lines.reduce((n, l) => n + (l.debit ?? 0), 0) === lines.reduce((n, l) => n + (l.credit ?? 0), 0)
    let missing = 0
    for (const m of posted) {
      // A credit: the rail is debited and the customer credited, both for the message amount.
      const tx = m.transaction ? await payload.findByID({ collection: 'transactions', id: m.transaction, overrideAccess: true, depth: 0, disableErrors: true }) : null
      const js = tx ? await journalFor({ transaction: { equals: tx.id } }) : []
      const lines = (js[0]?.lines ?? []) as Line[]
      if (!tx || tx.amount !== m.amount || tx.direction !== 'credit' || js.length !== 1 || !balanced(lines) || net(lines, railCode) !== m.amount || customerCredit(lines) !== m.amount) missing++
    }
    // A return: the customer is credited at most the payout, against the rail, with any rest settled against suspense;
    // or (nothing to credit, or a restricted account) only rail and suspense lines; or nothing at all when staff had
    // already restored it in full on the rail.
    for (const m of returned) {
      // Recompute what this return should have moved, from the corrections written before its journal (as the return
      // saw them; a return that moved nothing is checked against every correction): the
      // rail restored for the part not yet restored on it, the customer credited at most what was still owed, and the
      // rest against suspense.
      const w = m.withdrawal ? await payload.findByID({ collection: 'withdrawal-requests', id: m.withdrawal, overrideAccess: true, depth: 0, disableErrors: true }) : null
      let lines: Line[] = [], cutoff: number | string | undefined, customer = 0, journals = 1, txOk = true
      if (m.transaction) {
        const tx = await payload.findByID({ collection: 'transactions', id: m.transaction, overrideAccess: true, depth: 0, disableErrors: true })
        const js = tx ? await journalFor({ transaction: { equals: tx.id } }) : []
        lines = (js[0]?.lines ?? []) as Line[]; journals = js.length; cutoff = js[0]?.id; customer = customerCredit(lines)
        txOk = !!tx && tx.direction === 'credit' && customer === tx.amount && lines.every(l => l.customerAccount || l.code === railCode || l.code === '1900')
      } else if (m.journalReference) {
        const js = await journalFor({ reference: { equals: m.journalReference } })
        lines = (js[0]?.lines ?? []) as Line[]; journals = js.length; cutoff = js[0]?.id
        txOk = lines.every(l => !l.customerAccount && (l.code === railCode || l.code === '1900'))
      }
      const so = w ? await reversedSoFar(payload, undefined, `WDR-${w.reference}`, cutoff) : null
      if (!so) { missing++; continue }
      const railDue = so.posting.amount - (so.byCode[railCode] ?? 0)
      const expectedSuspense = -(railDue - customer)
      const movedNothing = !m.transaction && !m.journalReference
      const ok = movedNothing ? railDue === 0
        : journals === 1 && txOk && balanced(lines) && customer <= so.remaining && net(lines, railCode) === railDue && net(lines, '1900') === expectedSuspense
      if (!ok) missing++
    }
    checks.push({ name: 'Every credit and return is on the ledger for the right accounts and amounts', ok: missing === 0, detail: missing ? `${missing} message(s) without a matching journal` : `${posted.length + returned.length} checked` })
    let noJournal = 0
    for (const m of unmatched) {
      // Unmatched money: the rail is debited and suspense credited for the message amount, no customer line.
      const js = m.journalReference ? await journalFor({ reference: { equals: m.journalReference } }) : []
      const lines = (js[0]?.lines ?? []) as Line[]
      if (js.length !== 1 || !balanced(lines) || lines.some(l => l.customerAccount) || net(lines, railCode) !== m.amount || net(lines, '1900') !== -m.amount) noJournal++
    }
    checks.push({ name: 'Every unmatched credit is held in suspense (1900) for its amount', ok: noJournal === 0, detail: noJournal ? `${noJournal} without a matching suspense journal` : `${unmatched.length} checked` })
    reports.push({
      rail, creditsPosted: sum(posted), creditsUnmatched: sum(unmatched), payoutsReleased: sum(released), payoutsSettled: sum(settled), payoutsReturned: sum(returned),
      awaitingResult: released.filter(p => !p.payoutStatus && new Date(p.paidAt).getTime() < stale).map(p => ({ reference: p.reference, amount: p.amount, paidAt: p.paidAt })),
      checks,
    })
  }
  return reports
}
