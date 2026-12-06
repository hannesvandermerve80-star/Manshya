import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'
import { postAdjustment } from '../lib/ledger'
import { formatMoney } from '../lib/money'
import { addNotification, emailAlert, ownerId } from '../lib/alerts'

/** Staff post bank charges, refunds, reversals and corrections. Each one is a new ledger entry with a reason. Nothing is ever edited. */
export const Adjustments: CollectionConfig = {
  slug: 'adjustments',
  admin: { group: 'Banking operations', useAsTitle: 'reason', defaultColumns: ['account', 'kind', 'direction', 'amountKwacha', 'createdAt'] },
  access: { create: hasRole('operations'), read: hasRole('operations', 'compliance', 'teller', 'support'), update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, req }) => {
      if (operation === 'create') {
        const amount = Math.round(Number(data.amountKwacha) * 100)
        if (!Number.isFinite(amount) || amount <= 0) throw new APIError('Enter the amount in kwacha.', 400)
        const direction = data.kind === 'fee' ? 'debit' : data.kind === 'refund' ? 'credit' : data.direction
        if (direction !== 'credit' && direction !== 'debit') throw new APIError('Choose whether this credits or debits the account.', 400)
        if (data.kind === 'reversal' && !String(data.relatedReference ?? '').trim()) throw new APIError('Enter the reference of the transaction you are reversing.', 400)
        data.direction = direction; data.createdBy = req.user?.id
        if (direction === 'debit') {
          // Staff can never debit a customer on their own. A debit waits here until a different staff member approves it.
          data.status = 'pending-approval'
          return data
        }
        const entry = await postAdjustment(req.payload, req, { accountId: data.account, kind: data.kind, direction, amount, reason: String(data.reason).trim(), relatedReference: data.relatedReference ? String(data.relatedReference).trim() : undefined })
        data.status = 'posted'; data.transaction = entry.id
        return data
      }
      // Update: only a pending debit can be decided, only by someone other than its creator, and only to approve or reject it.
      if (!originalDoc || originalDoc.status !== 'pending-approval') throw new APIError('This adjustment has already been decided and cannot be changed.', 409)
      if (data.status !== 'posted' && data.status !== 'rejected') throw new APIError('Approve or reject this adjustment.', 400)
      const creator = typeof originalDoc.createdBy === 'object' ? originalDoc.createdBy?.id : originalDoc.createdBy
      if (!req.user || String(creator) === String(req.user.id)) throw new APIError('A different staff member must approve this debit. You cannot approve your own entry.', 403)
      data.approvedBy = req.user.id; data.decidedAt = new Date().toISOString()
      if (data.status === 'rejected') {
        if (!String(data.decisionNote ?? '').trim()) throw new APIError('Say why you are rejecting this debit.', 400)
        return data
      }
      const entry = await postAdjustment(req.payload, req, { accountId: typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account, kind: originalDoc.kind, direction: 'debit', amount: Math.round(Number(originalDoc.amountKwacha) * 100), reason: String(originalDoc.reason).trim(), relatedReference: originalDoc.relatedReference ? String(originalDoc.relatedReference).trim() : undefined })
      data.transaction = entry.id
      return data
    }],
    afterChange: [async ({ doc, operation, previousDoc, req }) => {
      const justPosted = doc.status === 'posted' && (operation === 'create' || previousDoc?.status !== 'posted')
      if (!justPosted) return
      const account = await req.payload.findByID({ collection: 'accounts', id: ownerId(doc.account), depth: 0, overrideAccess: true, req })
      const title = doc.kind === 'fee' ? 'Bank charge' : doc.kind === 'refund' ? 'Refund received' : 'Account adjustment'
      const body = `${formatMoney(Math.round(doc.amountKwacha * 100))} ${doc.direction === 'credit' ? 'credited to' : 'debited from'} account ${account.accountNumber}. ${doc.reason}`
      await addNotification(req.payload, req, ownerId(account.owner), title, body, 'money')
      void emailAlert(req.payload, ownerId(account.owner), title, body)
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
    { name: 'status', type: 'select', defaultValue: 'posted', options: [{ label: 'Posted', value: 'posted' }, { label: 'Waiting for a second approver', value: 'pending-approval' }, { label: 'Rejected', value: 'rejected' }], access: { create: noField, update: ({ req }) => req.user?.collection === 'admins' }, admin: { position: 'sidebar', description: 'A debit waits here until a different staff member approves it. Set Posted to approve or Rejected to refuse.' } },
    { name: 'decisionNote', type: 'text', maxLength: 200, access: { create: noField }, admin: { description: 'Required when rejecting.' } },
    { name: 'approvedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'createdBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
