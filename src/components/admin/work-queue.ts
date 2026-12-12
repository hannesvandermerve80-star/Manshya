import type { Payload, Where } from 'payload'
import type { StaffRole } from '@/collections/banking-access'

/**
 * Open work for the back-office dashboard. Every count is read with the signed-in staff member's own access
 * (overrideAccess: false). A queue is listed only for the roles that act on it (a super admin sees all) and only
 * when the staff member can read that collection, so the dashboard never shows work someone cannot open or decide.
 */
export type QueueItem = {
  key: string
  label: string
  hint: string
  href: string
  /** null when the count could not be read (a failure, not an empty queue). */
  count: number | null
  /** urgent: blocks customers or money (sanctions, ledger); attention: waiting for a person. */
  level: 'urgent' | 'attention'
}

type Source = { key: string; collection: string; where: Where | ((role: StaffRole) => Where); label: string; hint: string; href: string; level: QueueItem['level']; roles: StaffRole[] }

const list = (collection: string, field: string, values: string[]) =>
  `/admin/collections/${collection}?${values.map((v, i) => `where[${field}][in][${i}]=${encodeURIComponent(v)}`).join('&')}`

export const queueSources: Source[] = [
  { key: 'hits', collection: 'screening-hits', where: { status: { equals: 'open' } }, label: 'Possible sanctions matches', hint: 'Customer outflows are blocked', href: '/staff/queue', level: 'urgent', roles: ['compliance'] },
  { key: 'withdrawals', collection: 'withdrawal-requests', where: { status: { in: ['pending', 'approved'] } }, label: 'Withdrawal requests', hint: 'Approve, then a second person pays', href: '/staff/queue', level: 'attention', roles: ['operations'] },
  { key: 'bills', collection: 'bill-payments', where: { status: { in: ['pending', 'approved'] } }, label: 'Bill payments', hint: 'Approve, then a second person pays', href: '/staff/queue', level: 'attention', roles: ['operations'] },
  { key: 'debits', collection: 'adjustments', where: { status: { equals: 'pending-approval' } }, label: 'Debits to approve', hint: 'Needs a second operations user', href: list('adjustments', 'status', ['pending-approval']), level: 'attention', roles: ['operations'] },
  // Compliance decides submitted and in-review loans; paying out an approved loan is for operations only.
  { key: 'loans', collection: 'loan-applications', where: role => ({ status: { in: role === 'compliance' ? ['submitted', 'in-review'] : ['submitted', 'in-review', 'approved'] } }), label: 'Loan applications', hint: 'Review and decide; operations pays out', href: list('loan-applications', 'status', ['submitted', 'in-review', 'approved']), level: 'attention', roles: ['operations', 'compliance'] },
  { key: 'applications', collection: 'applications', where: { status: { in: ['submitted', 'under-review'] } }, label: 'Account applications', hint: 'Waiting for a decision', href: list('applications', 'status', ['submitted', 'under-review']), level: 'attention', roles: ['operations'] },
  { key: 'teller', collection: 'teller-transactions', where: { status: { equals: 'pending-approval' } }, label: 'Teller cash to approve', hint: 'Above the second-person threshold', href: '/staff/teller', level: 'attention', roles: ['operations'] },
  { key: 'drawers', collection: 'teller-drawers', where: { status: { equals: 'closing' } }, label: 'Drawer counts', hint: 'Approve the count to close', href: '/staff/teller', level: 'attention', roles: ['operations'] },
  { key: 'atm-cash', collection: 'atm-cash-events', where: { status: { equals: 'pending' } }, label: 'ATM cash events', hint: 'Load, unload or count to approve', href: list('atm-cash-events', 'status', ['pending']), level: 'attention', roles: ['operations'] },
  { key: 'risk', collection: 'risk-flags', where: { status: { equals: 'open' } }, label: 'Risk flags', hint: 'Review and clear or escalate', href: list('risk-flags', 'status', ['open']), level: 'attention', roles: ['compliance'] },
  { key: 'support', collection: 'support-requests', where: { status: { in: ['new', 'in-progress'] } }, label: 'Customer enquiries', hint: 'New or in progress', href: list('support-requests', 'status', ['new', 'in-progress']), level: 'attention', roles: ['support'] },
]

type Readable = (collection: string) => boolean

export const queuesFor = (role: StaffRole | null) => queueSources.filter(s => role === 'super-admin' || (role !== null && s.roles.includes(role)))

export async function openWork(payload: Payload, user: unknown, role: StaffRole | null, canRead: Readable): Promise<QueueItem[]> {
  const visible = queuesFor(role).filter(s => canRead(s.collection) && payload.collections[s.collection as never])
  const counted = await Promise.all(visible.map(async s => {
    const item = { key: s.key, label: s.label, hint: s.hint, href: s.href, level: s.level }
    try {
      const where = typeof s.where === 'function' ? s.where(role ?? 'support') : s.where
      const { totalDocs } = await payload.count({ collection: s.collection as never, user: user as never, overrideAccess: false, where })
      return { ...item, count: totalDocs }
    } catch (error) {
      // No access after all: leave the queue out. Any other failure stays visible as an unreadable count, never as an
      // empty queue, so a database problem can never look like an all-clear.
      const e = error as { status?: number; name?: string }
      if (e?.status === 403 || e?.name === 'Forbidden') return null
      return { ...item, count: null }
    }
  }))
  return counted.filter((x): x is QueueItem => x !== null)
}
