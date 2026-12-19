import type { Access, CollectionConfig, Where } from 'payload'
import { branchOf, noField, roleOf } from './banking-access'

/** Tellers read their own movements; a branch admin those on drawers at their branch; operations, compliance and super-admins read all. */
const readOwn: Access = ({ req }) => {
  const role = roleOf(req)
  if (role === 'super-admin' || role === 'operations' || role === 'compliance') return true
  if (role === 'branch-admin') { const branch = branchOf(req.user); return branch ? ({ 'drawer.branch': { equals: branch } } as Where) : false }
  return role === 'teller' ? { teller: { equals: req.user!.id } } : false
}

/**
 * Cash moved through a teller drawer: floats from and to the vault (always approved by a second person), and counter
 * deposits and withdrawals for customers (approved by a second person at or above TELLER_APPROVAL_ZMW). Posted under
 * the ledger lock with the drawer's cash in the same transaction. Written only by src/lib/teller.ts.
 */
export const TellerTransactions: CollectionConfig = {
  slug: 'teller-transactions',
  admin: { group: 'Branch and teller', useAsTitle: 'reference', defaultColumns: ['reference', 'kind', 'amount', 'status', 'teller', 'createdAt'], description: 'Counter cash and vault floats. Read only.' },
  access: { create: () => false, read: readOwn, update: () => false, delete: () => false },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true, access: { create: noField, update: noField } },
    { name: 'drawer', type: 'relationship', relationTo: 'teller-drawers', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'teller', type: 'relationship', relationTo: 'admins', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'kind', type: 'select', required: true, access: { create: noField, update: noField }, options: [
      { label: 'Float from the vault', value: 'float-in' }, { label: 'Cash back to the vault', value: 'float-out' },
      { label: 'Cash deposit (customer)', value: 'cash-deposit' }, { label: 'Cash withdrawal (customer)', value: 'cash-withdrawal' },
    ] },
    { name: 'amount', type: 'number', required: true, min: 1, access: { create: noField, update: noField }, admin: { description: 'In ngwee.' } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', index: true, access: { create: noField, update: noField } },
    { name: 'identityChecked', type: 'select', access: { create: noField, update: noField }, options: [{ label: 'NRC', value: 'nrc' }, { label: 'Passport', value: 'passport' }, { label: 'Driving licence', value: 'driving-licence' }], admin: { description: 'Which document the teller checked for a withdrawal. The number is not stored.' } },
    { name: 'status', type: 'select', required: true, index: true, access: { create: noField, update: noField }, options: [
      { label: 'Waiting for approval', value: 'pending-approval' }, { label: 'Posted', value: 'posted' }, { label: 'Rejected', value: 'rejected' },
    ] },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField } },
    { name: 'ledgerReference', type: 'text', access: { create: noField, update: noField } },
    { name: 'note', type: 'text', maxLength: 300, access: { create: noField, update: noField } },
  ],
}
