import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'

/**
 * Quotes for cash at an ATM: what the customer was shown before approving (banknote currency and amount, the notes,
 * the rate, fees and total debit). A quote is valid for ATM_QUOTE_SECONDS (default 60) and can be used once: the
 * withdrawal marks it used in the same database transaction as the debit, so it can never be paid twice. Written only by
 * the server.
 */
export const AtmQuotes: CollectionConfig = {
  slug: 'atm-quotes',
  labels: { singular: 'ATM cash quote', plural: 'ATM cash quotes' },
  admin: { group: 'ATM network', useAsTitle: 'reference', defaultColumns: ['reference', 'terminal', 'cashCurrency', 'cashAmount', 'debitAmount', 'accountCurrency', 'status', 'createdAt'], description: 'Written automatically. Read only.' },
  access: { read: hasRole('operations', 'compliance', 'treasury', 'finance', 'audit'), create: () => false, update: () => false, delete: () => false },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true },
    { name: 'terminal', type: 'relationship', relationTo: 'atms', required: true, index: true },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true },
    { name: 'country', type: 'text', required: true },
    { name: 'cashCurrency', type: 'text', required: true },
    { name: 'accountCurrency', type: 'text', required: true },
    { name: 'cashAmount', type: 'number', required: true, admin: { description: 'Minor units of the cash currency.' } },
    { name: 'notes', type: 'json', required: true, admin: { description: 'Banknotes to pay out, by denomination.' } },
    { name: 'rate', type: 'text', admin: { description: '1 unit of the account currency = this many units of the cash currency.' } },
    { name: 'inverseRate', type: 'text' },
    { name: 'cost', type: 'number', required: true, admin: { description: 'Cost of the notes in the account currency (minor units).' } },
    { name: 'fxFee', type: 'number', required: true, defaultValue: 0 },
    { name: 'atmFee', type: 'number', required: true, defaultValue: 0 },
    { name: 'debitAmount', type: 'number', required: true, admin: { description: 'Total taken from the account (minor units).' } },
    { name: 'converted', type: 'checkbox', defaultValue: false },
    { name: 'rateReference', type: 'text' },
    { name: 'feeReference', type: 'text' },
    { name: 'expiresAt', type: 'date', required: true, index: true },
    { name: 'status', type: 'select', required: true, defaultValue: 'open', index: true, options: ['open', 'used'] },
    { name: 'transaction', type: 'text', index: true, admin: { description: 'The ATM transaction that used this quote.' } },
  ],
}
