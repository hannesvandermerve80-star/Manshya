import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/** Journal of everything an ATM did. The money itself lives in the ledger (transactions); this records the machine side. */
export const ATMTransactions: CollectionConfig = {
  slug: 'atm-transactions',
  admin: { group: 'ATM network', useAsTitle: 'reference', defaultColumns: ['reference', 'terminal', 'type', 'status', 'amountKwacha', 'createdAt'] },
  access: { create: () => false, read: hasRole('operations', 'teller', 'compliance', 'support'), update: () => false, delete: () => false },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true },
    { name: 'terminal', type: 'relationship', relationTo: 'atms', required: true, index: true },
    { name: 'type', type: 'select', required: true, index: true, options: ['withdrawal', 'cash-code', 'deposit', 'transfer'] },
    { name: 'status', type: 'select', required: true, index: true, options: [
      { label: 'Authorised, waiting for the machine', value: 'authorized' }, { label: 'Cash paid out', value: 'completed' }, { label: 'Declined', value: 'declined' },
      { label: 'Machine did not confirm. Check and reverse if cash was not paid', value: 'unconfirmed' }, { label: 'Reversed to the customer', value: 'reversed' },
    ] },
    { name: 'account', type: 'relationship', relationTo: 'accounts', index: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', index: true },
    { name: 'amount', type: 'number', min: 0, admin: { description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'notes', type: 'json', admin: { description: 'Notes paid out or accepted, by denomination.' } },
    { name: 'ledgerReference', type: 'text', index: true },
    { name: 'note', type: 'text' },
  ],
}
