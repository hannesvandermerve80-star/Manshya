import { APIError, type CollectionConfig } from 'payload'
import { hasRole, hasRoleField, noField } from './banking-access'
import { atmHash, cassetteValues, cassettesOf, CASSETTE_STATUSES, storedCassettes, type CassetteRow } from '../lib/atm'
import { LEDGER_CURRENCY_INFO, formatLedgerAmount, isLedgerCurrency, ledgerCurrencies, type LedgerCurrency } from '../lib/currency'
import { levelOf } from '../lib/atm-monitoring'

/**
 * A Manshya ATM terminal. The customer screen runs at /atm on the terminal. Staff register the terminal here, load its
 * cash, and set its key once. The terminal key is never stored: only a keyed hash is kept.
 */
export const ATMs: CollectionConfig = {
  slug: 'atms',
  labels: { singular: 'ATM', plural: 'ATMs' },
  admin: { group: 'ATM network', useAsTitle: 'terminalId', defaultColumns: ['terminalId', 'displayName', 'status', 'connection', 'cashLevel', 'cashTotal'] },
  access: { create: hasRole('operations'), read: hasRole('operations', 'teller', 'branch-admin', 'compliance', 'support', 'finance', 'audit', 'bank-admin', 'system-operator'), update: hasRole('operations', 'teller', 'system-operator'), delete: () => false },
  hooks: {
    beforeChange: [({ data, operation, originalDoc, req }) => {
      // Cassette notes are money on the general ledger (1020, per currency). They change only through a ledger posting
      // (a withdrawal, deposit or reversal at the machine) or an approved ATM cash event, never by editing here. Staff
      // configure the cassettes (position, currency, note, capacity, status); the notes in each stay as booked.
      if (req.context?.cassette !== true) {
        delete data.cashRevision
        if (data.cassettes !== undefined) data.cassettes = configureCassettes(operation === 'create' ? [] : cassettesOf(originalDoc), data.cassettes, operation === 'create' ? 'commissioning' : String(originalDoc?.status ?? ''), data.status)
        if (operation === 'update' && data.cassettes !== undefined && JSON.stringify(storedCassettes(cassettesOf({ cassettes: data.cassettes }))) !== JSON.stringify(storedCassettes(cassettesOf(originalDoc)))) data.cashRevision = Number(originalDoc?.cashRevision ?? 0) + 1
      }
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
    { name: 'languages', type: 'select', hasMany: true, defaultValue: ['en'], options: [
      { label: 'English', value: 'en' }, { label: 'French', value: 'fr' }, { label: 'Portuguese', value: 'pt' }, { label: 'Afrikaans', value: 'af' },
      { label: 'Bemba (draft: review before use)', value: 'bem' }, { label: 'Nyanja (draft: review before use)', value: 'ny' }, { label: 'isiZulu (draft: review before use)', value: 'zu' },
    ], admin: { description: 'Languages the customer can choose on this machine. English is always offered. Bemba, Nyanja and isiZulu are draft translations: have a native speaker review them before offering them.' } },
    { name: 'country', type: 'select', required: true, defaultValue: 'ZM', index: true, options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }], admin: { description: 'Where the machine stands: decides its own currency and which foreign banknotes it may pay out (see Cash currency permissions).' } },
    { name: 'status', type: 'select', required: true, defaultValue: 'commissioning', index: true, options: ['commissioning', 'online', 'degraded', 'offline', 'maintenance', 'retired'] },
    { name: 'location', type: 'group', fields: [
      { name: 'address', type: 'text', required: true }, { name: 'city', type: 'text', required: true },
      { name: 'siteType', type: 'select', options: ['branch', 'mall', 'retail', 'airport', 'standalone'] },
      { type: 'row', fields: [
        { name: 'latitude', type: 'number', min: -90, max: 90, admin: { description: 'For the network map (decimal degrees, e.g. -15.4167).' } },
        { name: 'longitude', type: 'number', min: -180, max: 180, admin: { description: 'e.g. 28.2833.' } },
      ] },
    ] },
    { name: 'acceptsDeposits', type: 'checkbox', defaultValue: false, admin: { description: 'Tick only if the machine has a certified note acceptor.' } },
    { name: 'cashRevision', type: 'number', defaultValue: 0, access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'Goes up by one with every change to the cassettes. A count is only approved if nothing has moved since it was recorded.' } },
    { name: 'cassettes', type: 'array', labels: { singular: 'Cassette', plural: 'Cassettes' }, admin: { description: 'One row per cassette: its position in the machine, currency, banknote and capacity. Change the layout only with the ATM in maintenance; a cassette holding notes cannot change currency or banknote, or be removed, until it is unloaded. The notes are booked only by ATM cash events and the machine.' }, fields: [
      { name: 'position', type: 'text', required: true, maxLength: 16, admin: { description: 'As labelled in the machine, for example C1.' } },
      { name: 'currency', type: 'select', required: true, defaultValue: 'ZMW', options: [...ledgerCurrencies] },
      { name: 'denomination', label: 'Banknote', type: 'number', required: true, min: 1, admin: { description: 'The value of the notes it holds, for example 100.' } },
      { name: 'capacity', type: 'number', required: true, defaultValue: 2500, min: 0, max: 10_000, admin: { description: 'Most notes it holds.' } },
      { name: 'notes', type: 'number', defaultValue: 0, min: 0, access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Notes in it now (booked by cash events and the machine).' } },
      { name: 'status', type: 'select', defaultValue: 'in-service', options: [{ label: 'In service', value: 'in-service' }, { label: 'Fault (not used for payouts)', value: 'fault' }, { label: 'Removed', value: 'removed' }] },
    ] },
    { name: 'newTerminalKey', label: 'Terminal key (set or replace)', type: 'text', virtual: true, access: { create: hasRoleField('operations'), update: hasRoleField('operations') }, admin: { readOnly: false,  description: 'Required when creating a terminal. Write only. Paste a new random key (at least 32 characters) to connect or re-key this terminal. It is hashed and then discarded, so keep a copy for the terminal.' } },
    { name: 'keyHash', type: 'text', index: true, access: { read: noField, create: noField, update: noField }, admin: { hidden: true } },
    { name: 'cashTotal', type: 'text', virtual: true, admin: { readOnly: true, position: 'sidebar', description: 'Value of the notes loaded, per currency.' }, hooks: { afterRead: [({ siblingData }) => { const v = cassetteValues(cassettesOf(siblingData)); return Object.entries(v).map(([c, n]) => formatLedgerAmount(n ?? 0, c as LedgerCurrency)).join(' · ') || 'None' }] } },
    { name: 'cashLevel', type: 'text', virtual: true, admin: { readOnly: true, position: 'sidebar', description: 'Empty or low cassettes in service (low: under 20% of capacity, or under 20 notes).' }, hooks: { afterRead: [({ siblingData }) => levelOf(cassettesOf(siblingData))] } },
    { name: 'connection', type: 'text', virtual: true, admin: { readOnly: true, position: 'sidebar' }, hooks: { afterRead: [({ siblingData }) => { const t = siblingData?.lastHeartbeatAt ? Date.now() - new Date(siblingData.lastHeartbeatAt).getTime() : Infinity; return t < 3 * 60_000 ? 'Connected' : t === Infinity ? 'Never connected' : 'No signal for ' + Math.round(t / 60_000) + ' min' }] } },
    { name: 'failedCodeAttempts', type: 'number', defaultValue: 0, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'codeLockedUntil', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'lastHeartbeatAt', type: 'date', admin: { readOnly: true, position: 'sidebar' } },
    { name: 'applicationVersion', type: 'text', admin: { readOnly: true, position: 'sidebar' } },
  ],
}

