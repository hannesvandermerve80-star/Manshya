import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'
import { commitmentFeeNgwee } from '../lib/commitment'
import { addNotification, emailAlert } from '../lib/alerts'
import { formatMoney } from '../lib/money'

/**
 * Staff record that a customer's founding commitment fee has actually arrived (bank transfer, mobile money or cash).
 * This is NOT a deposit: nothing is posted to the ledger and the account balance does not change.
 * One fee per account. The customer must have accepted the non-refundable terms first.
 */
export const CommitmentFees: CollectionConfig = {
  slug: 'commitment-fees',
  labels: { singular: 'Commitment fee', plural: 'Commitment fees' },
  admin: { group: 'Banking operations', useAsTitle: 'externalReference', defaultColumns: ['externalReference', 'account', 'amountKwacha', 'method', 'createdAt'], description: 'Non-refundable founding fees paid before we are licensed. These are not deposits and never change a balance.' },
  access: { create: hasRole('teller', 'operations'), read: hasRole('teller', 'operations', 'compliance', 'support'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, req }) => {
      if (operation !== 'create') return data
      const fee = commitmentFeeNgwee()
      if (Math.round(Number(data.amountKwacha) * 100) !== fee) throw new APIError(`The founding commitment fee is exactly ${formatMoney(fee)}.`, 400)
      const account = await req.payload.findByID({ collection: 'accounts', id: data.account, depth: 0, overrideAccess: true, req })
      if (!['approved', 'active'].includes(account.status ?? '')) throw new APIError('The application must be approved before the fee can be recorded.', 400)
      if (!account.commitmentAcceptedAt) throw new APIError('This customer has not yet accepted the non-refundable terms in their dashboard. Ask them to do that first.', 400)
      if (account.commitmentPaidAt) throw new APIError('The founding commitment fee is already recorded for this account.', 409)
      data.externalReference = String(data.externalReference).trim()
      data.amount = fee
      data.createdBy = req.user?.id
      return data
    }],
    afterChange: [async ({ doc, operation, req }) => {
      if (operation !== 'create') return
      const accountId = typeof doc.account === 'object' ? doc.account.id : doc.account
      const account = await req.payload.update({ collection: 'accounts', id: accountId, depth: 1, overrideAccess: true, req, context: { ledger: true }, data: { commitmentPaidAt: new Date().toISOString() } })
      const owner = typeof account.owner === 'object' ? account.owner : null
      if (!owner) return
      const message = `We received your founding commitment fee of ${formatMoney(doc.amount)} for account ${account.accountNumber}. Thank you. It is non-refundable and is not a deposit. Your balance stays K 0.00 and you cannot transact until we are granted our banking licence. We will tell you as soon as that changes.`
      await addNotification(req.payload, req, owner.id, 'Founding commitment fee received', message, 'account')
      void emailAlert(req.payload, owner.id, 'Founding commitment fee received', message, true)
    }],
  },
  fields: [
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, unique: true, index: true },
    { name: 'amountKwacha', type: 'number', required: true, admin: { description: 'The fee received, in kwacha. It must equal the commitment fee exactly.' } },
    { name: 'method', type: 'select', required: true, options: ['bank-transfer', 'mobile-money', 'cash'] },
    { name: 'externalReference', type: 'text', required: true, unique: true, index: true, admin: { description: 'The bank, mobile money or receipt reference. Must be unique.' } },
    { name: 'receivedAt', type: 'date' },
    { name: 'note', type: 'textarea', maxLength: 500 },
    { name: 'amount', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Ngwee. Set by the system.' } },
    { name: 'createdBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
