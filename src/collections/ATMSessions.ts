import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/** A customer's short session on one ATM. Started by the terminal, approved by the customer in the Manshya app. */
export const ATMSessions: CollectionConfig = {
  slug: 'atm-sessions',
  labels: { singular: 'ATM session', plural: 'ATM sessions' },
  admin: { group: 'ATM network', defaultColumns: ['terminal', 'status', 'owner', 'expiresAt'] },
  access: { create: () => false, read: hasRole('operations', 'compliance', 'system-operator', 'audit'), update: () => false, delete: () => false },
  fields: [
    { name: 'codeHash', type: 'text', required: true, unique: true, index: true },
    { name: 'tokenHash', type: 'text', index: true },
    { name: 'terminal', type: 'relationship', relationTo: 'atms', required: true, index: true },
    { name: 'status', type: 'select', required: true, defaultValue: 'pending', index: true, options: ['pending', 'approved', 'active', 'ended', 'expired'] },
    { name: 'owner', type: 'relationship', relationTo: 'users', index: true },
    { name: 'account', type: 'relationship', relationTo: 'accounts' },
    { name: 'expiresAt', type: 'date', required: true, index: true },
    { name: 'approvedAt', type: 'date' },
  ],
}
