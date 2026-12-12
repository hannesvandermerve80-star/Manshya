import type { CollectionConfig } from 'payload'
import { hasRole } from './banking-access'
import { logCompliance, screenAllAgainst } from '../lib/compliance'
import { inLedgerTransaction } from '../lib/ledger'

/**
 * The sanctions and watch list customers are screened against, maintained by compliance (from the published UN,
 * Zambian FIC and other lists the bank subscribes to). Adding or changing an active entry screens every customer
 * against it; an entry is deactivated rather than deleted, so past screening decisions keep their reference.
 */
export const SanctionsEntries: CollectionConfig = {
  slug: 'sanctions-entries',
  admin: { group: 'Compliance', useAsTitle: 'name', defaultColumns: ['name', 'listSource', 'active', 'updatedAt'], description: 'Names customers are screened against. Changes screen every customer again.' },
  access: { create: hasRole('compliance'), read: hasRole('compliance'), update: hasRole('compliance'), delete: () => false },
  hooks: {
    afterChange: [async ({ doc, previousDoc, operation, req }) => {
      const screeningChanged = operation === 'create' || doc.name !== previousDoc?.name || doc.aliases !== previousDoc?.aliases || doc.active !== previousDoc?.active
      if (!screeningChanged && doc.listSource === previousDoc?.listSource) return
      // The audit event and the screening of every customer commit together. If screening fails part-way, nobody
      // slips through: the outflow check screens each customer live against every active entry.
      await inLedgerTransaction(req.payload, undefined, async tx => {
        await logCompliance(req.payload, tx, { kind: 'list-change', staff: req.user?.collection === 'admins' ? req.user.id : null, detail: `${operation === 'create' ? 'Added' : 'Changed'} list entry "${doc.name}" (${doc.listSource}${doc.active ? '' : ', inactive'})${!screeningChanged ? ': source reference only' : ''}` })
        if (screeningChanged && doc.active) await screenAllAgainst(req.payload, tx, doc.id)
      })
    }],
  },
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 200 },
    { name: 'aliases', type: 'textarea', maxLength: 2000, admin: { description: 'Other spellings or names, one per line.' } },
    { name: 'listSource', type: 'text', required: true, maxLength: 100, admin: { description: 'Which published list, and its reference for this entry.' } },
    { name: 'active', type: 'checkbox', defaultValue: true, admin: { position: 'sidebar', description: 'Inactive entries are not screened against.' } },
  ],
}
