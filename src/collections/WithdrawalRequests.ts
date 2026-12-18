import { APIError, type CollectionConfig } from 'payload'
import { noField, staffField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'

/**
 * A customer asks to move money out; the amount is reserved (held) from that moment. One staff member approves it and
 * a different one pays it out, which posts the debit and spends the hold; "rejected" releases the hold and leaves the
 * balance untouched. Decisions are made on the staff queue only (src/lib/staff-decisions.ts).
 */
export const WithdrawalRequests: CollectionConfig = {
  slug: 'withdrawal-requests',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amount', 'status', 'createdAt'] },
  // Nobody edits a request directly (admin panel or API): staff decide it on the staff queue (/staff/queue), where the
  // decision, the money and the reservation move together in one ledger transaction (src/lib/staff-decisions.ts).
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, originalDoc, operation, req }) => {
      if (operation === 'update' && originalDoc && data.status !== undefined && data.status !== originalDoc.status && req.context?.staffDecision !== true) throw new APIError('Decide this request on the staff queue (/staff/queue).', 403)
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'amount', label: 'Amount', type: 'number', required: true, access: { update: noField }, admin: { components: { Cell: '/components/admin/KwachaCell#KwachaCell' }, description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'payoutMethod', type: 'select', required: true, options: ['bank-account', 'mobile-money'], access: { update: noField } },
    { name: 'payoutDetails', type: 'text', required: true, maxLength: 200, access: { update: noField }, admin: { description: 'Where to send the money.' } },
    { name: 'status', type: 'select', defaultValue: 'pending', options: [{ label: 'Pending', value: 'pending' }, { label: 'Approved, waiting for a second person to pay', value: 'approved' }, 'paid', 'rejected'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { update: staffField }, admin: { description: 'Visible to the customer. Required when rejecting.' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'approvedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'paidBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'payoutStatus', type: 'select', options: [{ label: 'Settled by the provider', value: 'settled' }, { label: 'Returned by the provider (credited back, or held in suspense if the account is restricted)', value: 'returned' }], access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Set by the payment gateway after the payout is released.' } },
    { name: 'hold', type: 'relationship', relationTo: 'holds', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'The funds reserved when the customer asked. Paying spends them; rejecting releases them.' } },
  ],
}
