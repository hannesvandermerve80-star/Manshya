import { randomInt, randomUUID } from 'node:crypto'
import { APIError, type Payload, type PayloadRequest } from 'payload'
import { formatMoney, isValidAccountNumber, luhnCheckDigit, maskName } from './money'
import { addNotification, ownerId as idOf } from './alerts'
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

/** Money features are on only while BANKING_LIVE=true is set. */
export const isBankingLive = () => process.env.BANKING_LIVE === 'true'
export function requireBankingLive() {
  if (!isBankingLive()) throw new APIError('Money services are not available on your account yet.', 403)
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
  type: 'deposit' | 'withdrawal' | 'transfer-in' | 'transfer-out' | 'own-transfer-in' | 'own-transfer-out' | 'payment' | 'fee' | 'refund' | 'reversal' | 'adjustment' | 'interest' | 'loan-disbursement' | 'loan-repayment'
  relatedReference?: string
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
  if (entry.direction === 'debit' && account.lockedUntil && new Date(account.lockedUntil) > new Date()) throw new APIError(`This account is locked as a fixed deposit until ${new Date(account.lockedUntil).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'long', year: 'numeric' })}.`, 409)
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
      counterpartyAccount: entry.counterpartyAccount, counterpartyName: entry.counterpartyName, relatedReference: entry.relatedReference,
    },
  }).then(async row => {
    const title = titles[entry.type]
    await addNotification(payload, req as PayloadRequest, owner, title, `${entry.direction === 'credit' ? '+' : '−'}${formatMoney(entry.amount)}. ${entry.narrative}. New balance ${formatMoney(next)}.`, 'money')
    if (entry.direction === 'debit') {
      const user = await payload.findByID({ collection: 'users', id: owner, req, depth: 0, overrideAccess: true })
      const threshold = user.lowBalanceThreshold ?? 10000
      if (balance >= threshold && next < threshold) await addNotification(payload, req as PayloadRequest, owner, 'Low balance', `Your balance on account ${account.accountNumber} is ${formatMoney(next)}, below your alert level of ${formatMoney(threshold)}.`, 'money')
    }
    return row
  })
}
const titles: Record<Entry['type'], string> = { deposit: 'Deposit received', withdrawal: 'Withdrawal paid', 'transfer-in': 'Money received', 'transfer-out': 'Money sent', 'own-transfer-in': 'Transfer between your accounts', 'own-transfer-out': 'Transfer between your accounts', payment: 'Payment made', fee: 'Bank charge', refund: 'Refund received', reversal: 'Reversal', adjustment: 'Account adjustment', interest: 'Interest paid', 'loan-disbursement': 'Loan paid out', 'loan-repayment': 'Loan repayment' }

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

/** Staff-paid bill. The debit is only posted when staff mark the payment as paid. */
export async function postPayment(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; reference: string; narrative: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, request => post(payload, request, { accountId: input.accountId, direction: 'debit', amount: input.amount, type: 'payment', narrative: input.narrative, groupId: randomUUID(), reference: `PAY-${input.reference}` }))
}

/** Bank charges, refunds, reversals and corrections posted by staff. Always a new entry; history is never edited. */
export async function postAdjustment(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; kind: 'fee' | 'refund' | 'reversal' | 'adjustment'; direction: 'credit' | 'debit'; amount: number; reason: string; relatedReference?: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, request => post(payload, request, {
    accountId: input.accountId, direction: input.direction, amount: input.amount, type: input.kind, relatedReference: input.relatedReference,
    narrative: `${input.kind[0].toUpperCase()}${input.kind.slice(1)}: ${input.reason}`, groupId: randomUUID(), reference: `ADJ-${randomUUID()}`,
  }))
}

/** Open a flag for staff when activity looks unusual. Never blocks the customer by itself. */
export async function raiseFlag(payload: Payload, req: Partial<PayloadRequest>, accountId: number | string, rule: 'large-transfer' | 'rapid-transfers' | 'large-withdrawal', detail: string, transactionReference?: string) {
  try { await payload.create({ collection: 'risk-flags', req, depth: 0, overrideAccess: true, data: { rule, account: accountId as number, detail, transactionReference, status: 'open' } }) }
  catch (error) { console.error('[risk] flag not saved:', error instanceof Error ? error.message : error) }
}
/** First payments to a recipient you have not paid before are capped until the recipient has been a saved beneficiary for the cooling-off period. */
export const coolingOff = () => ({ newRecipientLimit: Math.round(Number(process.env.NEW_RECIPIENT_LIMIT_ZMW || 2000) * 100), hours: Number(process.env.COOLING_OFF_HOURS || 24) })
export const riskLimits = () => ({ largeAmount: Math.round(Number(process.env.RISK_LARGE_AMOUNT_ZMW || 10000) * 100), burstCount: Number(process.env.RISK_BURST_COUNT || 5) })