/**
 * Apply a staff edit of the cassette layout to the stored rows: the notes in each existing cassette are kept as booked,
 * new cassettes start empty, and a cassette that holds notes keeps its currency and banknote and cannot be dropped. Any
 * layout change needs the ATM in maintenance (or still commissioning).
 */
function configureCassettes(before: CassetteRow[], incoming: unknown, statusBefore: string, statusAfter: unknown): ReturnType<typeof storedCassettes> {
  if (!Array.isArray(incoming)) throw new APIError('Cassettes must be a list.', 400)
  if (incoming.length > 16) throw new APIError('An ATM has at most 16 cassettes.', 400)
  const byId = new Map(before.filter(c => c.id).map(c => [String(c.id), c]))
  const seen = new Set<string>(), positions = new Set<string>()
  const rows: CassetteRow[] = incoming.map((raw: Record<string, unknown>) => {
    const position = String(raw?.position ?? '').trim()
    if (!/^[A-Za-z0-9-]{1,16}$/.test(position)) throw new APIError('Give each cassette a position such as C1.', 400)
    if (positions.has(position)) throw new APIError(`Two cassettes are at position ${position}.`, 400)
    positions.add(position)
    const currency = raw?.currency
    if (!isLedgerCurrency(currency)) throw new APIError(`Choose the currency of cassette ${position}.`, 400)
    const denomination = Number(raw?.denomination)
    if (!LEDGER_CURRENCY_INFO[currency].notes.includes(denomination)) throw new APIError(`${currency} ATMs take ${LEDGER_CURRENCY_INFO[currency].notes.join(', ')} notes: cassette ${position} cannot hold ${denomination}.`, 400)
    const capacity = Number(raw?.capacity ?? 2500)
    if (!Number.isSafeInteger(capacity) || capacity < 0 || capacity > 10_000) throw new APIError(`Cassette ${position}: capacity is 0 to 10,000 notes.`, 400)
    const status = CASSETTE_STATUSES.includes(raw?.status as never) ? raw.status as CassetteRow['status'] : 'in-service'
    const old = raw?.id ? byId.get(String(raw.id)) : undefined
    if (old) seen.add(String(old.id))
    const notes = old?.notes ?? 0
    // The notes are booked by the ledger only. A form leaves them out (the field is server-owned); code that sends them
    // must send what is booked, or the save is refused.
    if (raw?.notes !== undefined && raw?.notes !== null && Number(raw.notes) !== notes) throw new APIError('Cash in an ATM changes only through an approved ATM cash event (load, unload or count). Record one under ATM cash events.', 400)
    if (old && notes > 0 && (old.currency !== currency || old.denomination !== denomination)) throw new APIError(`Cassette ${old.position} still holds ${notes} notes. Unload it before changing its currency or banknote.`, 409)
    if (capacity < notes && capacity !== 0) throw new APIError(`Cassette ${position} holds ${notes} notes, more than a capacity of ${capacity}.`, 400)
    return { id: old?.id ?? null, position, currency, denomination, capacity, notes, status }
  })
  for (const c of before) if (c.id && !seen.has(String(c.id)) && c.notes > 0) throw new APIError(`Cassette ${c.position} still holds ${c.notes} notes. Unload it before removing it.`, 409)
  // Marking a cassette faulty or removed is allowed at any time (it only stops payouts from it); any other layout change
  // needs the machine in maintenance.
  const layout = (list: CassetteRow[]) => JSON.stringify(storedCassettes(list).map(r => ({ ...r, id: undefined, status: undefined })))
  const changed = layout(rows) !== layout(before)
  const status = String(statusAfter ?? statusBefore)
  if (changed && !['maintenance', 'commissioning'].includes(statusBefore) && !['maintenance', 'commissioning'].includes(status)) throw new APIError('Put the ATM in maintenance before changing its cassettes.', 409)
  return storedCassettes(rows)
}
