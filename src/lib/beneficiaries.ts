import { APIError, type Payload, type PayloadRequest } from 'payload'
import { coolingOff, inLedgerTransaction } from './ledger'
import { formatMoney } from './money'
import type { User } from '@/payload-types'
import { bankByCode, countryName } from './banks'

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/**
 * Payments to someone else go only to a saved beneficiary of the right kind, read from the customer's own list (never
 * from details sent with the payment). Returns null when there is no such active beneficiary.
 */
export async function savedBeneficiary(payload: Payload, user: User, id: unknown, kinds: ('manshya' | 'bank-account' | 'mobile-money')[]) {
  const n = Number(id)
  if (!Number.isInteger(n) || n <= 0) return null
  const row = (await payload.find({ collection: 'beneficiaries', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [{ owner: { equals: user.id } }, { id: { equals: n } }, { removedAt: { exists: false } }] } })).docs[0]
  return row && kinds.includes(row.kind) ? row : null
}

/**
 * Where a Manshya transfer may go: one of the customer's own active accounts, or a saved Manshya beneficiary.
 * Anything else is refused with a prompt to save the beneficiary first.
 */
export async function transferTarget(payload: Payload, user: User, input: { beneficiaryId?: unknown; toAccountNumber?: unknown }) {
  if (input.beneficiaryId !== undefined && input.beneficiaryId !== null && input.beneficiaryId !== '') {
    const b = await savedBeneficiary(payload, user, input.beneficiaryId, ['manshya'])
    if (!b?.accountNumber) throw new APIError('Choose one of your saved beneficiaries.', 404)
    return { accountNumber: b.accountNumber, own: false, beneficiary: b }
  }
  const to = text(input.toAccountNumber, 20).replace(/\s/g, '')
  const mine = (await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 20, where: { and: [{ owner: { equals: user.id } }, { status: { equals: 'active' } }, { accountNumber: { equals: to } }] } })).docs[0]
  if (!mine) throw new APIError('Save this person as a beneficiary first, then choose them from your beneficiaries.', 409)
  return { accountNumber: mine.accountNumber, own: true, beneficiary: null }
}

/** The payout instruction staff use, built from the saved beneficiary only. */
export function payoutInstruction(b: { kind: string; name: string; bankName?: string | null; country?: string | null; bankCode?: string | null; bankAccountNumber?: string | null; details?: string | null }) {
  if (b.kind === 'mobile-money') return `Mobile money ${b.details} · ${b.name}`
  if (b.bankAccountNumber && b.bankCode) {
    const bank = bankByCode(b.bankCode)
    return `${b.bankName ?? bank?.name} (${countryName(b.country ?? bank?.country ?? '')}) · account ${b.bankAccountNumber} · ${bank?.country === 'ZA' ? 'branch code' : 'SWIFT'} ${bank?.routing ?? 'unknown'} · ${b.name}`
  }
  return `${b.details ?? ''} · ${b.name}` // a bank beneficiary saved before structured details
}


/**
 * Replace a beneficiary whose account details changed, in one transaction: the old entry is retired and the new one
 * created together, so a failed save leaves the original active. The new entry starts its own cooling-off period, and
 * scheduled payments to the old account are cancelled in the same transaction.
 */
export async function replaceBeneficiary(payload: Payload, id: number | string, data: Record<string, unknown>) {
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const old = await payload.findByID({ collection: 'beneficiaries', id, req: r, overrideAccess: true, depth: 0 })
    if (old.removedAt) throw new APIError('Beneficiary not found.', 404)
    await payload.update({ collection: 'beneficiaries', id, req: r, overrideAccess: true, depth: 0, data: { removedAt: new Date().toISOString() } })
    const created = await payload.create({ collection: 'beneficiaries', req: r, overrideAccess: true, depth: 0, data: data as never })
    // Scheduled payments to the old account were authorised for that account: they stop with it.
    let cancelled = 0
    if (old.kind === 'manshya' && old.accountNumber && old.accountNumber !== data.accountNumber) {
      const owner = typeof old.owner === 'object' && old.owner ? old.owner.id : old.owner
      cancelled = await cancelSchedulesTo(payload, r, owner, old.accountNumber)
    }
    return { beneficiary: created, cancelledSchedules: cancelled }
  })
}

/**
 * Remove a beneficiary and, in the same transaction, cancel the customer's active scheduled payments to that account,
 * so removing someone really stops paying them. Returns how many scheduled payments were cancelled, or null if it was already removed.
 */
