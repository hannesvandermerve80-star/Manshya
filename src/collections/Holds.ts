import type { CollectionConfig } from 'payload'
import { noField, ownerOrRoles } from './banking-access'

/**
 * Funds reserved on an account (by a card authorisation, or by a customer's withdrawal request or bill payment waiting
 * for staff) until they are captured (posted), released or
 * expire. Available balance = balance - active, unexpired holds. Written only by the ledger (src/lib/ledger.ts);
 * nobody can create, edit or delete a hold through the API or the admin panel.
 */
export const Holds: CollectionConfig = {
  slug: 'holds',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amount', 'status', 'expiresAt'], description: 'Funds reserved by card authorisations, withdrawal requests and bill payments. Managed by the ledger only.' },
  access: { create: () => false, read: ownerOrRoles('operations', 'compliance', 'support', 'risk', 'finance', 'audit'), update: () => false, delete: () => false },
  fields: [
    { name: 'reference', access: { create: noField, update: noField }, type: 'text', required: true, unique: true, index: true },
    { name: 'account', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'owner', access: { create: noField, update: noField }, type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'amount', access: { create: noField, update: noField }, type: 'number', required: true, min: 1, admin: { description: 'In ngwee.' } },
    { name: 'source', access: { create: noField, update: noField }, type: 'select', required: true, defaultValue: 'card', options: [{ label: 'Card authorisation', value: 'card' }, { label: 'Withdrawal request', value: 'withdrawal' }, { label: 'Bill payment', value: 'bill-payment' }, { label: 'Cash Send', value: 'cash-send' }] },
    { name: 'sourceReference', access: { create: noField, update: noField }, type: 'text', index: true, admin: { description: 'The card transaction, withdrawal request or bill payment that placed this hold.' } },
    { name: 'status', access: { create: noField, update: noField }, type: 'select', required: true, defaultValue: 'active', index: true, options: [
      { label: 'Active (funds reserved)', value: 'active' }, { label: 'Captured (posted)', value: 'captured' },
      { label: 'Released', value: 'released' }, { label: 'Expired', value: 'expired' },
    ] },
    { name: 'expiresAt', access: { create: noField, update: noField }, type: 'date', required: true, index: true, admin: { description: 'After this the funds are no longer reserved and the hold cannot be captured.' } },
    { name: 'closedAt', access: { create: noField, update: noField }, type: 'date' },
  ],
}
