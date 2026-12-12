import type { CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'

/** Automatic monitoring raises a flag for staff to investigate. Flags never block the customer by themselves. */
export const RiskFlags: CollectionConfig = {
  slug: 'risk-flags',
  admin: { group: 'Banking operations', useAsTitle: 'rule', defaultColumns: ['rule', 'account', 'status', 'createdAt'] },
  access: { create: () => false, read: hasRole('compliance', 'operations'), update: hasRole('compliance'), delete: () => false },
  fields: [
    { name: 'rule', type: 'select', required: true, access: { update: noField }, options: ['large-transfer', 'rapid-transfers', 'large-withdrawal', 'new-beneficiary-large-payment', 'structuring'] },
    { name: 'account', type: 'relationship', relationTo: 'accounts', required: true, index: true, access: { update: noField } },
    { name: 'detail', type: 'text', access: { update: noField } },
    { name: 'transactionReference', type: 'text', access: { update: noField } },
    { name: 'status', type: 'select', defaultValue: 'open', options: ['open', 'cleared', 'escalated'], admin: { position: 'sidebar' } },
    { name: 'note', type: 'textarea', maxLength: 1000, admin: { description: 'Internal. Record what you checked and why you cleared or escalated it.' } },
  ],
}
