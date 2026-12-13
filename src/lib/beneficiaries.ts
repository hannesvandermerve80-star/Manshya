import { APIError, type Payload } from 'payload'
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

