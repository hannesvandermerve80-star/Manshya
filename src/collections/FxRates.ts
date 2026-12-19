import { randomBytes } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, roleOf, isStaff } from './banking-access'
import { isCurrency, isLedgerCurrency, ledgerCurrencies } from '../lib/currency'
import { formatRate, fxTermsProblem, parseRate } from '../lib/fx-rates'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
const treasury = (req: Parameters<typeof roleOf>[0]) => ['super-admin', 'treasury'].includes(roleOf(req) ?? '')

/**
 * Customer exchange rates (maker-checker). A treasury officer proposes a rate for one direction with its fee; a
 * different treasury officer (or super admin) approves or rejects it. Only approved rates are used, the newest first,
 * and only for FX_RATE_MAX_AGE_HOURS after approval. Nothing is edited or deleted: a new rate replaces an old one, and
 * every rate stays as history. Indicative market rates (FX page) are guidance only and never used to convert money.
 */
export const FxRates: CollectionConfig = {
  slug: 'fx-rates',
  labels: { singular: 'Exchange rate', plural: 'Exchange rates' },
  admin: { group: 'Treasury', useAsTitle: 'reference', defaultColumns: ['reference', 'from', 'to', 'rate', 'feeBps', 'status', 'decidedAt'], description: 'Rates used to convert money between rand and kwacha accounts, and to sell foreign banknotes at ATMs. Include the margin in the rate or the fee. A second treasury officer must approve each rate.' },
  access: {
    create: ({ req }) => treasury(req),
    read: hasRole('treasury', 'operations', 'compliance', 'finance', 'audit', 'bank-admin', 'risk'),
    update: ({ req }) => treasury(req),
    delete: () => false,
  },
  hooks: {
    beforeChange: [({ data, operation, originalDoc, req }) => {
      if (!isStaff(req)) throw new APIError('Only treasury staff can manage exchange rates.', 403)
      if (operation === 'create') {
        const from = data.from, to = data.to
        // From an account currency to an account currency (transfers) or to banknotes of any ledger currency (ATM cash).
        if (!isCurrency(from) || !isLedgerCurrency(to)) throw new APIError('Choose two different currencies: from rand or kwacha.', 400)
        const terms = { from, to, rate: String(data.rate ?? '').trim(), feeBps: Number(data.feeBps ?? 0), feeMinimum: Math.round(Number(data.feeMinimumMajor ?? 0) * 100) }
        const problem = fxTermsProblem(terms)
        if (problem) throw new APIError(problem, 400)
        const source = String(data.source ?? '').trim()
        if (source.length < 3 || source.length > 120) throw new APIError('Say where this rate comes from (for example the dealing bank and time).', 400)
        return { from, to, rate: formatRate(parseRate(terms.rate)!), feeBps: terms.feeBps, feeMinimum: terms.feeMinimum, feeMinimumMajor: terms.feeMinimum / 100, source, reference: `FXR-${randomBytes(5).toString('hex').toUpperCase()}`, status: 'proposed', proposedBy: req.user.id }
      }
      // Decide once, by someone other than the proposer. Nothing else can change.
      if (!originalDoc || originalDoc.status !== 'proposed') throw new APIError('This rate has already been decided and cannot be changed.', 409)
      if (data.status !== 'approved' && data.status !== 'rejected') throw new APIError('Approve or reject this rate.', 400)
      if (String(idOf(originalDoc.proposedBy)) === String(req.user.id)) throw new APIError('A different treasury officer must approve this. You cannot approve your own rate.', 403)
      const note = String(data.decisionNote ?? '').trim()
      if (data.status === 'rejected' && note.length < 5) throw new APIError('Say why you are rejecting this rate.', 400)
      if (note.length > 200) throw new APIError('Keep the decision note to 200 characters.', 400)
      const kept = Object.fromEntries(['reference', 'from', 'to', 'rate', 'feeBps', 'feeMinimum', 'feeMinimumMajor', 'source', 'proposedBy'].map(k => [k, originalDoc[k]]))
      return { ...kept, status: data.status, decisionNote: note || undefined, decidedBy: req.user.id, decidedAt: new Date().toISOString() }
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'from', type: 'select', required: true, index: true, options: ['ZAR', 'ZMW'], admin: { description: 'Customers send this currency.' } },
    { name: 'to', type: 'select', required: true, index: true, options: [...ledgerCurrencies], admin: { description: 'Recipients get this currency (for US dollars, euros, pounds or francs: banknotes at ATMs).' } },
    { name: 'rate', type: 'text', required: true, maxLength: 20, admin: { description: '1 unit of "from" = this many units of "to". Up to 8 decimals.' } },
    { name: 'feeBps', label: 'Fee (basis points)', type: 'number', required: true, defaultValue: 0, min: 0, max: 1000, admin: { description: '100 basis points = 1% of the amount sent, charged in the sending currency on top.' } },
    { name: 'feeMinimumMajor', label: 'Minimum fee', type: 'number', defaultValue: 0, min: 0, admin: { description: 'In the sending currency (for example 10.00).' } },
    { name: 'feeMinimum', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Minimum fee in minor units (cents or ngwee).' } },
    { name: 'source', type: 'text', required: true, maxLength: 120, admin: { description: 'Where the rate comes from, for example the dealing bank and the time quoted.' } },
    { name: 'status', type: 'select', defaultValue: 'proposed', index: true, options: ['proposed', 'approved', 'rejected'] },
    { name: 'decisionNote', type: 'text', maxLength: 200 },
    { name: 'proposedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
