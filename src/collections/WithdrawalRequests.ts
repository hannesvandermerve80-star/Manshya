import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, ownerOrStaff, staffField } from './banking-access'
import { postWithdrawal, releaseRequestHold } from '../lib/ledger'
import { claimStatus } from '../lib/gl'

/**
 * A customer asks to move money out; the amount is reserved (held) from that moment. One staff member approves it and
 * a different one pays it out; marking it "paid" posts the debit, spending the hold. "rejected" releases the hold and
 * leaves the balance untouched. Paid and rejected requests cannot be changed.
 */
export const WithdrawalRequests: CollectionConfig = {
  slug: 'withdrawal-requests',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amountKwacha', 'status', 'createdAt'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, originalDoc, req }) => {
      if (!originalDoc || data.status === undefined || data.status === originalDoc.status) return data
      if (['paid', 'rejected'].includes(originalDoc.status)) throw new APIError('This request is already closed.', 409)
      // Two people are needed to pay out: one checks and approves, a different one releases the payment.
      // Every decision is claimed at the database against the status that was read, so two staff members deciding
      // the same request at once (approve and reject, or pay and reject) can never both win.
      const stale = () => new APIError('This request was changed by someone else meanwhile. Reload it.', 409)
      if (data.status === 'approved') {
        if (originalDoc.status !== 'pending') throw new APIError('Only a pending request can be approved.', 409)
        data.approvedBy = req.user?.id; data.approvedAt = new Date().toISOString()
        if (!(await claimStatus(req.payload, req, 'withdrawal_requests', originalDoc.id, 'pending', 'approved', { approved_by_id: req.user?.id ?? null, approved_at: data.approvedAt }))) throw stale()
        return data
      }
      if (data.status === 'paid') {
        const approver = typeof originalDoc.approvedBy === 'object' ? originalDoc.approvedBy?.id : originalDoc.approvedBy
        if (originalDoc.status !== 'approved' || !approver) throw new APIError('Approve this request first. A different staff member then releases the payment.', 409)
        if (!req.user || String(approver) === String(req.user.id)) throw new APIError('A different staff member must release this payment. You approved it, so you cannot also pay it.', 403)
        data.paidBy = req.user.id
        const accountId = typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account
        // The claim commits with the payout's posting: if another decision won meanwhile, no money moves.
        const entry = await postWithdrawal(req.payload, req, { accountId, amount: originalDoc.amount, reference: originalDoc.reference, payout: originalDoc.payoutMethod, holdId: idOf(originalDoc.hold),
          then: async (posted, request) => { if (!(await claimStatus(req.payload, request, 'withdrawal_requests', originalDoc.id, 'approved', 'paid', { paid_by_id: req.user!.id, transaction_id: posted.id }))) throw stale() } })
        data.transaction = entry.id
      }
      if (data.status === 'rejected') {
        const note = String(data.staffNote ?? originalDoc.staffNote ?? '').trim()
        if (!note) throw new APIError('Add a note for the customer explaining why the request was rejected.', 400)
        if (note.length > 500) throw new APIError('Keep the note to 500 characters.', 400)
        if (!(await claimStatus(req.payload, req, 'withdrawal_requests', originalDoc.id, originalDoc.status, 'rejected', { staff_note: note }))) throw stale()
      }
      return data
    }],
    // The hold is released only after the rejection is saved: if the save fails, the funds stay reserved (the safe
    // side) instead of being freed for a request that is still open. A release that fails is logged; saving the
    // rejected request again (any edit, such as its note) retries it, and the hold still expires on its own.
    afterChange: [async ({ doc, operation, req }) => {
      if (operation !== 'update' || doc.status !== 'rejected') return
      try { await releaseRequestHold(req.payload, req, idOf(doc.hold)) }
      catch (error) { console.error('[holds] release after rejection failed:', doc.reference, error instanceof Error ? error.message : error) }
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
    { name: 'status', type: 'select', defaultValue: 'pending', options: [{ label: 'Pending', value: 'pending' }, { label: 'Approved, waiting for a second person to pay', value: 'approved' }, 'paid', 'rejected'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'staffNote', type: 'textarea', maxLength: 500, access: { update: staffField }, admin: { description: 'Visible to the customer. Required when rejecting.' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'approvedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'paidBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'payoutStatus', type: 'select', options: [{ label: 'Settled by the provider', value: 'settled' }, { label: 'Returned by the provider (customer credited back)', value: 'returned' }], access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Set by the payment gateway after the payout is released.' } },
    { name: 'hold', type: 'relationship', relationTo: 'holds', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'The funds reserved when the customer asked. Paying spends them; rejecting releases them.' } },
  ],
}

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string | null | undefined)) ?? null
