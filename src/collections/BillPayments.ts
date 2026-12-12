import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, ownerOrStaff, staffField } from './banking-access'
import { postPayment, releaseRequestHold } from '../lib/ledger'
import { claimStatus } from '../lib/gl'
import { addNotification, emailAlert, ownerId } from '../lib/alerts'
import { formatMoney } from '../lib/money'

export const billCategories = ['electricity', 'water', 'internet', 'school-fees', 'retail', 'other'] as const

/**
 * A customer asks us to pay a bill; the amount is reserved (held) from that moment. Staff pay the biller and mark it
 * "paid", which posts the debit, spending the hold. "failed" releases the hold and leaves the balance untouched.
 * There is no direct biller integration yet.
 */
export const BillPayments: CollectionConfig = {
  slug: 'bill-payments',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'category', 'biller', 'amountKwacha', 'status', 'createdAt'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, originalDoc, req }) => {
      if (!originalDoc || data.status === undefined || data.status === originalDoc.status) return data
      if (['paid', 'failed'].includes(originalDoc.status)) throw new APIError('This payment is already closed.', 409)
      // Every decision is claimed at the database against the status that was read, so two staff members deciding
      // the same payment at once can never both win.
      const stale = () => new APIError('This payment was changed by someone else meanwhile. Reload it.', 409)
      if (data.status === 'approved') {
        if (originalDoc.status !== 'pending') throw new APIError('Only a pending payment can be approved.', 409)
        data.approvedBy = req.user?.id
        if (!(await claimStatus(req.payload, req, 'bill_payments', originalDoc.id, 'pending', 'approved', { approved_by_id: req.user?.id ?? null }))) throw stale()
        return data
      }
      if (data.status === 'paid') {
        const approver = typeof originalDoc.approvedBy === 'object' ? originalDoc.approvedBy?.id : originalDoc.approvedBy
        if (originalDoc.status !== 'approved' || !approver) throw new APIError('Approve this payment first. A different staff member then releases it.', 409)
        if (!req.user || String(approver) === String(req.user.id)) throw new APIError('A different staff member must release this payment. You approved it, so you cannot also pay it.', 403)
        data.paidBy = req.user.id
        const accountId = typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account
        const entry = await postPayment(req.payload, req, { accountId, amount: originalDoc.amount, reference: originalDoc.reference, narrative: `Payment ${originalDoc.reference}: ${originalDoc.biller} (${originalDoc.customerReference})`, holdId: idOf(originalDoc.hold),
          then: async (posted, request) => { if (!(await claimStatus(req.payload, request, 'bill_payments', originalDoc.id, 'approved', 'paid', { paid_by_id: req.user!.id, transaction_id: posted.id }))) throw stale() } })
        data.transaction = entry.id
      }
      if (data.status === 'failed') {
        const note = String(data.staffNote ?? originalDoc.staffNote ?? '').trim()
        if (!note) throw new APIError('Add a note for the customer explaining why the payment failed.', 400)
        if (note.length > 500) throw new APIError('Keep the note to 500 characters.', 400)
        if (!(await claimStatus(req.payload, req, 'bill_payments', originalDoc.id, originalDoc.status, 'failed', { staff_note: note }))) throw stale()
      }
      return data
    }],
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      // The hold is released only after "failed" is saved, so a failed save never frees funds for an open payment.
      // Saving the failed payment again retries a release that did not complete.
      if (operation === 'update' && doc.status === 'failed') {
        try { await releaseRequestHold(req.payload, req, idOf(doc.hold)) }
        catch (error) { console.error('[holds] release after failure failed:', doc.reference, error instanceof Error ? error.message : error) }
      }
      if (!previousDoc || doc.status === previousDoc.status || !['paid', 'failed'].includes(doc.status)) return
      const owner = ownerId(doc.owner)
      const title = doc.status === 'paid' ? 'Payment made' : 'Payment could not be made'
      const body = doc.status === 'paid' ? `${formatMoney(doc.amount)} was paid to ${doc.biller} (${doc.reference}).` : `Your payment ${doc.reference} to ${doc.biller} was not made. ${doc.staffNote ?? ''}`
      await addNotification(req.payload, req, owner, title, body, 'money')
      void emailAlert(req.payload, owner, title, body)
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'category', type: 'select', required: true, options: [...billCategories], access: { update: noField } },
    { name: 'biller', type: 'text', required: true, maxLength: 100, access: { update: noField } },
    { name: 'customerReference', type: 'text', required: true, maxLength: 80, access: { update: noField }, admin: { description: 'Meter number, account number, student number, phone number...' } },
    { name: 'amount', type: 'number', required: true, access: { update: noField }, admin: { description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'status', type: 'select', defaultValue: 'pending', options: [{ label: 'Pending', value: 'pending' }, { label: 'Approved, waiting for a second person to pay', value: 'approved' }, 'paid', 'failed'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { update: staffField }, admin: { description: 'Visible to the customer. Required when marking failed.' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'paidBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'hold', type: 'relationship', relationTo: 'holds', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'The funds reserved when the customer asked. Paying spends them; rejecting releases them.' } },
  ],
}

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string | null | undefined)) ?? null
