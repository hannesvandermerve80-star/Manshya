import type { Access, CollectionConfig, Where } from 'payload'
import { branchOf, noField, roleOf } from './banking-access'

/** Tellers read their own drawers; a branch admin those at their branch; operations, compliance and super-admins read all. */
const readDrawers: Access = ({ req }) => {
  const role = roleOf(req)
  if (role === 'super-admin' || role === 'operations' || role === 'compliance') return true
  if (role === 'branch-admin') { const branch = branchOf(req.user); return branch ? ({ branch: { equals: branch } } as Where) : false }
  return role === 'teller' ? { teller: { equals: req.user!.id } } : false
}

/**
 * A teller's cash drawer for one shift. Its expected cash changes only together with a ledger posting (cash in teller
 * drawers, 1011): floats from and to the vault, counter deposits and withdrawals. Closing it records the teller's count;
 * a second person approves it, the cash goes back to the vault and any difference to teller cash differences (1965).
 * Written only by the teller code (src/lib/teller.ts); nobody edits a drawer through the API or the admin panel.
 */
export const TellerDrawers: CollectionConfig = {
  slug: 'teller-drawers',
  admin: { group: 'Branch and teller', useAsTitle: 'reference', defaultColumns: ['reference', 'teller', 'branch', 'status', 'expectedCash', 'openedAt'], description: 'Teller cash drawers. Managed from the teller page (/staff/teller).' },
  access: { create: () => false, read: readDrawers, update: () => false, delete: () => false },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true, access: { create: noField, update: noField } },
    { name: 'teller', type: 'relationship', relationTo: 'admins', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'branch', type: 'text', required: true, maxLength: 80, access: { create: noField, update: noField } },
    { name: 'status', type: 'select', required: true, defaultValue: 'open', index: true, access: { create: noField, update: noField }, options: [
      { label: 'Open', value: 'open' }, { label: 'Closing (count waiting for approval)', value: 'closing' }, { label: 'Closed', value: 'closed' },
    ] },
    { name: 'expectedCash', type: 'number', required: true, defaultValue: 0, access: { create: noField, update: noField }, admin: { description: 'In ngwee. Changes only with a ledger posting.' } },
    { name: 'countedCash', type: 'number', access: { create: noField, update: noField }, admin: { description: 'The teller\'s count at close, in ngwee.' } },
    { name: 'difference', type: 'number', access: { create: noField, update: noField }, admin: { description: 'Counted minus expected, in ngwee: negative is a shortage.' } },
    { name: 'openedAt', type: 'date', access: { create: noField, update: noField } },
    { name: 'closeRequestedAt', type: 'date', access: { create: noField, update: noField } },
    { name: 'closedAt', type: 'date', access: { create: noField, update: noField } },
    { name: 'closedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { description: 'Who approved the closing count.' } },
    { name: 'note', type: 'text', maxLength: 300, access: { create: noField, update: noField } },
  ],
}
