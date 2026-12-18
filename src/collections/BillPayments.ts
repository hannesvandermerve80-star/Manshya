import { APIError, type CollectionConfig } from 'payload'
import { noField, staffField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'
import { addNotification, emailAlert, ownerId } from '../lib/alerts'
import { formatMoney } from '../lib/money'

/** Categories offered in Payments (in this order). The older internet, school-fees and retail categories stay valid for existing payments. */
export const paymentCategories = ['electricity', 'water', 'airtime', 'data', 'tv', 'municipal', 'other'] as const
export const billCategories = [...paymentCategories, 'internet', 'school-fees', 'retail'] as const

/**
 * A customer asks us to pay a bill; the amount is reserved (held) from that moment. Staff approve it, a different
 * person pays the biller and marks it paid (posting the debit, spending the hold); "failed" releases the hold. Decided
 * on the staff queue only (src/lib/staff-decisions.ts).
 * There is no direct biller integration yet.
 */
export const BillPayments: CollectionConfig = {
  slug: 'bill-payments',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'category', 'biller', 'amount', 'status', 'createdAt'] },
  // Nobody edits a payment directly (admin panel or API): staff decide it on the staff queue (/staff/queue), where the
  // decision, the money and the reservation move together in one ledger transaction (src/lib/staff-decisions.ts).
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, originalDoc, operation, req }) => {
      if (operation === 'update' && originalDoc && data.status !== undefined && data.status !== originalDoc.status && req.context?.staffDecision !== true) throw new APIError('Decide this payment on the staff queue (/staff/queue).', 403)
      return data
    }],
    afterChange: [async ({ doc, previousDoc, req }) => {
      if (!previousDoc || doc.status === previousDoc.status || !['paid', 'failed'].includes(doc.status)) return
      const owner = ownerId(doc.owner)
      const title = doc.status === 'paid' ? 'Payment made' : 'Payment could not be made'
      const body = doc.status === 'paid' ? `${formatMoney(doc.amount)} was paid to ${doc.biller} (${doc.reference}).` : `Your payment ${doc.reference} to ${doc.biller} was not made. ${doc.staffNote ?? ''}`
      // The in-app notification is written in the decision's transaction. The email is sent by the decision only after
      // that transaction commits (src/lib/staff-decisions.ts), so a decision that rolls back never emails the customer.
      await addNotification(req.payload, req, owner, title, body, 'money')
      if (req.context?.staffDecision !== true) void emailAlert(req.payload, owner, title, body)
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'category', type: 'select', required: true, options: [...billCategories], access: { update: noField } },
    { name: 'biller', type: 'text', required: true, maxLength: 100, access: { update: noField } },
    { name: 'customerReference', type: 'text', required: true, maxLength: 80, access: { update: noField }, admin: { description: 'Meter number, account number, student number, phone number...' } },
    { name: 'amount', label: 'Amount', type: 'number', required: true, access: { update: noField }, admin: { components: { Cell: '/components/admin/KwachaCell#KwachaCell' }, description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'status', type: 'select', defaultValue: 'pending', options: [{ label: 'Pending', value: 'pending' }, { label: 'Approved, waiting for a second person to pay', value: 'approved' }, 'paid', 'failed'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { update: staffField }, admin: { description: 'Visible to the customer. Required when marking failed.' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'paidBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'hold', type: 'relationship', relationTo: 'holds', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'The funds reserved when the customer asked. Paying spends them; rejecting releases them.' } },
  ],
}
