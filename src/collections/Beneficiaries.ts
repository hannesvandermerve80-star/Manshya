import type { CollectionConfig } from 'payload'
import { noField, ownerOrStaff } from './banking-access'

/** Saved payees. Created and edited only through the verified server route. */
export const Beneficiaries: CollectionConfig = {
  slug: 'beneficiaries',
  admin: { group: 'Customer support', useAsTitle: 'name', defaultColumns: ['name', 'kind', 'owner'] },
  access: { create: () => false, read: ownerOrStaff, update: () => false, delete: () => false },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'name', type: 'text', required: true, maxLength: 80 },
    { name: 'kind', type: 'select', required: true, options: ['manshya', 'bank-account', 'mobile-money'] },
    { name: 'accountNumber', type: 'text', maxLength: 12, admin: { description: 'Manshya account number, for Manshya beneficiaries.' } },
    { name: 'holderName', type: 'text', maxLength: 80, admin: { description: 'Masked account holder name confirmed when the beneficiary was added.' } },
    { name: 'details', type: 'text', maxLength: 200, admin: { description: 'Bank name and account number, or mobile money number, for external beneficiaries.' } },
    { name: 'removedAt', type: 'date' },
  ],
}
