import type { CollectionConfig } from 'payload'
import { noField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'

/**
 * Every card message from the card network: authorisations (approved or declined), captures, reversals and refunds.
 * Written only by the card processing code (src/lib/card-auth.ts); the customer reads their own, staff read all.
 * No card number, CVV or PIN is ever stored: cards are identified by the processor's token.
 */
export const CardTransactions: CollectionConfig = {
  slug: 'card-transactions',
  admin: { group: 'Banking operations', useAsTitle: 'networkReference', defaultColumns: ['networkReference', 'kind', 'merchantName', 'amount', 'status', 'createdAt'], description: 'Card authorisations, captures, reversals and refunds from the card network. Read only.' },
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE, 'risk'), update: () => false, delete: () => false },
  fields: [
    { name: 'networkReference', access: { create: noField, update: noField }, type: 'text', required: true, unique: true, index: true, admin: { description: 'The network\'s reference for this message; the same reference is never processed twice.' } },
    { name: 'kind', access: { create: noField, update: noField }, type: 'select', required: true, options: [{ label: 'Purchase', value: 'purchase' }, { label: 'Refund', value: 'refund' }] },
    { name: 'card', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'cards', index: true },
    { name: 'account', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'accounts', index: true },
    { name: 'owner', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'users', index: true },
    { name: 'amount', access: { create: noField, update: noField }, type: 'number', required: true, admin: { description: 'Requested amount, in ngwee.' } },
    { name: 'capturedAmount', access: { create: noField, update: noField }, type: 'number', defaultValue: 0 },
    { name: 'refundedAmount', access: { create: noField, update: noField }, type: 'number', defaultValue: 0, admin: { description: 'Purchases only: total refunded against this purchase.' } },
    { name: 'currency', access: { create: noField, update: noField }, type: 'text', defaultValue: 'ZMW' },
    { name: 'merchantName', access: { create: noField, update: noField }, type: 'text', maxLength: 120 },
    { name: 'merchantCategory', access: { create: noField, update: noField }, type: 'text', maxLength: 4, admin: { description: 'Merchant category code (MCC).' } },
    { name: 'merchantCountry', access: { create: noField, update: noField }, type: 'text', maxLength: 2 },
    { name: 'channel', access: { create: noField, update: noField }, type: 'select', options: ['pos', 'contactless', 'online', 'atm'] },
    { name: 'status', access: { create: noField, update: noField }, type: 'select', required: true, index: true, options: [
      { label: 'Authorised (funds held)', value: 'authorized' }, { label: 'Declined', value: 'declined' },
      { label: 'Captured', value: 'captured' }, { label: 'Reversed (hold released)', value: 'reversed' },
      { label: 'Refunded', value: 'refunded' },
    ] },
    { name: 'declineReason', access: { create: noField, update: noField }, type: 'text', maxLength: 60 },
    { name: 'cardTokenHash', access: { create: noField, update: noField }, type: 'text', maxLength: 64, admin: { readOnly: true, description: 'SHA-256 fingerprint of the processor token the message named (the token itself is not stored here). Lets a retry be matched to its original message even when the token named no card.' } },
    { name: 'hold', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'holds' },
    { name: 'originalReference', access: { create: noField, update: noField }, type: 'text', index: true, admin: { description: 'Refunds only: the purchase being refunded.' } },
    { name: 'ledgerReference', access: { create: noField, update: noField }, type: 'text', index: true },
    { name: 'adapter', access: { create: noField, update: noField }, type: 'text', maxLength: 30, admin: { description: 'Which card network adapter delivered this message. "mock" is the sandbox simulator.' } },
  ],
}
