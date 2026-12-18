import type { CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'

/** Immutable record of compliance events: KYC level changes, screening matches and their decisions, list changes. */
export const ComplianceLog: CollectionConfig = {
  slug: 'compliance-log',
  admin: { group: 'Compliance', useAsTitle: 'kind', defaultColumns: ['kind', 'user', 'staff', 'detail', 'createdAt'], description: 'Written automatically. Read only.' },
  access: { create: () => false, read: hasRole('compliance', 'audit'), update: () => false, delete: () => false },
  fields: [
    { name: 'kind', type: 'select', required: true, index: true, access: { create: noField, update: noField }, options: [
      { label: 'KYC level changed', value: 'kyc-level' }, { label: 'Screening match opened', value: 'screening-hit' },
      { label: 'Match decided', value: 'hit-decision' }, { label: 'Sanctions list changed', value: 'list-change' },
    ] },
    { name: 'user', type: 'relationship', relationTo: 'users', index: true, access: { create: noField, update: noField } },
    { name: 'staff', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField } },
    { name: 'detail', type: 'text', required: true, maxLength: 500, access: { create: noField, update: noField } },
  ],
}
