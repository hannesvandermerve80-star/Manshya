import type { CollectionConfig } from 'payload'
import { ownerOrStaff } from './banking-access'

/**
 * Funds reserved on an account, for example by a card authorisation, until they are captured (posted), released or
 * expire. Available balance = balance - active, unexpired holds. Written only by the ledger (src/lib/ledger.ts);
 * nobody can create, edit or delete a hold through the API or the admin panel.
 */
export const Holds: CollectionConfig = {
  slug: 'holds',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amount', 'status', 'expiresAt'], description: 'Funds reserved by card authorisations. Managed by the ledger only.' },
  access: { create: () => false, read: ownerOrStaff, update: () => false, delete: () => false },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true },
    { name: 'amount', type: 'number', required: true, min: 1, admin: { description: 'In ngwee.' } },
    { name: 'source', type: 'select', required: true, defaultValue: 'card', options: [{ label: 'Card authorisation', value: 'card' }] },
    { name: 'sourceReference', type: 'text', index: true, admin: { description: 'The card transaction that placed this hold.' } },
    { name: 'status', type: 'select', required: true, defaultValue: 'active', index: true, options: [
      { label: 'Active (funds reserved)', value: 'active' }, { label: 'Captured (posted)', value: 'captured' },
      { label: 'Released', value: 'released' }, { label: 'Expired', value: 'expired' },
    ] },
    { name: 'expiresAt', type: 'date', required: true, index: true, admin: { description: 'After this the funds are no longer reserved and the hold cannot be captured.' } },
    { name: 'closedAt', type: 'date' },
  ],
}