export async function retireBeneficiary(payload: Payload, ownerId: number | string, row: { id: number | string; kind: string; accountNumber?: string | null }) {
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    // Re-read inside the transaction: a duplicate (late) removal acts on nothing, so it can never cancel schedules made
    // after the first removal (for example to the same account, saved again).
    const fresh = await payload.findByID({ collection: 'beneficiaries', id: row.id, req: r, overrideAccess: true, depth: 0, disableErrors: true })
    if (!fresh || fresh.removedAt) return null
    await payload.update({ collection: 'beneficiaries', id: row.id, req: r, overrideAccess: true, depth: 0, data: { removedAt: new Date().toISOString() } })
    if (fresh.kind !== 'manshya' || !fresh.accountNumber) return 0
    return cancelSchedulesTo(payload, r, ownerId, fresh.accountNumber)
  })
}

/**
 * Inside a ledger transaction, after a Manshya beneficiary was retired: cancel the owner's active schedules to its
 * account, unless the destination is still authorised another way: it is one of the owner's own accounts (own-account
 * schedules need no beneficiary; older releases let customers save their own account), or another active beneficiary
 * of the owner points to the same account (a duplicate saved earlier). Returns how many were cancelled.
 */
async function cancelSchedulesTo(payload: Payload, req: PayloadRequest, ownerId: unknown, accountNumber: string) {
  const owner = ownerId as number
  const own = await payload.count({ collection: 'accounts', req, overrideAccess: true, where: { and: [{ owner: { equals: owner } }, { accountNumber: { equals: accountNumber } }] } })
  if (own.totalDocs) return 0
  const still = await payload.count({ collection: 'beneficiaries', req, overrideAccess: true, where: { and: [{ owner: { equals: owner } }, { kind: { equals: 'manshya' } }, { accountNumber: { equals: accountNumber } }, { removedAt: { exists: false } }] } })
  if (still.totalDocs) return 0
  const schedules = await payload.find({ collection: 'scheduled-transfers', req, depth: 0, limit: 0, pagination: false, overrideAccess: true, where: { and: [{ owner: { equals: owner } }, { status: { equals: 'active' } }, { toAccountNumber: { equals: accountNumber } }] } })
  for (const s of schedules.docs) await payload.update({ collection: 'scheduled-transfers', id: s.id, req, overrideAccess: true, depth: 0, data: { status: 'cancelled' } })
  return schedules.docs.length
}

/**
 * The cooling-off rule for payouts to another bank or mobile money, the same as for transfers: a payment above the
 * new-recipient limit waits until the beneficiary has been saved for the cooling-off period. Changed details are a new
 * beneficiary, so they wait too. Returns a refusal message, or null.
 */
export function payoutCoolingRefusal(b: { createdAt: string }, amount: number, now = Date.now()) {
  const cool = coolingOff()
  if (amount <= cool.newRecipientLimit) return null
  const age = now - new Date(b.createdAt).getTime()
  if (age >= cool.hours * 3_600_000) return null
  return `For your protection, payments to a new beneficiary are limited to ${formatMoney(cool.newRecipientLimit)} for the first ${cool.hours} hours after you save them. Send a smaller amount now, or wait until the cooling-off period ends.`
}

/**
 * Create a scheduled payment. The beneficiary (when there is one) is re-read and the schedule written in one ledger
 * transaction, the same lock that removing or replacing a beneficiary takes: a schedule is never created for a
 * beneficiary removed or changed meanwhile. Own-account schedules need no beneficiary.
 */
export async function createSchedule(payload: Payload, data: { owner: number | string; account: number | string; toAccountNumber: string; amount: number; narrative?: string; frequency: 'once' | 'weekly' | 'monthly'; nextRunAt: string; endsAt?: string }, beneficiaryId?: number | string | null) {
  return inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    if (beneficiaryId !== undefined && beneficiaryId !== null) {
      const b = await payload.findByID({ collection: 'beneficiaries', id: beneficiaryId, req: r, overrideAccess: true, depth: 0, disableErrors: true })
      const owner = b && (typeof b.owner === 'object' && b.owner ? b.owner.id : b.owner)
      if (!b || b.removedAt || String(owner) !== String(data.owner) || b.accountNumber !== data.toAccountNumber) throw new APIError('This beneficiary was changed or removed. Choose a saved beneficiary again.', 409)
    }
    const active = await payload.count({ collection: 'scheduled-transfers', req: r, overrideAccess: true, where: { and: [{ owner: { equals: data.owner } }, { status: { equals: 'active' } }] } })
    if (active.totalDocs >= 20) throw new APIError('You can have up to 20 active scheduled transfers. Cancel one first.', 409)
    return payload.create({ collection: 'scheduled-transfers', req: r, overrideAccess: true, depth: 0, data: { ...data, owner: data.owner as number, account: data.account as number, status: 'active' } as never })
  })
}
