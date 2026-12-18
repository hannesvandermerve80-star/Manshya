import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'

/**
 * Staff record money that has actually arrived (bank transfer, mobile money or cash) against an account number.
 * Saving the record credits the account. The first deposit also activates an approved account.
 * The external reference is unique so the same payment cannot be credited twice.
 */
export const Deposits: CollectionConfig = {
  slug: 'deposits',
  admin: { group: 'Banking operations', useAsTitle: 'externalReference', defaultColumns: ['externalReference', 'account', 'amountKwacha', 'method', 'createdAt'] },
  // Deposits are recorded on the teller desk (src/lib/staff-money.ts): the credit and the record commit together.
  access: { create: () => false, read: hasRole('teller', 'operations', 'compliance', 'support', 'finance', 'audit'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, req }) => {
      if (req.context?.staffDecision !== true) throw new APIError('Record deposits on the teller desk (/staff/teller).', 403)
      return data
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
