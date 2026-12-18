import { APIError, type CollectionConfig } from 'payload'
import { hasRole, hasRoleField, noField } from './banking-access'
import { atmHash, cassetteOf, NOTE_KEYS, notesValue } from '../lib/atm'

/**
 * A Manshya ATM terminal. The customer screen runs at /atm on the terminal. Staff register the terminal here, load its
 * cash, and set its key once. The terminal key is never stored: only a keyed hash is kept.
 */
export const ATMs: CollectionConfig = {
  slug: 'atms',
  labels: { singular: 'ATM', plural: 'ATMs' },
  admin: { group: 'ATM network', useAsTitle: 'terminalId', defaultColumns: ['terminalId', 'displayName', 'status', 'connection', 'cashLevel', 'cashTotal'] },
  access: { create: hasRole('operations'), read: hasRole('operations', 'teller', 'compliance', 'support'), update: hasRole('operations', 'teller'), delete: () => false },
  hooks: {
    beforeChange: [({ data, operation, originalDoc, req }) => {
      // Cassette notes are money on the general ledger (1020). They change only through a ledger posting
      // (a withdrawal, deposit or reversal at the machine) or an approved ATM cash event, never by editing here.
      if (data.cash !== undefined && req.context?.cassette !== true) {
        const was = operation === 'create' ? {} : (originalDoc?.cash ?? {})
        const same = NOTE_KEYS.every(k => Number(data.cash?.[k] ?? 0) === Number((was as Record<string, number | null>)[k] ?? 0))
        if (!same) throw new APIError('Cash in an ATM changes only through an approved ATM cash event (load, unload or count). Record one under ATM cash events.', 400)
      }
      // Only ledger writes may store cash. Drop it (and its revision) from every other save, so an unchanged admin form
      // submitted after a ledger movement cannot write the old notes back.
      if (req.context?.cassette !== true) { delete data.cash; delete data.cashRevision }
      const key = typeof data.newTerminalKey === 'string' ? data.newTerminalKey.trim() : ''
      delete data.newTerminalKey
      if (key) {
        if (key.length < 32) throw new APIError('The terminal key must be at least 32 characters. Generate one with: openssl rand -hex 24', 400)
        data.keyHash = atmHash(req.payload, 'key', key)
      }
      if (operation === 'create' && !data.keyHash) throw new APIError('Set a terminal key (at least 32 characters) so this terminal can connect.', 400)
      return data
    }],
  },
  fields: [
    { name: 'terminalId', type: 'text', required: true, unique: true, index: true, maxLength: 24, admin: { description: 'Printed on the machine, for example MAN-0001.' } },
    { name: 'displayName', type: 'text', required: true, maxLength: 80, admin: { description: 'Shown to customers when they approve a session in the app.' } },
    { name: 'status', type: 'select', required: true, defaultValue: 'commissioning', index: true, options: ['commissioning', 'online', 'degraded', 'offline', 'maintenance', 'retired'] },
    { name: 'location', type: 'group', fields: [
      { name: 'address', type: 'text', required: true }, { name: 'city', type: 'text', required: true },
      { name: 'siteType', type: 'select', options: ['branch', 'mall', 'retail', 'airport', 'standalone'] },
    ] },
    { name: 'acceptsDeposits', type: 'checkbox', defaultValue: false, admin: { description: 'Tick only if the machine has a certified note acceptor.' } },
    { name: 'cashRevision', type: 'number', defaultValue: 0, access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Goes up by one with every change to the cassettes. A count is only approved if nothing has moved since it was recorded.' } },
    { name: 'cash', type: 'group', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Notes in the cassettes. Changed only by ATM cash events (load, unload, count, each approved by a second person) and by the machine as it pays out or takes deposits.' }, fields: [
      { name: 'notes10', type: 'number', defaultValue: 0, min: 0, label: 'K10 notes' },
      { name: 'notes20', type: 'number', defaultValue: 0, min: 0, label: 'K20 notes' },
      { name: 'notes50', type: 'number', defaultValue: 0, min: 0, label: 'K50 notes' },
      { name: 'notes100', type: 'number', defaultValue: 0, min: 0, label: 'K100 notes' },
      { name: 'notes200', type: 'number', defaultValue: 0, min: 0, label: 'K200 notes' },
    ] },
    { name: 'newTerminalKey', label: 'Terminal key (set or replace)', type: 'text', virtual: true, access: { create: hasRoleField('operations'), update: hasRoleField('operations') }, admin: { readOnly: false,  description: 'Required when creating a terminal. Write only. Paste a new random key (at least 32 characters) to connect or re-key this terminal. It is hashed and then discarded, so keep a copy for the terminal.' } },
    { name: 'keyHash', type: 'text', index: true, access: { read: noField, create: noField, update: noField }, admin: { hidden: true } },
    { name: 'cashTotal', type: 'text', virtual: true, admin: { readOnly: true, position: 'sidebar', description: 'Value of the notes loaded.' }, hooks: { afterRead: [({ siblingData }) => { return `K${notesValue(cassetteOf(siblingData?.cash)).toLocaleString('en-GB')}` }] } },
    { name: 'cashLevel', type: 'text', virtual: true, admin: { readOnly: true, position: 'sidebar', description: 'Low means under K2,000 or fewer than 20 notes of any denomination loaded. Reload the machine.' }, hooks: { afterRead: [({ siblingData }) => { const c = cassetteOf(siblingData?.cash), loaded = Object.values(c).filter(n => n > 0), total = notesValue(c); return total === 0 ? 'Empty' : total < 2000 || Math.min(...loaded) < 20 ? 'Low' : 'OK' }] } },
    { name: 'connection', type: 'text', virtual: true, admin: { readOnly: true, position: 'sidebar' }, hooks: { afterRead: [({ siblingData }) => { const t = siblingData?.lastHeartbeatAt ? Date.now() - new Date(siblingData.lastHeartbeatAt).getTime() : Infinity; return t < 3 * 60_000 ? 'Connected' : t === Infinity ? 'Never connected' : 'No signal for ' + Math.round(t / 60_000) + ' min' }] } },
    { name: 'failedCodeAttempts', type: 'number', defaultValue: 0, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'codeLockedUntil', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'lastHeartbeatAt', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'applicationVersion', type: 'text', admin: { readOnly: true, position: 'sidebar' } },
  ],
}
