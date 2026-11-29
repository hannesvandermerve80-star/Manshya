import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'
import { postDeposit } from '../lib/ledger'
import { notifyEmail } from '../lib/notify'
import { formatMoney } from '../lib/money'

/**
 * Staff record money that has actually arrived (bank transfer, mobile money or cash) against an account number.
 * Saving the record credits the account. The first deposit also activates an approved account.
 * The external reference is unique so the same payment cannot be credited twice.
 */
export const Deposits: CollectionConfig = {
  slug: 'deposits',
  admin: { group: 'Banking operations', useAsTitle: 'externalReference', defaultColumns: ['externalReference', 'account', 'amountKwacha', 'method', 'createdAt'] },
  access: { create: hasRole('teller', 'operations'), read: hasRole('teller', 'operations', 'compliance', 'support'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, req }) => {
      if (operation !== 'create') return data
      const amount = Math.round(Number(data.amountKwacha) * 100)
      if (!Number.isFinite(amount) || amount <= 0) throw new APIError('Enter the amount received in kwacha.', 400)
      const externalReference = String(data.externalReference).trim()
      const duplicate = await req.payload.count({ collection: 'transactions', where: { reference: { equals: `DEP-${externalReference}` } }, overrideAccess: true, req })
      if (duplicate.totalDocs) throw new APIError('A deposit with this reference has already been credited.', 409)
      data.externalReference = externalReference
      const entry = await postDeposit(req.payload, req, { accountId: data.account, amount, method: data.method, externalReference })
      data.transaction = entry.id
      data.createdBy = req.user?.id
      return data
    }],
    afterChange: [async ({ doc, operation, req }) => {
      if (operation !== 'create') return
      const account = await req.payload.findByID({ collection: 'accounts', id: typeof doc.account === 'object' ? doc.account.id : doc.account, depth: 1, overrideAccess: true, req })
      const owner = typeof account.owner === 'object' ? account.owner : null
      if (owner?.email) void notifyEmail(owner.email, 'Manshya: deposit received', `We received ${formatMoney(Math.round(doc.amountKwacha * 100))} into account ${account.accountNumber}. Sign in to see your balance.`)
    }],
  },
  fields: [
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'amountKwacha', type: 'number', required: true, min: 0.01, admin: { description: 'Amount received, in kwacha (for example 1250.50).' } },
    { name: 'method', type: 'select', required: true, options: ['bank-transfer', 'mobile-money', 'cash', 'cheque'] },
    { name: 'externalReference', type: 'text', required: true, unique: true, index: true, admin: { description: 'The bank, mobile money or receipt reference. Must be unique.' } },
    { name: 'receivedAt', type: 'date' },
    { name: 'note', type: 'textarea', maxLength: 500 },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'createdBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
