import { APIError, type CollectionConfig, type Field } from 'payload'
import { hasRole } from './banking-access'
import { makerChecker, makerCheckerFields } from './maker-checker'
import { JURISDICTION_INFO, isJurisdiction, isLedgerCurrency, ledgerCurrencies } from '../lib/currency'

/**
 * Which banknote currencies ATMs in each country may pay out. A country's own currency is always allowed. Any other
 * currency (US dollars, euros, rand in Zambia …) needs exchange-control approval: compliance records the approval's
 * reference and switches it on; a second compliance officer (or super admin) approves. The newest approved decision for
 * a country and currency is the one in force. Off until then.
 */
export const CashCurrencyPermissions: CollectionConfig = {
  slug: 'cash-currency-permissions',
  labels: { singular: 'Cash currency permission', plural: 'Cash currency permissions' },
  admin: { group: 'ATM network', useAsTitle: 'reference', defaultColumns: ['reference', 'country', 'currency', 'action', 'status', 'decidedAt'], description: 'Foreign banknotes at ATMs, per country. Switch a currency on only with the exchange-control approval in hand; a second person approves.' },
  access: { read: hasRole('compliance', 'operations', 'treasury', 'audit', 'bank-admin', 'risk'), create: hasRole('compliance'), update: hasRole('compliance'), delete: () => false },
  hooks: {
    beforeChange: [makerChecker({ roles: ['compliance'], prefix: 'CCP', what: 'cash currency permissions', validate: data => {
      const country = data.country, currency = data.currency, action = data.action
      if (!isJurisdiction(country)) throw new APIError('Choose the country.', 400)
      if (!isLedgerCurrency(currency)) throw new APIError('Choose the currency.', 400)
      if (currency === JURISDICTION_INFO[country].homeCurrency) throw new APIError(`${currency} is ${JURISDICTION_INFO[country].country}'s own currency and is always allowed.`, 400)
      if (action !== 'enable' && action !== 'disable') throw new APIError('Switch it on or off.', 400)
      const authorisation = String(data.authorisationReference ?? '').trim()
      if (action === 'enable' && (authorisation.length < 5 || authorisation.length > 120)) throw new APIError('Record the exchange-control approval (for example the regulator\'s letter reference and date).', 400)
      const note = String(data.note ?? '').trim().slice(0, 300)
      return { country, currency, action, authorisationReference: authorisation || undefined, note: note || undefined }
    } })],
  },
  fields: [
    { name: 'country', type: 'select', required: true, index: true, options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }] },
    { name: 'currency', type: 'select', required: true, index: true, options: [...ledgerCurrencies] },
    { name: 'action', type: 'select', required: true, options: [{ label: 'Switch on', value: 'enable' }, { label: 'Switch off', value: 'disable' }] },
    { name: 'authorisationReference', type: 'text', maxLength: 120, admin: { description: 'Required to switch on: the exchange-control approval (authorised dealer licence or letter reference and date).' } },
    { name: 'note', type: 'textarea', maxLength: 300 },
    ...(makerCheckerFields as unknown as Field[]),
  ],
}
