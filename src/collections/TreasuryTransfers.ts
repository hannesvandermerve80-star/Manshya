import { APIError, type CollectionConfig } from 'payload'
import { randomBytes } from 'node:crypto'
import { hasRole, isStaff, noField, roleOf } from './banking-access'
import { decideTreasuryTransfer } from '../lib/ledger'
import { CODES_BY_CURRENCY } from '../lib/gl'
import { isLedgerCurrency, LEDGER_CURRENCY_INFO, ledgerCurrencies } from '../lib/currency'
import { parseKwacha } from '../lib/money'
import { dealRate, FX_DEAL_ACCOUNTS, TREASURY_KINDS, type TreasuryKind } from '../lib/treasury'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
const MAX_MINOR = 100_000_000_000 // 1 000 000 000.00 per transfer

/** An amount entered in major units (e.g. "25000.50") as minor units, or an error. */
function amountOf(v: unknown, currency: string, what: string): number {
  // Every ledger currency has two decimals; the kwacha parser reads any of them.
  const n = parseKwacha(v)
  if (n === null || !Number.isSafeInteger(n) || n <= 0) throw new APIError(`Enter the ${what} in ${currency}.`, 400)
  if (n > MAX_MINOR) throw new APIError(`The ${what} is larger than one treasury transfer allows.`, 400)
  return n
}

/**
 * Treasury transfers (Phase 9, part 2): moves between the bank's own accounts and foreign exchange deals. A treasury
 * officer records one; a different treasury or finance officer approves it, which posts the journals in the same
 * transaction (decideTreasuryTransfer), or rejects it. Decided transfers never change. Corrections are new transfers.
 */
