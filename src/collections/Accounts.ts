import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, ownerOrStaff } from './banking-access'
import { formatMoney } from '../lib/money'

export const accountStatuses = ['pending-approval', 'approved', 'active', 'frozen', 'closed', 'declined'] as const

/**
 * A customer's bank account. The number is generated when the application is submitted.
 * Status flow: pending-approval -> approved (staff) -> active (first confirmed deposit).
 * Balances change only through the ledger (src/lib/ledger.ts), never by editing here.
 */
export const Accounts: CollectionConfig = {
  slug: 'accounts',
  admin: { group: 'Banking operations', useAsTitle: 'accountNumber', defaultColumns: ['accountNumber', 'owner', 'type', 'status', 'balanceDisplay'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations', 'compliance'), delete: () => false },
  hooks: {
    beforeChange: [({ data, originalDoc, req }) => {
      if (!originalDoc || data.status === undefined || data.status === originalDoc.status || req.context.ledger === true) return data
      const to = data.status as string, from = originalDoc.status as string
      if (to === 'active' && !originalDoc.activatedAt) throw new APIError('An account becomes active when its first deposit is confirmed. Record the deposit under Deposits.', 400)
      if (to === 'closed' && (originalDoc.balance ?? 0) !== 0) throw new APIError(`Only an empty account can be closed. The balance is ${formatMoney(originalDoc.balance ?? 0)}.`, 400)
      if (from === 'declined' || from === 'closed') throw new APIError('A declined or closed account cannot be changed.', 400)
      return data
    }],
  },
  fields: [
    { name: 'accountNumber', type: 'text', unique: true, index: true, required: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'application', type: 'relationship', relationTo: 'applications', index: true, access: { create: noField, update: noField } },
    { name: 'type', type: 'select', options: ['Everyday', 'Savings', 'Business'], defaultValue: 'Everyday', access: { update: noField } },
    { name: 'nickname', type: 'text', maxLength: 60, access: { create: noField } },
    { name: 'lockedUntil', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Set by the customer (fixed deposit). Money cannot leave this account before this date. It can be extended but never shortened.' } },
    { name: 'savingsTarget', type: 'number', min: 0, access: { create: noField }, admin: { description: 'Ngwee. Optional savings goal.' } },
    { name: 'targetDate', type: 'date', access: { create: noField } },
    { name: 'currency', type: 'text', defaultValue: 'ZMW', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'status', type: 'select', defaultValue: 'pending-approval', options: [...accountStatuses], index: true, admin: { position: 'sidebar', description: 'Approving the application sets this to approved. The first confirmed deposit makes it active.' } },
    { name: 'balance', type: 'number', defaultValue: 0, access: { create: noField, update: noField }, admin: { readOnly: true, description: 'In ngwee (100 ngwee = K1). Changed only by ledger postings.' } },
    { name: 'balanceDisplay', type: 'text', virtual: true, access: { create: noField, update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => formatMoney(Number(siblingData?.balance ?? 0))] } },
    { name: 'commitmentAcceptedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'When the customer accepted that the founding commitment fee is non-refundable and that they cannot transact before we are licensed.' } },
    { name: 'commitmentTermsVersion', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'commitmentPaidAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Set when staff record the founding commitment fee under Commitment fees.' } },
    { name: 'activatedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
