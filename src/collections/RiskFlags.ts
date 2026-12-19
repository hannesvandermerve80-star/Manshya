import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'

/**
 * Automatic monitoring raises a flag for staff to investigate. Monitoring flags never block the customer by themselves.
 * Fraud scoring (src/lib/fraud.ts) adds two rules: "fraud-review" (the payment went through, check it) and
 * "fraud-blocked" (the payment was stopped). Clearing a fraud-blocked flag needs a note and lets the same payment
 * through once within FRAUD_RELEASE_HOURS; who cleared it and when are recorded by the server. A decided flag is never
 * reopened.
 */
export const RiskFlags: CollectionConfig = {
  slug: 'risk-flags',
  admin: { group: 'Banking operations', useAsTitle: 'rule', defaultColumns: ['rule', 'account', 'score', 'status', 'createdAt'] },
  access: { create: () => false, read: hasRole('compliance', 'risk', 'operations', 'audit'), update: hasRole('compliance', 'risk'), delete: () => false },
  hooks: {
    beforeChange: [({ data, originalDoc, operation, req, context }) => {
      if (operation !== 'update' || context?.fraudRelease) return data
      const before = originalDoc?.status ?? 'open', after = data.status ?? before
      if (before === 'cleared' && after !== 'cleared') throw new APIError('A cleared flag cannot be reopened.', 400)
      if (before === after) return data
      const note = typeof data.note === 'string' ? data.note.trim() : ''
      if (originalDoc?.rule === 'fraud-blocked' && after === 'cleared' && note.length < 10) throw new APIError('Record what you checked (at least 10 characters) before releasing a stopped payment.', 400)
      if (after === 'cleared') return { ...data, clearedBy: req.user?.id ?? null, clearedAt: new Date().toISOString() }
      return data
    }],
  },
  fields: [
    { name: 'rule', type: 'select', required: true, access: { update: noField }, options: ['large-transfer', 'rapid-transfers', 'large-withdrawal', 'new-beneficiary-large-payment', 'structuring', 'fraud-review', 'fraud-blocked'] },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'detail', type: 'text', access: { update: noField } },
    { name: 'score', type: 'number', access: { update: noField }, admin: { readOnly: true, description: 'Fraud score at the time of the payment.' } },
    { name: 'reasons', type: 'textarea', access: { update: noField }, admin: { readOnly: true } },
    { name: 'fingerprint', type: 'text', index: true, access: { update: noField }, admin: { hidden: true } },
    { name: 'transactionReference', type: 'text', access: { update: noField } },
    { name: 'status', type: 'select', defaultValue: 'open', options: ['open', 'cleared', 'escalated'], admin: { position: 'sidebar' } },
    { name: 'note', type: 'textarea', maxLength: 1000, admin: { description: 'Internal. Record what you checked and why you cleared or escalated it. Clearing a stopped payment lets the customer send it once more.' } },
    { name: 'clearedBy', type: 'relationship', relationTo: 'admins', access: { update: noField }, admin: { position: 'sidebar', readOnly: true } },
    { name: 'clearedAt', type: 'date', access: { update: noField }, admin: { position: 'sidebar', readOnly: true } },
    { name: 'releaseUsedAt', type: 'date', access: { update: noField }, admin: { position: 'sidebar', readOnly: true, description: 'When the released payment was sent.' } },
  ],
}
