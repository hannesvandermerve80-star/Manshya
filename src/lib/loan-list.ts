import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { loanOutstanding } from './ledger'

/**
 * A customer's loan applications as the app lists them, read with the customer's own access. Each carries the number of
 * its own linked account: repayments are taken from that account, whichever account the customer is viewing.
 */
export async function customerLoans(payload: Payload, user: User) {
  const rows = await payload.find({ collection: 'loan-applications', overrideAccess: false, user, depth: 1, limit: 20, sort: '-createdAt', where: { owner: { equals: user.id } } })
  return Promise.all(rows.docs.map(async l => {
    const live = l.status === 'disbursed' || l.status === 'repaid'
    const outstanding = live && l.totalRepayable ? await loanOutstanding(payload, undefined, l.reference ?? '', l.totalRepayable) : null
    return { id: l.id, reference: l.reference, amount: l.amount, termMonths: l.termMonths, purpose: l.purpose, status: l.status, staffNote: l.staffNote ?? null, createdAt: l.createdAt, interestRatePct: live ? l.interestRatePct ?? null : null, monthlyInstalment: live ? l.monthlyInstalment ?? null : null, totalRepayable: live ? l.totalRepayable ?? null : null, outstanding, disbursedAt: live ? l.disbursedAt ?? null : null, accountNumber: typeof l.account === 'object' && l.account ? l.account.accountNumber : null }
  }))
}