export const TreasuryTransfers: CollectionConfig = {
  slug: 'treasury-transfers',
  labels: { singular: 'Treasury transfer', plural: 'Treasury transfers' },
  admin: { group: 'Treasury', useAsTitle: 'reference', defaultColumns: ['reference', 'kind', 'summary', 'status', 'requestedBy', 'createdAt'], description: 'Moves between the bank’s own accounts and foreign exchange deals. Recorded by treasury, approved by a second person.' },
  access: { read: hasRole('treasury', 'finance', 'audit', 'compliance', 'bank-admin', 'risk'), create: hasRole('treasury'), update: hasRole('treasury', 'finance'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, req, context }) => {
      if (context?.treasuryDecision === true) return data
      if (!isStaff(req)) throw new APIError('Not allowed.', 403)
      if (operation === 'create') {
        if (!['treasury', 'super-admin'].includes(roleOf(req) ?? '')) throw new APIError('Only treasury records treasury transfers.', 403)
        const kind = data.kind as TreasuryKind
        if (!(kind in TREASURY_KINDS)) throw new APIError('Choose the kind of transfer.', 400)
        const reason = String(data.reason ?? '').trim()
        if (reason.length < 5) throw new APIError('Give the reason (at least 5 characters).', 400)
        const externalReference = String(data.externalReference ?? '').trim().slice(0, 80) || undefined
        const base = { kind, reason: reason.slice(0, 300), externalReference, counterparty: String(data.counterparty ?? '').trim().slice(0, 120) || undefined, reference: `TRY-${randomBytes(5).toString('hex').toUpperCase()}`, status: 'pending', requestedBy: req.user!.id }
        if (kind === 'fx-deal') {
          const sellCurrency = String(data.sellCurrency ?? ''), buyCurrency = String(data.buyCurrency ?? '')
          if (!isLedgerCurrency(sellCurrency) || !isLedgerCurrency(buyCurrency)) throw new APIError('Choose the currencies sold and bought.', 400)
          if (sellCurrency === buyCurrency) throw new APIError('An exchange deal sells one currency and buys another.', 400)
          const sellAccount = String(data.sellAccount ?? '1030'), buyAccount = String(data.buyAccount ?? '1030')
          for (const [acc, cur, side] of [[sellAccount, sellCurrency, 'sold from'], [buyAccount, buyCurrency, 'bought into']] as const) {
            if (!(FX_DEAL_ACCOUNTS as readonly string[]).includes(acc)) throw new APIError(`Currency can be ${side} the settlement bank (1030) or the vault (1010) only.`, 400)
            if (!CODES_BY_CURRENCY[cur].has(acc as never)) throw new APIError(`${LEDGER_CURRENCY_INFO[cur].name} cannot be ${side} account ${acc}.`, 400)
          }
          const sellAmount = amountOf(data.sellAmountMajor, sellCurrency, 'amount sold'), buyAmount = amountOf(data.buyAmountMajor, buyCurrency, 'amount bought')
          return { ...base, sellCurrency, sellAccount, sellAmount, buyCurrency, buyAccount, buyAmount, rate: dealRate(sellAmount, buyAmount), currency: null, amount: null,
            summary: `Sell ${LEDGER_CURRENCY_INFO[sellCurrency].symbol}${(sellAmount / 100).toFixed(2)} buy ${LEDGER_CURRENCY_INFO[buyCurrency].symbol}${(buyAmount / 100).toFixed(2)}` }
        }
        const currency = String(data.currency ?? '')
        if (!isLedgerCurrency(currency)) throw new APIError('Choose the currency.', 400)
        const k = TREASURY_KINDS[kind]
        for (const acc of [k.debit, k.credit]) if (!CODES_BY_CURRENCY[currency].has(acc)) throw new APIError(`This kind of transfer is not available in ${LEDGER_CURRENCY_INFO[currency].name} (no account ${acc}).`, 400)
        const amount = amountOf(data.amountMajor, currency, 'amount')
        return { ...base, currency, amount, summary: `${LEDGER_CURRENCY_INFO[currency].symbol}${(amount / 100).toFixed(2)} ${k.credit} → ${k.debit}` }
      }
      if (!originalDoc || originalDoc.status !== 'pending') throw new APIError('This treasury transfer has already been decided and cannot be changed.', 409)
      if (data.status !== 'approved' && data.status !== 'rejected') throw new APIError('Approve or reject this treasury transfer.', 400)
      if (!['treasury', 'finance', 'super-admin'].includes(roleOf(req) ?? '')) throw new APIError('Only treasury or finance decide treasury transfers.', 403)
      if (String(idOf(originalDoc.requestedBy)) === String(req.user!.id)) throw new APIError('A different staff member must approve this. You cannot approve your own treasury transfer.', 403)
      const note = String(data.decisionNote ?? '').trim()
      if (note.length > 200) throw new APIError('Keep the decision note to 200 characters.', 400)
      if (data.status === 'rejected' && note.length < 5) throw new APIError('Say why you are rejecting this treasury transfer.', 400)
      if (operation !== 'update') return data
      const done = await decideTreasuryTransfer(req.payload, req, { id: originalDoc.id, decision: data.status, decidedBy: req.user!.id, note })
      const keys = ['status', 'decidedBy', 'decidedAt', 'decisionNote', 'journalReference'] as const
      return Object.assign(data, Object.fromEntries(keys.map(k => [k, (done as unknown as Record<string, unknown>)[k] ?? null])))
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'kind', type: 'select', required: true, access: { update: noField }, options: Object.entries(TREASURY_KINDS).map(([value, k]) => ({ label: k.label, value })) },
    { name: 'summary', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { type: 'row', admin: { condition: d => d?.kind && d.kind !== 'fx-deal' }, fields: [
      { name: 'currency', type: 'select', access: { update: noField }, options: [...ledgerCurrencies] },
      { name: 'amountMajor', label: 'Amount', type: 'text', virtual: true, access: { update: noField }, admin: { description: 'For example 250000.00' } },
      { name: 'amount', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Minor units (cents or ngwee).' } },
    ] },
    { type: 'collapsible', label: 'Exchange deal', admin: { condition: d => d?.kind === 'fx-deal' }, fields: [
      { type: 'row', fields: [
        { name: 'sellCurrency', type: 'select', access: { update: noField }, options: [...ledgerCurrencies] },
        { name: 'sellAmountMajor', label: 'Amount sold', type: 'text', virtual: true, access: { update: noField } },
        { name: 'sellAccount', type: 'select', defaultValue: '1030', access: { update: noField }, options: [{ label: 'Settlement bank (1030)', value: '1030' }, { label: 'Vault, banknotes (1010)', value: '1010' }] },
      ] },
      { type: 'row', fields: [
        { name: 'buyCurrency', type: 'select', access: { update: noField }, options: [...ledgerCurrencies] },
        { name: 'buyAmountMajor', label: 'Amount bought', type: 'text', virtual: true, access: { update: noField } },
        { name: 'buyAccount', type: 'select', defaultValue: '1030', access: { update: noField }, options: [{ label: 'Settlement bank (1030)', value: '1030' }, { label: 'Vault, banknotes (1010)', value: '1010' }] },
      ] },
      { type: 'row', fields: [
        { name: 'sellAmount', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true } },
        { name: 'buyAmount', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true } },
        { name: 'rate', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true, description: '1 unit sold = this many units bought.' } },
      ] },
    ] },
    { name: 'counterparty', type: 'text', maxLength: 120, access: { update: noField }, admin: { description: 'Dealing bank, cash-in-transit company or scheme.' } },
    { name: 'externalReference', type: 'text', maxLength: 80, access: { update: noField }, admin: { description: 'Deal ticket, deposit slip or statement reference.' } },
    { name: 'reason', type: 'textarea', required: true, maxLength: 300, access: { update: noField } },
    { name: 'status', type: 'select', defaultValue: 'pending', index: true, options: [{ label: 'Waiting for approval', value: 'pending' }, { label: 'Approve and post', value: 'approved' }, { label: 'Posted', value: 'posted' }, { label: 'Rejected', value: 'rejected' }], admin: { position: 'sidebar' } },
    { name: 'decisionNote', type: 'text', maxLength: 200, admin: { position: 'sidebar' } },
    { name: 'requestedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'journalReference', type: 'text', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
  ],
}
