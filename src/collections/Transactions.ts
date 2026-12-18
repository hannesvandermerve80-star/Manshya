import type { CollectionConfig } from 'payload'
import { noField, ownerOrRoles, MONEY_READERS } from './banking-access'

/** The ledger. Rows are immutable: nobody can edit or delete a posted transaction. Corrections are new rows. */
export const Transactions: CollectionConfig = {
  slug: 'transactions',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['createdAt', 'account', 'type', 'direction', 'amount', 'balanceAfter'] },
  access: { create: () => false, read: ownerOrRoles(...MONEY_READERS), update: () => false, delete: () => false },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, required: true },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'type', type: 'select', required: true, options: ['deposit', 'withdrawal', 'transfer-in', 'transfer-out', 'own-transfer-in', 'own-transfer-out', 'payment', 'fee', 'refund', 'reversal', 'adjustment', 'interest', 'loan-disbursement', 'loan-repayment', 'card-purchase', 'card-refund'] },
    { name: 'direction', type: 'select', required: true, options: ['credit', 'debit'] },
    { name: 'amount', type: 'number', required: true, admin: { description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'balanceAfter', type: 'number', required: true },
    { name: 'narrative', type: 'text', required: true },
    { name: 'counterpartyAccount', type: 'text' },
    { name: 'counterpartyName', type: 'text' },
    { name: 'relatedReference', type: 'text', index: true },
    { name: 'fx', type: 'group', admin: { condition: d => Boolean(d?.fx?.rate), description: 'Set on both legs of a transfer between currencies.' }, fields: [
      { name: 'rate', type: 'text', admin: { description: '1 unit of the sending currency = this many units of the receiving currency.' } },
      { name: 'rateReference', type: 'text', admin: { description: 'The approved exchange rate used.' } },
      { name: 'sentAmount', type: 'number', admin: { description: 'Amount sent, in minor units of the sending currency (before the fee).' } },
      { name: 'sentCurrency', type: 'text' },
      { name: 'fee', type: 'number', admin: { description: 'Fee in minor units of the sending currency.' } },
      { name: 'receivedAmount', type: 'number', admin: { description: 'Amount received, in minor units of the receiving currency.' } },
      { name: 'receivedCurrency', type: 'text' },
    ] },
    { name: 'groupId', type: 'text', index: true },
    { name: 'status', type: 'select', defaultValue: 'posted', options: ['posted'] },
  ],
}
