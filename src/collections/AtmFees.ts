import { APIError, type CollectionConfig, type Field } from 'payload'
import { hasRole, noField } from './banking-access'
import { makerChecker, makerCheckerFields } from './maker-checker'
import { currencies, isCurrency, isJurisdiction, isLedgerCurrency, ledgerCurrencies } from '../lib/currency'

/**
 * ATM cash withdrawal fees (maker-checker, treasury). One fee for each country, banknote currency and account currency:
 * a fixed amount plus a percentage of the amount taken from the account, both in the account's currency. The newest
 * approved fee is in force. No approved fee means no ATM fee. The foreign exchange margin is set on the exchange rate.
 */
export const AtmFees: CollectionConfig = {
  slug: 'atm-fees',
  labels: { singular: 'ATM fee', plural: 'ATM fees' },
  admin: { group: 'Treasury', useAsTitle: 'reference', defaultColumns: ['reference', 'country', 'cashCurrency', 'accountCurrency', 'fixedMajor', 'bps', 'status', 'decidedAt'], description: 'Fees for cash withdrawals at Manshya ATMs. Shown to the customer before they approve. A second person approves each fee.' },
  access: { read: hasRole('treasury', 'operations', 'compliance', 'finance', 'audit', 'bank-admin'), create: hasRole('treasury'), update: hasRole('treasury'), delete: () => false },
  hooks: {
    beforeChange: [makerChecker({ roles: ['treasury'], prefix: 'ATF', what: 'ATM fees', validate: data => {
      const { country, cashCurrency, accountCurrency } = data
      if (!isJurisdiction(country)) throw new APIError('Choose the country.', 400)
      if (!isLedgerCurrency(cashCurrency)) throw new APIError('Choose the banknote currency.', 400)
      if (!isCurrency(accountCurrency)) throw new APIError('Choose the account currency.', 400)
      const fixedMajor = Number(data.fixedMajor ?? 0), bps = Number(data.bps ?? 0)
      if (!Number.isFinite(fixedMajor) || fixedMajor < 0 || fixedMajor > 10_000 || Math.abs(fixedMajor * 100 - Math.round(fixedMajor * 100)) > 1e-6) throw new APIError('Enter the fixed fee as an amount from 0 to 10,000.00.', 400)
      if (!Number.isInteger(bps) || bps < 0 || bps > 1000) throw new APIError('The percentage is 0 to 1000 basis points (0% to 10%).', 400)
      const fixed = Math.round(fixedMajor * 100)
      return { country, cashCurrency, accountCurrency, fixedMajor: fixed / 100, fixed, bps }
    } })],
  },
  fields: [
    { name: 'country', type: 'select', required: true, index: true, options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }] },
    { name: 'cashCurrency', label: 'Banknote currency', type: 'select', required: true, index: true, options: [...ledgerCurrencies] },
    { name: 'accountCurrency', label: 'Account currency', type: 'select', required: true, index: true, options: [...currencies] },
    { name: 'fixedMajor', label: 'Fixed fee', type: 'number', required: true, defaultValue: 0, min: 0, admin: { description: 'In the account currency, for example 15.00.' } },
    { name: 'fixed', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Fixed fee in minor units.' } },
    { name: 'bps', label: 'Percentage (basis points)', type: 'number', required: true, defaultValue: 0, min: 0, max: 1000, admin: { description: '100 basis points = 1% of the amount taken from the account (before fees).' } },
    ...(makerCheckerFields as unknown as Field[]),
  ],
}
