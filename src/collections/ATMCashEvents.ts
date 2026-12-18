import { randomBytes } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'
import { decideAtmCashEvent } from '../lib/ledger'
import { cashFields, cassetteOf, NOTE_KEYS, notesValue, type NoteKey } from '../lib/atm'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
const count = (v: unknown) => {
  const n = Number(v ?? 0)
  if (!Number.isSafeInteger(n) || n < 0 || n > 100_000) throw new APIError('Each note count must be a whole number from 0 to 100,000.', 400)
  return n
}

/**
 * Cash loaded into, taken out of, or counted in an ATM. One staff member records the event; a different operations
 * staff member approves it, and only then do the cassettes and the general ledger change, together:
 * - load: vault (1010) to cash in ATMs (1020)
 * - unload: cash in ATMs to the vault
 * - count: the cassettes are set to the notes physically counted; a shortage or overage is booked to ATM cash
 *   differences (1960) for investigation.
 * Nothing is ever edited or deleted after a decision.
 */
export const ATMCashEvents: CollectionConfig = {
  slug: 'atm-cash-events',
  labels: { singular: 'ATM cash event', plural: 'ATM cash events' },
  admin: { group: 'ATM network', useAsTitle: 'reference', defaultColumns: ['reference', 'atm', 'kind', 'status', 'valueKwacha', 'differenceKwacha', 'createdAt'], description: 'Put the ATM in maintenance and settle its unconfirmed payouts first. A second operations staff member must approve before the cash is booked.' },
  access: { create: hasRole('operations'), read: hasRole('operations', 'compliance', 'teller', 'finance', 'audit'), update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ context, data, operation, originalDoc, req }) => {
      if (operation === 'create') {
        if (!req.user) throw new APIError('Only staff can record ATM cash.', 403)
        if (!['load', 'unload', 'count'].includes(String(data.kind))) throw new APIError('Choose load, unload or count.', 400)
        const notes = Object.fromEntries(NOTE_KEYS.map(k => [k, count(data.notes?.[k])])) as Record<NoteKey, number>
        if (data.kind !== 'count' && NOTE_KEYS.every(k => notes[k] === 0)) throw new APIError('Enter the notes moved.', 400)
        if (String(data.reason ?? '').trim().length < 5) throw new APIError('Say what this is for (for example the cash-in-transit slip number).', 400)
        const atm = await req.payload.findByID({ collection: 'atms', id: idOf(data.atm), req, depth: 0, overrideAccess: true }).catch(() => { throw new APIError('Choose the ATM.', 400) })
        // A count is bound to the cassettes as they stood when it was recorded: if any cash moves before approval, the
        // count is stale and must be redone, so a later load is never mistaken for a shortage.
        const counting = data.kind === 'count'
        const before = counting ? cashFields(cassetteOf(atm.cash)) : undefined
        return { atm: idOf(data.atm), kind: data.kind, notes, reason: String(data.reason).trim(), reference: `ACE-${randomBytes(6).toString('hex').toUpperCase()}`, status: 'pending', requestedBy: req.user.id, before, cashRevision: counting ? (atm.cashRevision ?? 0) : null }
      }
      // The decision itself is saved by decideAtmCashEvent inside the ledger transaction; let that save through.
      if (context?.atmCashDecision === true) return data
      // Update: a pending event can be approved or rejected once, by an operations staff member other than the one who recorded it.
      if (!originalDoc || originalDoc.status !== 'pending') throw new APIError('This cash event has already been decided and cannot be changed.', 409)
      if (data.status !== 'approved' && data.status !== 'rejected') throw new APIError('Approve or reject this cash event.', 400)
      if (!req.user || String(idOf(originalDoc.requestedBy)) === String(req.user.id)) throw new APIError('A different staff member must approve this. You cannot approve your own cash event.', 403)
      // Validate everything before any cash moves: collection hooks run before field validation.
      const note = String(data.decisionNote ?? '').trim()
      if (note.length > 200) throw new APIError('Keep the decision note to 200 characters.', 400)
      if (data.status === 'rejected' && note.length < 5) throw new APIError('Say why you are rejecting this cash event.', 400)
      // A validation-only run saves nothing, so it must not book anything either.
      if (operation !== 'update') return data
      const done = await decideAtmCashEvent(req.payload, req, { eventId: originalDoc.id, decision: data.status, decidedBy: req.user.id, note })
      const keys = ['status', 'decidedBy', 'decidedAt', 'decisionNote', 'before', 'after', 'differenceNgwee', 'journalReference'] as const
      return Object.assign(data, Object.fromEntries(keys.map(k => [k, (done as unknown as Record<string, unknown>)[k] ?? null])))
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'atm', type: 'relationship', relationTo: 'atms', required: true, index: true, access: { update: noField } },
    { name: 'kind', type: 'select', required: true, access: { update: noField }, options: [
      { label: 'Load cash from the vault', value: 'load' }, { label: 'Return cash to the vault', value: 'unload' }, { label: 'Count the cassettes', value: 'count' },
    ] },
    { name: 'notes', type: 'group', access: { update: noField }, admin: { description: 'For load and unload: the notes moved. For a count: every note found in the cassettes.' }, fields: [
      { name: 'notes10', type: 'number', defaultValue: 0, min: 0, label: 'K10 notes' },
      { name: 'notes20', type: 'number', defaultValue: 0, min: 0, label: 'K20 notes' },
      { name: 'notes50', type: 'number', defaultValue: 0, min: 0, label: 'K50 notes' },
      { name: 'notes100', type: 'number', defaultValue: 0, min: 0, label: 'K100 notes' },
      { name: 'notes200', type: 'number', defaultValue: 0, min: 0, label: 'K200 notes' },
    ] },
    { name: 'valueKwacha', type: 'text', virtual: true, access: { create: noField, update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => { return notesValue(cassetteOf(siblingData?.notes)).toFixed(2) }] } },
    { name: 'reason', type: 'text', required: true, maxLength: 200, access: { update: noField }, admin: { description: 'For example the cash-in-transit slip or seal number.' } },
    { name: 'status', type: 'select', defaultValue: 'pending', index: true, access: { create: noField }, options: [
      { label: 'Waiting for a second approver', value: 'pending' }, { label: 'Approved and booked', value: 'approved' }, { label: 'Rejected', value: 'rejected' },
    ] },
    { name: 'decisionNote', type: 'text', maxLength: 200, access: { create: noField }, admin: { description: 'Required when rejecting.' } },
    { name: 'requestedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'before', type: 'group', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Cassettes before the event. For a count, the cassettes when it was recorded: approval is refused if they have changed since.' }, fields: [
      { name: 'notes10', type: 'number' }, { name: 'notes20', type: 'number' }, { name: 'notes50', type: 'number' }, { name: 'notes100', type: 'number' }, { name: 'notes200', type: 'number' },
    ] },
    { name: 'after', type: 'group', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Cassettes after the event.' }, fields: [
      { name: 'notes10', type: 'number' }, { name: 'notes20', type: 'number' }, { name: 'notes50', type: 'number' }, { name: 'notes100', type: 'number' }, { name: 'notes200', type: 'number' },
    ] },
    { name: 'cashRevision', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Counts only: the ATM cash revision when the count was recorded. Approval requires it to be unchanged.' } },
    { name: 'differenceNgwee', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Counts only: counted minus recorded, in ngwee. Negative is a shortage.' } },
    { name: 'differenceKwacha', type: 'text', virtual: true, access: { create: noField, update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.differenceNgwee ?? 0) / 100).toFixed(2)] } },
    { name: 'journalReference', type: 'text', index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
