import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/** Chart of accounts for the general ledger. Created by the system at start-up; nobody can add, edit or delete entries. */
export const GlAccounts: CollectionConfig = {
  slug: 'gl-accounts',
  labels: { singular: 'GL account', plural: 'Chart of accounts' },
  admin: { group: 'Finance', useAsTitle: 'code', defaultColumns: ['code', 'name', 'type'], description: 'The bank\'s general ledger accounts. Balances are on Staff reports > General ledger.' },
  access: {
    read: hasRole('operations', 'compliance'),
    create: ({ req }) => req.context?.ledger === true,
    update: () => false,
    delete: () => false,
  },
  fields: [
    { name: 'code', type: 'text', required: true, unique: true, index: true, maxLength: 8 },
    { name: 'name', type: 'text', required: true, maxLength: 80 },
    { name: 'type', type: 'select', required: true, options: ['asset', 'liability', 'equity', 'income', 'expense'] },
    { name: 'description', type: 'textarea', maxLength: 300 },
  ],
}
