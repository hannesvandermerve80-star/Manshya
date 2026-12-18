import type { CollectionConfig } from 'payload'
import { noField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'

/**
 * A transfer the customer has scheduled (once, weekly or monthly). Created and cancelled only by the signed-in
 * customer through the verified server route, after confirming their password. Staff can read, never create or edit.
 * Each run goes through the same ledger checks as a normal transfer.
 */
export const ScheduledTransfers: CollectionConfig = {
  slug: 'scheduled-transfers',
  admin: { group: 'Banking operations', useAsTitle: 'toAccountNumber', defaultColumns: ['owner', 'toAccountNumber', 'amount', 'frequency', 'nextRunAt', 'status'] },
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE), update: () => false, delete: () => false },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'toAccountNumber', type: 'text', required: true, maxLength: 12 },
    { name: 'amount', type: 'number', required: true, min: 100, admin: { description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'narrative', type: 'text', maxLength: 80 },
    { name: 'frequency', type: 'select', required: true, options: ['once', 'weekly', 'monthly'] },
    { name: 'nextRunAt', type: 'date', required: true, index: true },
    { name: 'endsAt', type: 'date' },
    { name: 'status', type: 'select', defaultValue: 'active', index: true, options: ['active', 'completed', 'cancelled', 'stopped'] },
    { name: 'lastRunAt', type: 'date' },
    { name: 'lastResult', type: 'text', maxLength: 300 },
    { name: 'failures', type: 'number', defaultValue: 0 },
  ],
}
