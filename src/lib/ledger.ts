import { randomInt, randomUUID } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { formatMoney, isValidAccountNumber, luhnCheckDigit, maskName } from './money'
export { maskName }

/**
 * The ledger. Every change of balance is an immutable `transactions` row written in the same
 * database transaction as the balance update. Transfers write two legs that share a group id.
 *
 * Payments are serialised through one in-process lock. The service runs as a single instance on
 * a SQLite volume, so this prevents two requests from spending the same balance. If you move to
 * several instances or a multi-writer database, replace the lock with row-level locking.
 */
let tail: Promise<unknown> = Promise.resolve()
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn)
  tail = run.catch(() => undefined)
  return run
}

/** Money features stay off until the Bank of Zambia licence is in place and BANKING_LIVE=true is set. */
export const isBankingLive = () => process.env.BANKING_LIVE === 'true'
export function requireBankingLive() {
  if (!isBankingLive()) throw new APIError('Money services are not available yet. They open once our banking licence is granted.', 403)
}
export const limits = () => ({
  perTransfer: Math.round(Number(process.env.TRANSFER_LIMIT_ZMW || 20000) * 100),
  perDay: Math.round(Number(process.env.TRANSFER_DAILY_LIMIT_ZMW || 50000) * 100),
  minimum: 100,
})

export async function generateAccountNumber(payload: Payload, req?: Partial<PayloadRequest>): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const body = `10${String(randomInt(0, 1e9)).padStart(9, '0')}`
    const number = `${body}${luhnCheckDigit(body)}`
    const exists = await payload.count({ collection: 'accounts', where: { accountNumber: { equals: number } }, req, overrideAccess: true })
    if (!exists.totalDocs) return number
  }
  throw new APIError('Could not generate an account number. Please try again.', 500)
}

type Entry = {
  accountId: number | string
  direction: 'credit' | 'debit'
  amount: number
  type: 'deposit' | 'withdrawal' | 'transfer-in' | 'transfer-out' | 'adjustment'
  narrative: string
  groupId: string
  reference: string
  counterpartyAccount?: string
  counterpartyName?: string
  /** Deposits may fund an approved account and activate it; everything else needs an active account. */
  allowApproved?: boolean
}

async function post(payload: Payload, req: Partial<PayloadRequest>, entry: Entry) {
  const account = await payload.findByID({ collection: 'accounts', id: entry.accountId, req, depth: 0, overrideAccess: true })
  const okStatus = account.status === 'active' || (entry.allowApproved === true && account.status === 'approved')
  if (!okStatus) throw new APIError(entry.direction === 'credit' ? 'This account cannot receive money right now.' : 'This account is not active.', 409)
  if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) throw new APIError('Enter a valid amount.', 400)
  const balance = account.balance ?? 0
  const next = entry.direction === 'credit' ? balance + entry.amount : balance - entry.amount
  if (next < 0) throw new APIError('Insufficient funds.', 409)
  if (!Number.isSafeInteger(next)) throw new APIError('Amount is too large.', 400)
  const activating = account.status === 'approved'
  await payload.update({
    collection: 'accounts', id: account.id, req, depth: 0, overrideAccess: true, context: { ledger: true },
    data: { balance: next, ...(activating ? { status: 'active', activatedAt: new Date().toISOString() } : {}) },
  })
  const owner = typeof account.owner === 'object' ? account.owner.id : account.owner
  return payload.create({
    collection: 'transactions', req, depth: 0, overrideAccess: true, context: { ledger: true },
    data: {
      reference: entry.reference, account: account.id, owner, type: entry.type, direction: entry.direction, amount: entry.amount,
      balanceAfter: next, narrative: entry.narrative, groupId: entry.groupId, status: 'posted',
      counterpartyAccount: entry.counterpartyAccount, counterpartyName: entry.counterpartyName,
    },
  })
}

/** Run `fn` under the ledger lock inside one database transaction (or the caller's, when given). */
export async function inLedgerTransaction<T>(payload: Payload, existing: Partial<PayloadRequest> | undefined, fn: (req: Partial<PayloadRequest>) => Promise<T>): Promise<T> {
  return exclusive(async () => {
    if (existing?.transactionID) return fn(existing)
    const transactionID = await payload.db.beginTransaction()
    if (!transactionID) return fn({})
    const req = { transactionID } as Partial<PayloadRequest>
    try { const result = await fn(req); await payload.db.commitTransaction(transactionID); return result }
    catch (error) { await payload.db.rollbackTransaction(transactionID); throw error }
  })
}