/**
 * Instant transfer. Between a customer's own accounts it is free and unlimited; to another Manshya customer it
 * is subject to the transfer limits. Savings accounts can only send to the customer's own accounts.
 * `idempotencyKey` makes a retried request safe.
 */
export async function postTransfer(payload: Payload, input: { fromAccountNumber: string; toAccountNumber: string; amount: number; narrative: string; idempotencyKey: string; ownerId: number | string }) {
  requireBankingLive()
  const { fromAccountNumber, toAccountNumber, amount, narrative, idempotencyKey, ownerId } = input
  if (!isValidAccountNumber(toAccountNumber)) throw new APIError('Check the account number. It does not look right.', 400)
  if (fromAccountNumber === toAccountNumber) throw new APIError('You cannot send money to the same account.', 400)
  const max = limits()
  if (amount < max.minimum) throw new APIError(`The minimum transfer is ${formatMoney(max.minimum)}.`, 400)
  return inLedgerTransaction(payload, undefined, async req => {
    const existing = await payload.find({ collection: 'transactions', req, depth: 0, limit: 1, overrideAccess: true, where: { reference: { in: [`TRF-${idempotencyKey}-OUT`, `OWN-${idempotencyKey}-OUT`] } } })
    if (existing.docs[0]) return { transaction: existing.docs[0], repeated: true, own: existing.docs[0].type === 'own-transfer-out', counterparty: { ownerId: 0, accountNumber: toAccountNumber } }
    const [from, to] = await Promise.all(['from', 'to'].map(async side => {
      const result = await payload.find({ collection: 'accounts', req, depth: 1, limit: 1, overrideAccess: true, where: { accountNumber: { equals: side === 'from' ? fromAccountNumber : toAccountNumber } } })
      return result.docs[0]
    }))
    if (!from || idOf(from.owner) !== Number(ownerId)) throw new APIError('Account not found.', 404)
    if (!to || to.status !== 'active') throw new APIError('That account cannot receive money. Check the account number with the recipient.', 404)
    const own = idOf(to.owner) === Number(ownerId)
    const toOwner = typeof to.owner === 'object' ? to.owner : null
    const fromOwner = typeof from.owner === 'object' ? from.owner : null
    const groupId = randomUUID()
    const clean = narrative.trim().slice(0, 80)
    const label = (a: typeof from) => a.nickname || `${a.type} ${a.accountNumber}`
    if (own) {
      const out = await post(payload, req, { accountId: from.id, direction: 'debit', amount, type: 'own-transfer-out', groupId, reference: `OWN-${idempotencyKey}-OUT`, narrative: `To your ${label(to)}${clean ? `: ${clean}` : ''}`, counterpartyAccount: to.accountNumber, counterpartyName: 'You' })
      await post(payload, req, { accountId: to.id, direction: 'credit', amount, type: 'own-transfer-in', groupId, reference: `OWN-${idempotencyKey}-IN`, narrative: `From your ${label(from)}${clean ? `: ${clean}` : ''}`, counterpartyAccount: from.accountNumber, counterpartyName: 'You' })
      return { transaction: out, repeated: false, own: true, counterparty: { ownerId: Number(ownerId), accountNumber: to.accountNumber } }
    }
    if (from.type === 'Savings') throw new APIError('Money in a savings account can only be moved to your own accounts. Move it to your everyday account first.', 409)
    if (amount > max.perTransfer) throw new APIError(`The limit for one transfer is ${formatMoney(max.perTransfer)}.`, 400)
    const startOfDay = new Date(); startOfDay.setUTCHours(-2, 0, 0, 0) // Africa/Lusaka midnight (UTC+2)
    if (startOfDay.getTime() > Date.now()) startOfDay.setUTCDate(startOfDay.getUTCDate() - 1)
    const today = await payload.find({ collection: 'transactions', req, depth: 0, limit: 500, pagination: false, overrideAccess: true, where: { and: [{ account: { equals: from.id } }, { type: { equals: 'transfer-out' } }, { createdAt: { greater_than_equal: startOfDay.toISOString() } }] } })
    const sent = today.docs.reduce((sum, row) => sum + row.amount, 0)
    if (sent + amount > max.perDay) throw new APIError(`This would exceed your daily transfer limit of ${formatMoney(max.perDay)}.`, 409)
    const cool = coolingOff()
    if (amount > cool.newRecipientLimit) {
      const paidBefore = await payload.count({ collection: 'transactions', req, overrideAccess: true, where: { and: [{ account: { equals: from.id } }, { type: { equals: 'transfer-out' } }, { counterpartyAccount: { equals: to.accountNumber } }] } })
      if (paidBefore.totalDocs === 0) {
        const saved = await payload.find({ collection: 'beneficiaries', req, depth: 0, limit: 1, overrideAccess: true, where: { and: [{ owner: { equals: Number(ownerId) } }, { accountNumber: { equals: to.accountNumber } }, { removedAt: { exists: false } }, { createdAt: { less_than_equal: new Date(Date.now() - cool.hours * 3_600_000).toISOString() } }] } })
        if (!saved.docs[0]) throw new APIError(`For your protection, the first payment to a new recipient is limited to ${formatMoney(cool.newRecipientLimit)}. To send more, save them as a beneficiary and wait ${cool.hours} hours, or send a smaller amount first.`, 409)
      }
    }
    const out = await post(payload, req, { accountId: from.id, direction: 'debit', amount, type: 'transfer-out', groupId, reference: `TRF-${idempotencyKey}-OUT`, narrative: clean ? `Transfer to ${to.accountNumber}: ${clean}` : `Transfer to ${to.accountNumber}`, counterpartyAccount: to.accountNumber, counterpartyName: maskName(toOwner?.name) })
    await post(payload, req, { accountId: to.id, direction: 'credit', amount, type: 'transfer-in', groupId, reference: `TRF-${idempotencyKey}-IN`, narrative: clean ? `Transfer from ${from.accountNumber}: ${clean}` : `Transfer from ${from.accountNumber}`, counterpartyAccount: from.accountNumber, counterpartyName: maskName(fromOwner?.name) })
    const risk = riskLimits()
    if (amount >= risk.largeAmount) await raiseFlag(payload, req, from.id, 'large-transfer', `${formatMoney(amount)} sent to ${to.accountNumber}`, out.reference)
    if (today.docs.length + 1 >= risk.burstCount) await raiseFlag(payload, req, from.id, 'rapid-transfers', `${today.docs.length + 1} transfers sent today from ${from.accountNumber}`, out.reference)
    return { transaction: out, repeated: false, own: false, counterparty: { ownerId: idOf(to.owner), accountNumber: to.accountNumber } }
  })
}


