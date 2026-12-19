import type { CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'

/**
 * Every message from a payment provider (EFT and mobile money): money received for a customer, and the result of a
 * payout we sent. Written only by the payment gateway code (src/lib/payment-gateway.ts), under the ledger lock and in
 * the same transaction as any posting it causes. Nobody can create, edit or delete one through the API or the admin
 * panel; operations, compliance and super-admins read them.
 */
export const GatewayMessages: CollectionConfig = {
  slug: 'gateway-messages',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'kind', 'status', 'amount', 'createdAt'], description: 'EFT and mobile-money messages from payment providers. Read only.' },
  access: { create: () => false, read: hasRole('operations', 'compliance', 'risk', 'system-operator', 'audit'), update: () => false, delete: () => false },
  fields: [
    { name: 'reference', access: { create: noField, update: noField }, type: 'text', required: true, unique: true, index: true, admin: { description: 'Rail and provider reference. The same reference is never processed twice.' } },
    { name: 'rail', access: { create: noField, update: noField }, type: 'select', required: true, index: true, options: [{ label: 'EFT (bank transfer)', value: 'eft' }, { label: 'Mobile money', value: 'mobile-money' }] },
    { name: 'kind', access: { create: noField, update: noField }, type: 'select', required: true, options: [{ label: 'Money received', value: 'credit' }, { label: 'Payout result', value: 'payout-result' }] },
    { name: 'providerReference', access: { create: noField, update: noField }, type: 'text', required: true },
    { name: 'fingerprint', access: { create: noField, update: noField }, type: 'text', required: true, admin: { description: 'SHA-256 of the message content. A repeated reference must carry the same content.' } },
    { name: 'status', access: { create: noField, update: noField }, type: 'select', required: true, index: true, options: [
      { label: 'Credited to the customer', value: 'posted' }, { label: 'No matching account (held in suspense)', value: 'unmatched' },
      { label: 'Payout settled', value: 'settled' }, { label: 'Payout returned (credited back, or held in suspense)', value: 'returned' },
    ] },
    { name: 'amount', access: { create: noField, update: noField }, type: 'number', required: true, admin: { description: 'In ngwee.' } },
    { name: 'accountNumber', access: { create: noField, update: noField }, type: 'text', admin: { description: 'The account number the provider named (credits).' } },
    { name: 'account', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'accounts', index: true },
    { name: 'payerName', access: { create: noField, update: noField }, type: 'text', maxLength: 120 },
    { name: 'narrative', access: { create: noField, update: noField }, type: 'text', maxLength: 140 },
    { name: 'withdrawal', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'withdrawal-requests', index: true },
    { name: 'transaction', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'transactions' },
    { name: 'journalReference', access: { create: noField, update: noField }, type: 'text', admin: { description: 'Suspense journal for money with no matching account.' } },
    { name: 'detail', access: { create: noField, update: noField }, type: 'text', maxLength: 200 },
    { name: 'adapter', access: { create: noField, update: noField }, type: 'text' },
  ],
}
