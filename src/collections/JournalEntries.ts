import { APIError, type CollectionConfig } from 'payload'
import { hasRole } from './banking-access'
import { assertBalanced, CHART, type GlCode } from '../lib/gl'

/**
 * General ledger journals. Written only by the ledger, inside the same database transaction as the posting.
 * Immutable: corrections are new journals, never edits.
 */
export const JournalEntries: CollectionConfig = {
  slug: 'journal-entries',
  labels: { singular: 'Journal entry', plural: 'Journal entries' },
  admin: { group: 'Finance', useAsTitle: 'reference', defaultColumns: ['reference', 'source', 'narrative', 'createdAt'] },
  access: {
    read: hasRole('operations', 'compliance'),
    create: ({ req }) => req.context?.ledger === true,
    update: () => false,
    delete: () => false,
  },
  hooks: {
    beforeChange: [({ data, operation }) => {
      if (operation !== 'create') throw new APIError('Journal entries cannot be changed.', 403)
      const lines = (data.lines ?? []) as { code: string; debit?: number; credit?: number }[]
      assertBalanced(lines.map(l => {
        const debit = Number(l.debit ?? 0), credit = Number(l.credit ?? 0)
        if ((debit > 0) === (credit > 0)) throw new APIError('Each journal line must be either a debit or a credit.', 500)
        if (!(l.code in CHART)) throw new APIError(`Unknown general ledger account ${l.code}.`, 500)
        return { code: l.code as GlCode, side: debit > 0 ? 'debit' as const : 'credit' as const, amount: debit > 0 ? debit : credit }
      }))
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', required: true, unique: true, index: true, maxLength: 120 },
    { name: 'groupId', type: 'text', index: true, maxLength: 64 },
    { name: 'source', type: 'text', required: true, index: true, maxLength: 40, admin: { description: 'The posting type that created this journal.' } },
    { name: 'narrative', type: 'text', maxLength: 200 },
    { name: 'transaction', type: 'relationship', relationTo: 'transactions', index: true },
    {
      name: 'lines', type: 'array', required: true, minRows: 2,
      fields: [
        { name: 'account', type: 'relationship', relationTo: 'gl-accounts', required: true },
        { name: 'code', type: 'text', required: true, index: true, maxLength: 8 },
        { name: 'debit', type: 'number', min: 0, defaultValue: 0, admin: { description: 'Ngwee' } },
        { name: 'credit', type: 'number', min: 0, defaultValue: 0, admin: { description: 'Ngwee' } },
        { name: 'customerAccount', type: 'relationship', relationTo: 'accounts' },
      ],
    },
  ],
  timestamps: true,
}