/** Interest credited to a savings account. The reference is unique per account and month, so a repeat run cannot pay twice. */
export async function postInterest(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; accountNumber: string; period: string; amount: number; ratePct: number }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const reference = `INT-${input.accountNumber}-${input.period}`
    const exists = await payload.count({ collection: 'transactions', req: request as PayloadRequest, overrideAccess: true, where: { reference: { equals: reference } } })
    if (exists.totalDocs) return null
    return post(payload, request, { accountId: input.accountId, direction: 'credit', amount: input.amount, type: 'interest', narrative: `Interest for ${input.period} at ${input.ratePct}% a year`, groupId: randomUUID(), reference })
  })
}

/** Loan money paid into the customer's account. Called from the loan record's own hook, inside its database transaction. */
export async function postLoanDisbursement(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; loanReference: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, request => post(payload, request, { accountId: input.accountId, direction: 'credit', amount: input.amount, type: 'loan-disbursement', narrative: `Loan ${input.loanReference} paid out`, groupId: randomUUID(), reference: `LOAN-${input.loanReference}` }))
}

/** What is still owed on a loan: the total agreed minus every repayment posted against it. */
export async function loanOutstanding(payload: Payload, req: Partial<PayloadRequest> | undefined, loanReference: string, totalRepayable: number) {
  let paid = 0, page = 1
  for (;;) {
    const rows = await payload.find({ collection: 'transactions', req: req as PayloadRequest, overrideAccess: true, depth: 0, limit: 200, page, where: { and: [{ type: { equals: 'loan-repayment' } }, { relatedReference: { equals: loanReference } }] } })
    for (const t of rows.docs) paid += t.amount
    if (!rows.hasNextPage) break
    page++
  }
  return Math.max(0, totalRepayable - paid)
}

/** A repayment from the customer's account. The caller's idempotency key makes a retried tap safe, and the amount is checked against what is owed under the ledger lock. */
export async function postLoanRepayment(payload: Payload, req: Partial<PayloadRequest> | undefined, input: { accountId: number | string; amount: number; loanReference: string; totalRepayable: number; idempotencyKey: string }) {
  requireBankingLive()
  return inLedgerTransaction(payload, req, async request => {
    const reference = `LRP-${input.idempotencyKey}`
    const dup = await payload.count({ collection: 'transactions', req: request as PayloadRequest, overrideAccess: true, where: { reference: { equals: reference } } })
    if (dup.totalDocs) return null
    const owed = await loanOutstanding(payload, request, input.loanReference, input.totalRepayable)
    if (input.amount > owed) throw new APIError(`You owe ${formatMoney(owed)} on this loan.`, 409)
    return post(payload, request, { accountId: input.accountId, direction: 'debit', amount: input.amount, type: 'loan-repayment', relatedReference: input.loanReference, narrative: `Repayment of loan ${input.loanReference}`, groupId: randomUUID(), reference })
  })
}
