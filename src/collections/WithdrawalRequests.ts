import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, ownerOrStaff, staffField } from './banking-access'
import { postWithdrawal } from '../lib/ledger'

/**
 * A customer asks to move money out. Staff pay it out and mark it "paid"; that posts the debit.
 * "rejected" leaves the balance untouched. Paid and rejected requests cannot be changed.
 */
export const WithdrawalRequests: CollectionConfig = {
  slug: 'withdrawal-requests',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amountKwacha', 'status', 'createdAt'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, originalDoc, req }) => {
      if (!originalDoc || data.status === undefined || data.status === originalDoc.status) return data
      if (['paid', 'rejected'].includes(originalDoc.status)) throw new APIError('This request is already closed.', 409)
      if (data.status === 'paid') {
        const accountId = typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account
        const entry = await postWithdrawal(req.payload, req, { accountId, amount: originalDoc.amount, reference: originalDoc.reference, payout: originalDoc.payoutMethod })
        data.transaction = entry.id
      }
      if (data.status === 'rejected' && !String(data.staffNote ?? originalDoc.staffNote ?? '').trim()) throw new APIError('Add a note for the customer explaining why the request was rejected.', 400)
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'amount', type: 'number', required: true, access: { update: noField }, admin: { description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'payoutMethod', type: 'select', required: true, options: ['bank-account', 'mobile-money'], access: { update: noField } },
    { name: 'payoutDetails', type: 'text', required: true, maxLength: 200, access: { update: noField }, admin: { description: 'Where to send the money.' } },
    { name: 'status', type: 'select', defaultValue: 'pending', options: ['pending', 'paid', 'rejected'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { update: staffField }, admin: { description: 'Visible to the customer. Required when rejecting.' } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
