import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, isStaff } from './banking-access'

/** Staff post bank charges, refunds, reversals and corrections. Each one is a new ledger entry with a reason. Nothing is ever edited. */
export const Adjustments: CollectionConfig = {
  slug: 'adjustments',
  admin: { group: 'Banking operations', useAsTitle: 'reason', defaultColumns: ['account', 'kind', 'direction', 'amountKwacha', 'createdAt'] },
  // Staff create and decide adjustments on the staff queue (src/lib/staff-money.ts), where the posting and the record
  // commit in one ledger transaction. No other path can create or change one.
  access: { create: () => false, read: hasRole('operations', 'compliance', 'teller', 'support', 'finance', 'audit'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, req }) => {
      if (req.context?.staffDecision !== true) throw new APIError('Post and decide adjustments on the staff queue (/staff/queue).', 403)
      return data
    }],
  },
  fields: [
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'kind', type: 'select', required: true, options: ['fee', 'refund', 'reversal', 'adjustment'], access: { update: noField } },
    { name: 'direction', type: 'select', options: ['credit', 'debit'], access: { update: noField }, admin: { description: 'Fees always debit and refunds always credit. Choose for reversals and adjustments. Every debit must be approved by a second staff member before it posts.' } },
    { name: 'amountKwacha', type: 'number', required: true, min: 0.01, access: { update: noField } },
    { name: 'reason', type: 'text', required: true, maxLength: 200, access: { update: noField }, admin: { description: 'Shown to the customer.' } },
    { name: 'relatedReference', type: 'text', access: { update: noField }, admin: { description: 'The transaction reference this reverses or refunds.' } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'status', type: 'select', defaultValue: 'posted', options: [{ label: 'Posted', value: 'posted' }, { label: 'Waiting for a second approver', value: 'pending-approval' }, { label: 'Rejected', value: 'rejected' }], access: { create: noField, update: ({ req }) => isStaff(req) }, admin: { position: 'sidebar', description: 'A debit waits here until a different staff member approves it. Set Posted to approve or Rejected to refuse.' } },
    { name: 'decisionNote', type: 'text', maxLength: 200, access: { create: noField }, admin: { description: 'Required when rejecting.' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'createdBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
