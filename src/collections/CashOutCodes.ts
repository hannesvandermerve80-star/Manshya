import { APIError, type CollectionConfig } from 'payload'
import { noField, staffField, ownerOrRoles } from './banking-access'

/**
 * Cash-out code. The customer asks for cash and gets a one-time 8-digit code (shown once).
 * At the counter, staff or an agent enter the code the customer reads out and mark the request "collected";
 * only then is the debit posted (same rule as withdrawals). A wrong or expired code changes nothing.
 * The same code is what an ATM partner would accept later, once an ATM network is connected.
 */
export const CashOutCodes: CollectionConfig = {
  slug: 'cash-out-codes',
  admin: { group: 'Banking operations', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'amount', 'status', 'expiresAt'] },
  // Codes are paid out at the counter or an ATM and cancelled through src/lib/staff-money.ts, where the debit, the notes
  // and the code's state commit in one ledger transaction. A new code always starts ready.
  access: { create: () => false, read: ownerOrRoles('operations', 'compliance', 'support', 'teller', 'branch-admin', 'audit'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, operation, originalDoc, req }) => {
      if (req.context?.staffDecision === true) return data
      // Payload passes the merged document on update, so compare with what is stored: only a real change to the payout
      // state (status, posting, collection time, reservation) is refused outside the workflow.
      const key = (v: unknown) => (v && typeof v === 'object' ? String((v as { id?: unknown }).id ?? '') : String(v ?? ''))
      const changed = (f: string) => data[f] !== undefined && key(data[f]) !== key(originalDoc?.[f])
      if (operation === 'create' ? (data.status ?? 'ready') !== 'ready' || data.transaction || data.collectedAt : ['status', 'transaction', 'collectedAt', 'hold'].some(changed))
        throw new APIError('Pay out or cancel cash codes on the teller desk or at an ATM.', 403)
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
    // Cash Send: the withdrawal PIN the sender chose, hashed with its own salt (scrypt); never stored or shown in plain text.
    { name: 'pinHash', type: 'text', access: { read: () => false, create: noField, update: noField }, admin: { hidden: true } },
    { name: 'pinFails', type: 'number', defaultValue: 0, access: { read: () => false, create: noField, update: noField }, admin: { hidden: true } },
    // The funds reserved for this code when it was created; redeeming spends it, cancelling, blocking or expiry releases it.
    { name: 'hold', type: 'relationship', relationTo: 'holds', access: { create: noField, update: noField }, admin: { readOnly: true } },
    // The sender's request id: a repeated request returns the same code instead of reserving the money twice.
    { name: 'requestKey', type: 'text', unique: true, index: true, access: { read: () => false, create: noField, update: noField }, admin: { hidden: true } },
    { name: 'expiresAt', type: 'date', required: true, access: { update: noField }, admin: { date: { pickerAppearance: 'dayAndTime' } } },
    { name: 'status', type: 'select', defaultValue: 'ready', options: ['ready', 'collected', 'cancelled', 'blocked'], access: { create: noField, update: staffField }, admin: { position: 'sidebar' } },
    { name: 'collectedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
