import { APIError, type CollectionConfig } from 'payload'
import { hasRole, hasRoleField, noField } from './banking-access'
import { logCompliance } from '../lib/compliance'
import { claimStatus } from '../lib/gl'
import { inLedgerTransaction } from '../lib/ledger'

/**
 * A possible sanctions match on a customer, opened by screening. While a hit is open the customer cannot move money
 * out (money in is never refused). Compliance decides it once, with a note: "cleared" (a different person) lifts the
 * block; "confirmed" keeps it, and compliance then freezes the accounts and reports as the law requires.
 */
export const ScreeningHits: CollectionConfig = {
  slug: 'screening-hits',
  admin: { group: 'Compliance', useAsTitle: 'screenedName', defaultColumns: ['screenedName', 'listedName', 'status', 'createdAt'], description: 'Possible sanctions matches. Outflows are blocked while a hit is open.' },
  access: { create: () => false, read: hasRole('compliance', 'operations'), update: hasRole('compliance'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, originalDoc, operation, req }) => {
      // Payload passes originalDoc on create too: only an update can decide a match.
      if (operation !== 'update' || !originalDoc) return data
      // A decided match keeps the evidence its decider recorded: its note can no longer change.
      if (originalDoc.status !== 'open' && data.decisionNote !== undefined && data.decisionNote !== originalDoc.decisionNote) throw new APIError('This match has been decided: its note can no longer change.', 409)
      if (data.status === undefined || data.status === originalDoc.status) return data
      if (originalDoc.status !== 'open') throw new APIError('This match has already been decided.', 409)
      if (!['cleared', 'confirmed'].includes(data.status)) throw new APIError('Clear or confirm the match.', 400)
      const note = String(data.decisionNote ?? originalDoc.decisionNote ?? '').trim()
      if (note.length < 10) throw new APIError('Record what you checked (at least 10 characters) before deciding.', 400)
      if (note.length > 1000) throw new APIError('Keep the note to 1,000 characters.', 400)
      data.decidedBy = req.user?.id
      data.decidedAt = new Date().toISOString()
      // The decision and its audit event commit together, claimed against the open status: two officers deciding at
      // once can never both win, and a decision is never saved without its log entry.
      const user = typeof originalDoc.user === 'object' ? originalDoc.user?.id : originalDoc.user
      await inLedgerTransaction(req.payload, undefined, async tx => {
        if (!(await claimStatus(req.payload, tx, 'screening_hits', originalDoc.id, 'open', data.status, { decision_note: note, decided_by_id: req.user?.id ?? null, decided_at: data.decidedAt }))) throw new APIError('Another officer decided this match meanwhile. Reload it.', 409)
        await logCompliance(req.payload, tx, { kind: 'hit-decision', user, staff: req.user?.collection === 'admins' ? req.user.id : null, detail: `Match "${originalDoc.screenedName}" / "${originalDoc.listedName}" ${data.status}: ${note}` })
      })
      return data
    }],
  },
  fields: [
    { name: 'user', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'entry', type: 'relationship', relationTo: 'sanctions-entries', required: true, index: true, access: { create: noField, update: noField } },
    { name: 'screenedName', type: 'text', required: true, access: { create: noField, update: noField } },
    { name: 'listedName', type: 'text', required: true, access: { create: noField, update: noField } },
    { name: 'status', type: 'select', required: true, defaultValue: 'open', index: true, access: { create: noField, update: hasRoleField('compliance') }, admin: { position: 'sidebar' }, options: [
      { label: 'Open (outflows blocked)', value: 'open' }, { label: 'Cleared (not the listed person)', value: 'cleared' }, { label: 'Confirmed match', value: 'confirmed' },
    ] },
    { name: 'decisionNote', type: 'textarea', maxLength: 1000, access: { create: noField, update: hasRoleField('compliance') }, admin: { description: 'Required to decide: what you checked (date of birth, nationality, documents...).' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