/** Staff-confirmed money received from outside (bank transfer, mobile money, cash). */
export async function postDeposit(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; method: string; externalReference: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, request => post(payload, request, {
    accountId: input.accountId, direction: 'credit', amount: input.amount, type: 'deposit', allowApproved: true,
    narrative: `Deposit (${input.method.replace('-', ' ')}) ref ${input.externalReference}`, groupId: randomUUID(), reference: `DEP-${input.externalReference}`,
  }))
}

/** Staff-paid withdrawal. The debit is only posted when staff mark the request as paid. */
export async function postWithdrawal(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; reference: string; payout: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, request => post(payload, request, {
    accountId: input.accountId, direction: 'debit', amount: input.amount, type: 'withdrawal',
    narrative: `Withdrawal ${input.reference} to ${input.payout}`, groupId: randomUUID(), reference: `WDR-${input.reference}`,
  }))
}

/** Instant transfer between two Manshya accounts. `idempotencyKey` makes a retried request safe. */
export async function postTransfer(payload: Payload, input: { fromAccountNumber: string; toAccountNumber: string; amount: number; narrative: string; idempotencyKey: string; ownerId: number | string }) {
  requireBankingLive()
  const { fromAccountNumber, toAccountNumber, amount, narrative, idempotencyKey, ownerId } = input
  if (!isValidAccountNumber(toAccountNumber)) throw new APIError('Check the account number. It does not look right.', 400)
  if (fromAccountNumber === toAccountNumber) throw new APIError('You cannot send money to the same account.', 400)
  const max = limits()
  if (amount < max.minimum) throw new APIError(`The minimum transfer is ${formatMoney(max.minimum)}.`, 400)
  if (amount > max.perTransfer) throw new APIError(`The limit for one transfer is ${formatMoney(max.perTransfer)}.`, 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const existing = await payload.find({ collection: 'transactions', req, depth: 0, limit: 1, overrideAccess: true, where: { reference: { equals: `TRF-${idempotencyKey}-OUT` } } })
    if (existing.docs[0]) return { transaction: existing.docs[0], repeated: true }
    const [from, to] = await Promise.all(['from', 'to'].map(async side => {
      const result = await payload.find({ collection: 'accounts', req, depth: 1, limit: 1, overrideAccess: true, where: { accountNumber: { equals: side === 'from' ? fromAccountNumber : toAccountNumber } } })
      return result.docs[0]
    }))
    if (!from || String(typeof from.owner === 'object' ? from.owner.id : from.owner) !== String(ownerId)) throw new APIError('Account not found.', 404)
    if (!to || to.status !== 'active') throw new APIError('That account cannot receive money. Check the account number with the recipient.', 404)
    const startOfDay = new Date(); startOfDay.setUTCHours(-2, 0, 0, 0) // Africa/Lusaka midnight (UTC+2)
    if (startOfDay.getTime() > Date.now()) startOfDay.setUTCDate(startOfDay.getUTCDate() - 1)
    const today = await payload.find({ collection: 'transactions', req, depth: 0, limit: 500, pagination: false, overrideAccess: true, where: { and: [{ account: { equals: from.id } }, { type: { equals: 'transfer-out' } }, { createdAt: { greater_than_equal: startOfDay.toISOString() } }] } })
    const sent = today.docs.reduce((sum, row) => sum + row.amount, 0)
    if (sent + amount > max.perDay) throw new APIError(`This would exceed your daily transfer limit of ${formatMoney(max.perDay)}.`, 409)
    const toOwner = typeof to.owner === 'object' ? to.owner : null
    const fromOwner = typeof from.owner === 'object' ? from.owner : null
    const groupId = randomUUID()
    const clean = narrative.trim().slice(0, 80)
    const out = await post(payload, req, {
      accountId: from.id, direction: 'debit', amount, type: 'transfer-out', groupId, reference: `TRF-${idempotencyKey}-OUT`,
      narrative: clean ? `Transfer to ${to.accountNumber}: ${clean}` : `Transfer to ${to.accountNumber}`, counterpartyAccount: to.accountNumber, counterpartyName: maskName(toOwner?.name),
    })
    await post(payload, req, {
      accountId: to.id, direction: 'credit', amount, type: 'transfer-in', groupId, reference: `TRF-${idempotencyKey}-IN`,
      narrative: clean ? `Transfer from ${from.accountNumber}: ${clean}` : `Transfer from ${from.accountNumber}`, counterpartyAccount: from.accountNumber, counterpartyName: maskName(fromOwner?.name),
    })
    return { transaction: out, repeated: false }
  })
}
