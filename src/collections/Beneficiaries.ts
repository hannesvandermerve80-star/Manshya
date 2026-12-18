import type { CollectionConfig } from 'payload'
import { noField, ownerOrRoles, CUSTOMER_SERVICE } from './banking-access'

/** Saved payees. Created and edited only through the verified server route; bank details are derived on the server from src/lib/banks.ts. */
export const Beneficiaries: CollectionConfig = {
  slug: 'beneficiaries',
  admin: { group: 'Customer support', useAsTitle: 'name', defaultColumns: ['name', 'kind', 'bankName', 'owner'] },
  access: { create: () => false, read: ownerOrRoles(...CUSTOMER_SERVICE), update: () => false, delete: () => false },
  fields: [
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'name', type: 'text', required: true, maxLength: 80 },
    { name: 'kind', type: 'select', required: true, options: ['manshya', 'bank-account', 'mobile-money'] },
    { name: 'accountNumber', type: 'text', maxLength: 12, admin: { description: 'Manshya account number, for Manshya beneficiaries.' } },
    { name: 'holderName', type: 'text', maxLength: 80, admin: { description: 'Masked account holder name confirmed when the beneficiary was added.' } },
    { name: 'nickname', type: 'text', maxLength: 40, admin: { description: 'Optional short name the customer chose.' } },
    // Bank beneficiaries: structured details, checked against src/lib/banks.ts (a bank only in its own country).
    { access: { create: noField, update: noField }, name: 'country', type: 'select', options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }], admin: { description: 'Country of the beneficiary bank.' } },
    { access: { create: noField, update: noField }, name: 'bankCode', type: 'text', maxLength: 40, admin: { description: 'Bank code from the supported bank list.' } },
    { access: { create: noField, update: noField }, name: 'bankName', type: 'text', maxLength: 80 },
    { access: { create: noField, update: noField }, name: 'bankAccountNumber', type: 'text', maxLength: 20, admin: { description: 'Account number at the beneficiary bank (digits only).' } },
    { name: 'details', type: 'text', maxLength: 200, admin: { description: 'Mobile money number, or (for older bank beneficiaries) the details as typed.' } },
    { name: 'removedAt', type: 'date' },
  ],
}
