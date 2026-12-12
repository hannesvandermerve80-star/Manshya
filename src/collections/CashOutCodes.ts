import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField, ownerOrStaff, staffField } from './banking-access'
import { cashCodeMatches } from '../lib/cash-code'
import { postWithdrawal, type CassetteChange } from '../lib/ledger'

/**
 * Cash-out code. The customer asks for cash and gets a one-time 8-digit code (shown once).
 * At the counter, staff or an agent enter the code the customer reads out and mark the request "collected";
 * only then is the debit posted (same rule as withdrawals). A wrong or expired code changes nothing.
 * The same code is what an ATM partner would accept later, once an ATM network is connected.
 */
export const CashOutCodes: CollectionConfig = {
  slug: 'cash-out-codes',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amount', 'status', 'expiresAt'] },
  access: { create: () => false, read: ownerOrStaff, update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, req }) => {
      if (operation !== 'update' || !originalDoc?.reference) return data
      const presented = typeof data.presentedCode === 'string' ? data.presentedCode : ''
      delete data.presentedCode
      if (data.status === 'collected' && originalDoc.status !== 'ready') throw new APIError('This cash code is already closed. It cannot be collected again.', 409)
      if (data.status === undefined || data.status === originalDoc.status) return data
      if (originalDoc.status !== 'ready') throw new APIError('This cash code is already closed.', 409)
      if (data.status === 'collected') {
        if (new Date(originalDoc.expiresAt).getTime() < Date.now()) throw new APIError('This cash code has expired. Cancel it and ask the customer for a new one.', 409)
        if (!/^\d{8}$/.test(presented.replace(/\s/g, '')) || !cashCodeMatches(req.payload, originalDoc.reference, presented, originalDoc.codeHash)) throw new APIError('Enter the 8-digit code the customer reads out. It does not match.', 400)
        const accountId = typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account
        // Paid at an ATM when the terminal redeems it (the ATM route passes its location); otherwise over the counter from the vault.
        const payoutLocation = typeof req.context?.payoutLocation === 'string' && req.context.payoutLocation.startsWith('ATM ') ? req.context.payoutLocation : 'cash code'
        // At an ATM the notes leave the cassette in the same transaction as the money leaves the account.
        const cassette = payoutLocation.startsWith('ATM ') ? (req.context?.cassette as CassetteChange | undefined) : undefined
        if (payoutLocation.startsWith('ATM ') && (!cassette || cassette.direction !== 'remove')) throw new APIError('The ATM did not say which notes it is paying out.', 500)
        // At an ATM, the machine's authorised record is written inside the same transaction as the debit.
        const atmRecord = cassette ? (req.context?.atmRecord as ((posted: { reference: string }, r: unknown) => Promise<unknown>) | undefined) : undefined
        if (cassette && !atmRecord) throw new APIError('The ATM did not provide its payout record.', 500)
        const entry = await postWithdrawal(req.payload, req, { accountId, amount: originalDoc.amount, reference: originalDoc.reference, payout: payoutLocation, cassette, then: atmRecord })
        data.transaction = entry.id
        data.collectedAt = new Date().toISOString()
      } else if (data.status !== 'cancelled') throw new APIError('Staff can mark a code collected or cancelled.', 400)
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { update: noField } },
    { name: 'amount', label: 'Amount', type: 'number', required: true, access: { update: noField }, admin: { components: { Cell: '/components/admin/KwachaCell#KwachaCell' }, description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'channel', type: 'select', defaultValue: 'counter', options: [{ label: 'Counter / agent', value: 'counter' }, { label: 'ATM (when an ATM partner is connected)', value: 'atm' }], access: { create: noField, update: noField } },
    { name: 'codeHash', type: 'text', required: true, access: { read: () => false, create: noField, update: noField }, admin: { hidden: true } },
    { name: 'expiresAt', type: 'date', required: true, access: { update: noField }, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'status', type: 'select', defaultValue: 'ready', options: ['ready', 'collected', 'cancelled'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'presentedCode', type: 'text', virtual: true, maxLength: 12, access: { read: () => false, create: noField, update: staffField }, admin: { description: 'Type the code the customer reads out, then set the status to collected. It is checked and never saved.' } },
    { name: 'collectedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
