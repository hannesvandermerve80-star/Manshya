import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'
import { postAdjustment } from '../lib/ledger'
import { formatMoney } from '../lib/money'
import { addNotification, emailAlert, ownerId } from '../lib/alerts'

/** Staff post bank charges, refunds, reversals and corrections. Each one is a new ledger entry with a reason. Nothing is ever edited. */
export const Adjustments: CollectionConfig = {
  slug: 'adjustments',
  admin: { group: 'Banking operations', useAsTitle: 'reason', defaultColumns: ['account', 'kind', 'direction', 'amountKwacha', 'createdAt'] },
  access: { create: hasRole('operations'), read: hasRole('operations', 'compliance', 'teller', 'support'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, req }) => {
      if (operation !== 'create') return data
      const amount = Math.round(Number(data.amountKwacha) * 100)
      if (!Number.isFinite(amount) || amount <= 0) throw new APIError('Enter the amount in kwacha.', 400)
      const direction = data.kind === 'fee' ? 'debit' : data.kind === 'refund' ? 'credit' : data.direction
      if (direction !== 'credit' && direction !== 'debit') throw new APIError('Choose whether this credits or debits the account.', 400)
      if (data.kind === 'reversal' && !String(data.relatedReference ?? '').trim()) throw new APIError('Enter the reference of the transaction you are reversing.', 400)
      const entry = await postAdjustment(req.payload, req, { accountId: data.account, kind: data.kind, direction, amount, reason: String(data.reason).trim(), relatedReference: data.relatedReference ? String(data.relatedReference).trim() : undefined })
      data.direction = direction; data.transaction = entry.id; data.createdBy = req.user?.id
      return data
    }],
    afterChange: [async ({ doc, operation, req }) => {
      if (operation !== 'create') return
      const account = await req.payload.findByID({ collection: 'accounts', id: ownerId(doc.account), depth: 0, overrideAccess: true, req })
      const title = doc.kind === 'fee' ? 'Bank charge' : doc.kind === 'refund' ? 'Refund received' : 'Account adjustment'
      const body = `${formatMoney(Math.round(doc.amountKwacha * 100))} ${doc.direction === 'credit' ? 'credited to' : 'debited from'} account ${account.accountNumber}. ${doc.reason}`
      await addNotification(req.payload, req, ownerId(account.owner), title, body, 'money')
      void emailAlert(req.payload, ownerId(account.owner), title, body)
    }],
  },
  fields: [
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'kind', type: 'select', required: true, options: ['fee', 'refund', 'reversal', 'adjustment'] },
    { name: 'direction', type: 'select', options: ['credit', 'debit'], admin: { description: 'Fees always debit and refunds always credit. Choose for reversals and adjustments.' } },
    { name: 'amountKwacha', type: 'number', required: true, min: 0.01 },
    { name: 'reason', type: 'text', required: true, maxLength: 200, admin: { description: 'Shown to the customer.' } },
    { name: 'relatedReference', type: 'text', admin: { description: 'The transaction reference this reverses or refunds.' } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'createdBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
