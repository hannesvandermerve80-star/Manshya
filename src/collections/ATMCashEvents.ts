import { randomBytes } from 'node:crypto'
import { APIError, type CollectionConfig } from 'payload'
import { hasRole, noField } from './banking-access'
import { decideAtmCashEvent } from '../lib/ledger'
import { cassettesOf, storedCassettes } from '../lib/atm'
import { formatLedgerAmount, type LedgerCurrency } from '../lib/currency'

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
  admin: { group: 'ATM network', useAsTitle: 'reference', defaultColumns: ['reference', 'atm', 'kind', 'status', 'differenceText', 'createdAt'], description: 'Put the ATM in maintenance and settle its unconfirmed payouts first. A second operations staff member must approve before the cash is booked.' },
  access: { create: hasRole('operations'), read: hasRole('operations', 'compliance', 'teller', 'finance', 'audit'), update: hasRole('operations'), delete: () => false },
  hooks: {
    beforeChange: [async ({ context, data, operation, originalDoc, req }) => {
      if (operation === 'create') {
        if (!req.user) throw new APIError('Only staff can record ATM cash.', 403)
        if (!['load', 'unload', 'count'].includes(String(data.kind))) throw new APIError('Choose load, unload or count.', 400)
        if (String(data.reason ?? '').trim().length < 5) throw new APIError('Say what this is for (for example the cash-in-transit slip number).', 400)
        const atm = await req.payload.findByID({ collection: 'atms', id: idOf(data.atm), req, depth: 0, overrideAccess: true }).catch(() => { throw new APIError('Choose the ATM.', 400) })
        const cassettes = cassettesOf(atm)
        if (!cassettes.length) throw new APIError('Set up the ATM\'s cassettes first (position, currency, banknote, capacity).', 400)
        const positions = new Set(cassettes.map(c => c.position))
        const raw = Array.isArray(data.lines) ? data.lines as Record<string, unknown>[] : []
        const seen = new Set<string>()
        const lines = raw.map(l => {
          const position = String(l?.position ?? '').trim()
          if (!positions.has(position)) throw new APIError(`This ATM has no cassette at position ${position || '(blank)'}.`, 400)
          if (seen.has(position)) throw new APIError(`Cassette ${position} is listed twice.`, 400)
          seen.add(position)
          return { position, notes: count(l?.notes) }
        })
        const counting = data.kind === 'count'
        if (counting) { const missing = cassettes.filter(c => !seen.has(c.position)); if (missing.length) throw new APIError(`Count every cassette: add ${missing.map(c => c.position).join(', ')}.`, 400) }
        else if (!lines.some(l => l.notes > 0)) throw new APIError('Enter the notes moved.', 400)
        // A count is bound to the cassettes as they stood when it was recorded: if any cash moves before approval, the
        // count is stale and must be redone, so a later load is never mistaken for a shortage.
        return { atm: idOf(data.atm), kind: data.kind, lines, reason: String(data.reason).trim(), reference: `ACE-${randomBytes(6).toString('hex').toUpperCase()}`, status: 'pending', requestedBy: req.user.id, beforeCassettes: counting ? storedCassettes(cassettes) : undefined, cashRevision: counting ? (atm.cashRevision ?? 0) : null }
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
      const keys = ['status', 'decidedBy', 'decidedAt', 'decisionNote', 'beforeCassettes', 'afterCassettes', 'differences', 'differenceNgwee', 'journalReference'] as const
      return Object.assign(data, Object.fromEntries(keys.map(k => [k, (done as unknown as Record<string, unknown>)[k] ?? null])))
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'atm', type: 'relationship', relationTo: 'atms', required: true, index: true, access: { update: noField } },
    { name: 'kind', type: 'select', required: true, access: { update: noField }, options: [
      { label: 'Load cash from the vault', value: 'load' }, { label: 'Return cash to the vault', value: 'unload' }, { label: 'Count the cassettes', value: 'count' },
    ] },
    { name: 'lines', type: 'array', labels: { singular: 'Cassette', plural: 'Cassettes' }, access: { update: noField }, admin: { description: 'One line per cassette, by its position in the machine. Load and unload: the notes put in or taken out. Count: the notes found in every cassette.' }, fields: [
      { name: 'position', type: 'text', required: true, maxLength: 16, admin: { description: 'For example C1.' } },
      { name: 'notes', type: 'number', required: true, min: 0, max: 100_000 },
    ] },
    { name: 'notes', type: 'group', access: { create: noField, update: noField }, admin: { readOnly: true, condition: data => Boolean(data?.notes && Object.values(data.notes).some(v => Number(v) > 0)), description: 'Kwacha notes, for events recorded before cassettes had positions.' }, fields: [
      { name: 'notes10', type: 'number', defaultValue: 0, min: 0, label: 'K10 notes' },
      { name: 'notes20', type: 'number', defaultValue: 0, min: 0, label: 'K20 notes' },
      { name: 'notes50', type: 'number', defaultValue: 0, min: 0, label: 'K50 notes' },
      { name: 'notes100', type: 'number', defaultValue: 0, min: 0, label: 'K100 notes' },
      { name: 'notes200', type: 'number', defaultValue: 0, min: 0, label: 'K200 notes' },
    ] },
    { name: 'reason', type: 'text', required: true, maxLength: 200, access: { update: noField }, admin: { description: 'For example the cash-in-transit slip or seal number.' } },
    { name: 'status', type: 'select', defaultValue: 'pending', index: true, access: { create: noField }, options: [
      { label: 'Waiting for a second approver', value: 'pending' }, { label: 'Approved and booked', value: 'approved' }, { label: 'Rejected', value: 'rejected' },
    ] },
    { name: 'decisionNote', type: 'text', maxLength: 200, access: { create: noField }, admin: { description: 'Required when rejecting.' } },
    { name: 'requestedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'before', type: 'group', access: { create: noField, update: noField }, admin: { readOnly: true, hidden: true }, fields: [
      { name: 'notes10', type: 'number' }, { name: 'notes20', type: 'number' }, { name: 'notes50', type: 'number' }, { name: 'notes100', type: 'number' }, { name: 'notes200', type: 'number' },
    ] },
    { name: 'after', type: 'group', access: { create: noField, update: noField }, admin: { readOnly: true, hidden: true }, fields: [
      { name: 'notes10', type: 'number' }, { name: 'notes20', type: 'number' }, { name: 'notes50', type: 'number' }, { name: 'notes100', type: 'number' }, { name: 'notes200', type: 'number' },
    ] },
    { name: 'beforeCassettes', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Cassettes before the event. For a count, the cassettes when it was recorded: approval is refused if any cash has moved since.' } },
    { name: 'afterCassettes', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Cassettes after the event.' } },
    { name: 'differences', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Counts only: counted minus recorded, per currency, in minor units. Negative is a shortage.' } },
    { name: 'differenceText', label: 'Difference', type: 'text', virtual: true, access: { create: noField, update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => Object.entries((siblingData?.differences ?? {}) as Record<string, number>).filter(([, v]) => v).map(([c, v]) => formatLedgerAmount(v, c as LedgerCurrency)).join(' · ') || ''] } },
    { name: 'cashRevision', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Counts only: the ATM cash revision when the count was recorded. Approval requires it to be unchanged.' } },
    { name: 'differenceNgwee', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Counts only: counted minus recorded, in ngwee. Negative is a shortage.' } },
    { name: 'differenceKwacha', type: 'text', virtual: true, access: { create: noField, update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.differenceNgwee ?? 0) / 100).toFixed(2)] } },
    { name: 'journalReference', type: 'text', index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
  ],
}
