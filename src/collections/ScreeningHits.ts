import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'

/**
 * A possible sanctions match on a customer, opened by screening. While a hit is open the customer cannot move money
 * out (money in is never refused). Compliance decides it once, with a note: "cleared" (a different person) lifts the
 * block; "confirmed" keeps it, and compliance then freezes the accounts and reports as the law requires.
 */
export const ScreeningHits: CollectionConfig = {
  slug: 'screening-hits',
  admin: { group: 'Compliance', useAsTitle: 'screenedName', defaultColumns: ['screenedName', 'listedName', 'status', 'createdAt'], description: 'Possible sanctions matches. Outflows are blocked while a hit is open.' },
  // Decided on the staff queue only (src/lib/staff-decisions.ts), where the decision and its audit event commit together.
  access: { create: () => false, read: hasRole('compliance', 'risk', 'operations', 'audit'), update: () => false, delete: () => false },
  hooks: {
    beforeChange: [({ data, originalDoc, operation, req }) => {
      if (operation !== 'update' || !originalDoc || req.context?.staffDecision === true) return data
      const changes = (data.status !== undefined && data.status !== originalDoc.status) || (data.decisionNote !== undefined && data.decisionNote !== originalDoc.decisionNote)
      if (changes) throw new APIError('Decide this match on the staff queue (/staff/queue). A decided match cannot change.', 403)
      return data
    }],
  },
  fields: [
    { name: 'user', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'entry', type: 'relationship', relationTo: 'sanctions-entries', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'screenedName', type: 'text', required: true, access: { create: noField, update: noField } },
    { name: 'listedName', type: 'text', required: true, access: { create: noField, update: noField } },
    { name: 'status', type: 'select', required: true, defaultValue: 'open', index: true, access: { create: noField, update: noField }, admin: { position: 'sidebar' }, options: [
      { label: 'Open (outflows blocked)', value: 'open' }, { label: 'Cleared (not the listed person)', value: 'cleared' }, { label: 'Confirmed match', value: 'confirmed' },
    ] },
    { name: 'decisionNote', type: 'textarea', maxLength: 1000, access: { create: noField, update: noField }, admin: { description: 'Required to decide: what you checked (date of birth, nationality, documents...).' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
