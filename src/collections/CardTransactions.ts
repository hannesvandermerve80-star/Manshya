import type { CollectionConfig } from 'payload'
import { ownerOrStaff } from './banking-access'

/**
 * Every card message from the card network: authorisations (approved or declined), captures, reversals and refunds.
 * Written only by the card processing code (src/lib/card-auth.ts); the customer reads their own, staff read all.
 * No card number, CVV or PIN is ever stored: cards are identified by the processor's token.
 */
export const CardTransactions: CollectionConfig = {
  slug: 'card-transactions',
  admin: { group: 'Banking operations', useAsTitle: 'networkReference', defaultColumns: ['networkReference', 'kind', 'merchantName', 'amount', 'status', 'createdAt'], description: 'Card authorisations, captures, reversals and refunds from the card network. Read only.' },
  access: { create: () => false, read: ownerOrStaff, update: () => false, delete: () => false },
  fields: [
    { name: 'networkReference', type: 'text', required: true, unique: true, index: true, admin: { description: 'The network\'s reference for this message; the same reference is never processed twice.' } },
    { name: 'kind', type: 'select', required: true, options: [{ label: 'Purchase', value: 'purchase' }, { label: 'Refund', value: 'refund' }] },
    { name: 'card', type: 'relationship', relationTo: 'cards', index: true },
    { name: 'account', type: 'relationship', relationTo: 'accounts', index: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', index: true },
    { name: 'amount', type: 'number', required: true, admin: { description: 'Requested amount, in ngwee.' } },
    { name: 'capturedAmount', type: 'number', defaultValue: 0 },
    { name: 'refundedAmount', type: 'number', defaultValue: 0, admin: { description: 'Purchases only: total refunded against this purchase.' } },
    { name: 'currency', type: 'text', defaultValue: 'ZMW' },
    { name: 'merchantName', type: 'text', maxLength: 120 },
    { name: 'merchantCategory', type: 'text', maxLength: 4, admin: { description: 'Merchant category code (MCC).' } },
    { name: 'merchantCountry', type: 'text', maxLength: 2 },
    { name: 'channel', type: 'select', options: ['pos', 'contactless', 'online', 'atm'] },
    { name: 'status', type: 'select', required: true, index: true, options: [
      { label: 'Authorised (funds held)', value: 'authorized' }, { label: 'Declined', value: 'declined' },
      { label: 'Captured', value: 'captured' }, { label: 'Reversed (hold released)', value: 'reversed' },
      { label: 'Refunded', value: 'refunded' },
    ] },
    { name: 'declineReason', type: 'text', maxLength: 60 },
    { name: 'hold', type: 'relationship', relationTo: 'holds' },
    { name: 'originalReference', type: 'text', index: true, admin: { description: 'Refunds only: the purchase being refunded.' } },
    { name: 'ledgerReference', type: 'text', index: true },
    { name: 'adapter', type: 'text', maxLength: 30, admin: { description: 'Which card network adapter delivered this message. "mock" is the sandbox simulator.' } },
  ],
}
