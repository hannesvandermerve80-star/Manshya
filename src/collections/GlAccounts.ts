import type { CollectionConfig } from 'payload'
import type { FieldAccess } from 'payload'
import { hasRole, noField, LEDGER_READERS } from './banking-access'

/** Only the system (the ledger seeding the chart) may set these fields; nobody may change them. */
const systemOnly = { create: (({ req }) => req.context?.ledger === true) as FieldAccess, update: noField }

/** Chart of accounts for the general ledger. Created by the system at start-up; nobody can add, edit or delete entries. */
export const GlAccounts: CollectionConfig = {
  slug: 'gl-accounts',
  labels: { singular: 'GL account', plural: 'Chart of accounts' },
  admin: { group: 'Finance', useAsTitle: 'code', defaultColumns: ['code', 'name', 'type'], description: 'The bank\'s general ledger accounts. Balances are on Staff reports > General ledger.' },
  access: {
    read: hasRole(...LEDGER_READERS),
    create: ({ req }) => req.context?.ledger === true,
    update: () => false,
    delete: () => false,
  },
  fields: [
    { name: 'code', type: 'text', required: true, unique: true, index: true, maxLength: 8, access: systemOnly },
    { name: 'name', type: 'text', required: true, maxLength: 80, access: systemOnly },
    { name: 'type', type: 'select', required: true, options: ['asset', 'liability', 'equity', 'income', 'expense'], access: systemOnly },
    { name: 'description', type: 'textarea', maxLength: 300, access: systemOnly },
  ],
}
