import { APIError, type CollectionConfig } from 'payload'
import { noField, ownerOrStaff, staffField } from './banking-access'

/**
 * Cash-out code. The customer asks for cash and gets a one-time 8-digit code (shown once).
 * At the counter, staff or an agent enter the code the customer reads out and mark the request "collected";
 * only then is the debit posted (same rule as withdrawals). A wrong or expired code changes nothing.
 * The same code is what an ATM partner would accept later, once an ATM network is connected.
 */
export const CashOutCodes: CollectionConfig = {
  slug: 'cash-out-codes',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amount', 'status', 'expiresAt'] },
  // Codes are paid out at the counter or an ATM and cancelled through src/lib/staff-money.ts, where the debit, the notes
  // and the code's state commit in one ledger transaction. A new code always starts ready.
  access: { create: () => false, read: ownerOrStaff, update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, operation, originalDoc, req }) => {
      if (req.context?.staffDecision === true) return data
      if (operation === 'create' ? (data.status ?? 'ready') !== 'ready' || data.transaction : (data.status !== undefined && data.status !== originalDoc?.status) || data.transaction !== undefined || data.collectedAt !== undefined)
        throw new APIError('Pay out or cancel cash codes on the teller desk or at an ATM.', 403)
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'amount', label: 'Amount', type: 'number', required: true, access: { update: noField }, admin: { components: { Cell: '/components/admin/KwachaCell#KwachaCell' }, description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'channel', type: 'select', defaultValue: 'counter', options: [{ label: 'Counter / agent', value: 'counter' }, { label: 'ATM (when an ATM partner is connected)', value: 'atm' }], access: { create: noField, update: noField } },
    { name: 'codeHash', type: 'text', required: true, access: { read: () => false, create: noField, update: noField }, admin: { hidden: true } },
    { name: 'expiresAt', type: 'date', required: true, access: { update: noField }, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'status', type: 'select', defaultValue: 'ready', options: ['ready', 'collected', 'cancelled'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'collectedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
