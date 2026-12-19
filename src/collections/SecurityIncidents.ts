import { APIError, type CollectionConfig } from 'payload'
import { randomBytes } from 'node:crypto'
import { hasRole, roleOf } from './banking-access'
import { AUTHORITIES, closeProblems, mergeNotifications, STATUSES, statusChangeProblem, type NotificationRow, type Status } from '../lib/incidents'

type Entry = { id?: string | null; at?: string | null; by?: unknown; note?: string | null }
const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: unknown }).id : v)
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * Security incident register (Phase 8, part 4): every security incident, who owns it, what was done and when, and the
 * reports the law requires, with their deadlines (src/lib/incidents.ts).
 *
 * - Compliance, operations and super admins record and work incidents; audit reads. Nobody deletes one.
 * - The action log is append-only: entries are stamped with the time and the staff member by the server.
 * - Required reports are added from the facts (countries, personal data, cyber) with deadlines from detection.
 *   A report, once recorded as made, cannot be changed or removed.
 * - Closing needs the root cause, the resolution, and every report made or marked not required with a reason; only
 *   compliance or a super admin closes; a closed incident is final.
 */
export const SecurityIncidents: CollectionConfig = {
  slug: 'security-incidents',
  labels: { singular: 'Security incident', plural: 'Security incidents' },
  admin: { group: 'Security', useAsTitle: 'reference', defaultColumns: ['reference', 'title', 'severity', 'status', 'detectedAt', 'owner'], description: 'Register of security incidents and the reports they need. See /staff/reports/incidents.' },
  access: {
    read: hasRole('compliance', 'operations', 'system-operator', 'risk', 'bank-admin', 'audit'),
    create: hasRole('compliance', 'operations', 'system-operator'),
    update: hasRole('compliance', 'operations', 'system-operator'),
    delete: () => false,
  },
  hooks: {
    beforeChange: [({ data, originalDoc, operation, req }) => {
      const role = roleOf(req)
      const userId = idOf(req.user)
      const now = new Date().toISOString()
      const d = data as Record<string, unknown>
      if (operation === 'create') {
        d.reference = `SEC-${now.slice(0, 10).replace(/-/g, '')}-${randomBytes(3).toString('hex').toUpperCase()}`
        d.reportedBy = userId
        d.status = 'open'
        d.closedAt = null; d.closedBy = null
      } else {
        d.reference = originalDoc.reference; d.reportedBy = idOf(originalDoc.reportedBy); d.detectedAt = d.detectedAt ?? originalDoc.detectedAt
      }
      const detected = Date.parse(String(d.detectedAt ?? ''))
      if (!Number.isFinite(detected)) throw new APIError('Enter when the incident was detected.', 400)
      if (detected > Date.now() + 5 * 60_000) throw new APIError('The detection time cannot be in the future.', 400)
      if (operation === 'update' && originalDoc.detectedAt && Date.parse(originalDoc.detectedAt) !== detected) throw new APIError('The detection time is fixed once recorded: it sets the reporting deadlines.', 400)

      // Status: forward only; closing has conditions and is for compliance.
      const from = (originalDoc?.status ?? 'open') as Status, to = (d.status ?? from) as Status
      if (!STATUSES.includes(to)) throw new APIError('Unknown status.', 400)
      const statusProblem = operation === 'update' ? statusChangeProblem(from, to) : null
      if (statusProblem) throw new APIError(statusProblem, 409)
      if (from === 'closed') throw new APIError('A closed incident cannot be changed.', 409)

      // Action log: earlier entries unchanged; new entries stamped by the server.
      const before = ((originalDoc?.timeline ?? []) as Entry[])
      const after = ((d.timeline ?? before) as Entry[])
      if (after.length < before.length || before.some((e, i) => !same({ at: e.at, by: idOf(e.by), note: e.note }, { at: after[i]?.at, by: idOf(after[i]?.by), note: after[i]?.note }))) throw new APIError('Entries in the action log cannot be changed or removed. Add a new entry instead.', 409)
      d.timeline = [...before, ...after.slice(before.length).map(e => {
        const note = String(e.note ?? '').trim()
        if (!note) throw new APIError('An action log entry needs a note.', 400)
        return { note: note.slice(0, 2000), at: now, by: userId }
      })]
      if (operation === 'update' && from !== to) (d.timeline as Entry[]).push({ note: `Status changed from ${from} to ${to}.`, at: now, by: userId })

      // Required reports: added from the facts; recorded ones are fixed.
      const oldRows = ((originalDoc?.notifications ?? []) as NotificationRow[])
      const newRows = ((d.notifications ?? oldRows) as NotificationRow[])
      for (const old of oldRows) {
        const cur = newRows.find(r => r.id && r.id === old.id) ?? newRows.find(r => r.authority === old.authority)
        if (!cur) throw new APIError('A required report cannot be removed.', 409)
        if (cur.authority !== old.authority || cur.dueAt !== old.dueAt) throw new APIError('The authority and deadline of a required report cannot be changed.', 409)
        if (old.notifiedAt && (cur.notifiedAt !== old.notifiedAt || (cur.reference ?? null) !== (old.reference ?? null) || Boolean(cur.notRequired))) throw new APIError('A report already made cannot be changed.', 409)
      }
      const rows = newRows.map(r => {
        const old = oldRows.find(o => (r.id && o.id === r.id) || o.authority === r.authority)
        if (!old && !(r.authority in AUTHORITIES)) throw new APIError('Unknown authority.', 400)
        if (r.notifiedAt && Date.parse(r.notifiedAt) > Date.now() + 5 * 60_000) throw new APIError('A report cannot be dated in the future.', 400)
        if (r.notifiedAt && r.notRequired) throw new APIError('A report is either made or not required, not both.', 400)
        const changed = !old || old.notifiedAt !== r.notifiedAt || Boolean(old.notRequired) !== Boolean(r.notRequired)
        return { ...r, ...(old ? { authority: old.authority, dueAt: old.dueAt } : {}), by: changed && (r.notifiedAt || r.notRequired) ? userId : idOf(old?.by ?? r.by) }
      })
      d.notifications = mergeNotifications(rows, { countries: d.countries as string[], personalData: d.personalData as boolean, cyber: d.cyber as boolean, detectedAt: new Date(detected).toISOString() })

      if (to === 'closed') {
        if (role !== 'compliance' && role !== 'super-admin') throw new APIError('Only compliance closes an incident.', 403)
        const problems = closeProblems({ rootCause: d.rootCause as string, resolution: d.resolution as string, notifications: d.notifications as NotificationRow[] })
        if (problems.length) throw new APIError(`Before closing: ${problems.join(' ')}`, 409)
        d.closedAt = now; d.closedBy = userId
      } else if (operation === 'update') { d.closedAt = null; d.closedBy = null }
      if ((d.severity === 'critical' || d.severity === 'high') && !d.owner) throw new APIError('A high or critical incident needs an owner.', 400)
      return data
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, admin: { readOnly: true } },
    { name: 'title', type: 'text', required: true, maxLength: 140 },
    { type: 'row', fields: [
      { name: 'category', type: 'select', required: true, index: true, options: [
        { label: 'Account takeover', value: 'account-takeover' }, { label: 'Fraud', value: 'fraud' }, { label: 'Phishing or social engineering', value: 'phishing' },
        { label: 'Personal data breach', value: 'data-breach' }, { label: 'Card compromise', value: 'card-compromise' }, { label: 'ATM tampering or skimming', value: 'atm-tampering' },
        { label: 'Malware or intrusion', value: 'intrusion' }, { label: 'Denial of service or outage', value: 'outage' }, { label: 'Insider misuse', value: 'insider' },
        { label: 'Third-party or supplier', value: 'supplier' }, { label: 'Lost or stolen device', value: 'lost-device' }, { label: 'Other', value: 'other' },
      ] },
      { name: 'severity', type: 'select', required: true, index: true, defaultValue: 'medium', options: ['low', 'medium', 'high', 'critical'] },
      { name: 'status', type: 'select', required: true, index: true, defaultValue: 'open', options: [...STATUSES] },
    ] },
    { type: 'row', fields: [
      { name: 'detectedAt', type: 'date', required: true, index: true, admin: { date: { pickerAppearance: 'dayAndTime' }, description: 'When the bank became aware. Sets the reporting deadlines; fixed once recorded.' } },
      { name: 'occurredAt', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' }, description: 'When it started, if known.' } },
    ] },
    { name: 'countries', type: 'select', hasMany: true, required: true, options: [{ label: 'Zambia', value: 'ZM' }, { label: 'South Africa', value: 'ZA' }], admin: { description: 'Where customers, systems or data were affected.' } },
    { type: 'row', fields: [
      { name: 'personalData', type: 'checkbox', label: 'Personal data affected', admin: { description: 'Unauthorised access to, loss or disclosure of personal data. Adds the data protection reports.' } },
      { name: 'cyber', type: 'checkbox', label: 'Cyber incident or cyber offence', admin: { description: 'Unauthorised access to systems, malware, interception, or fraud through computer systems. Adds the central bank and police reports.' } },
    ] },
    { name: 'summary', type: 'textarea', required: true, maxLength: 4000, admin: { description: 'What happened, what is affected, what is known so far. No card numbers, PINs or passwords.' } },
    { type: 'row', fields: [
      { name: 'affectedCustomers', type: 'number', min: 0, admin: { description: 'How many customers, best estimate.' } },
      { name: 'financialImpact', type: 'number', min: 0, admin: { description: 'Estimated loss, in ngwee or cents of the main currency.' } },
    ] },
    { name: 'customers', type: 'relationship', relationTo: 'users', hasMany: true, admin: { description: 'Customers affected, where known.' } },
    { name: 'related', type: 'text', maxLength: 400, admin: { description: 'References of related records: risk flags, payments, ATM transactions, support requests.' } },
    { type: 'row', fields: [
      { name: 'owner', type: 'relationship', relationTo: 'admins', admin: { description: 'Who leads the response. Required for high and critical.' } },
      { name: 'reportedBy', type: 'relationship', relationTo: 'admins', admin: { readOnly: true } },
    ] },
    { name: 'timeline', type: 'array', labels: { singular: 'Action', plural: 'Action log' }, admin: { description: 'Append only. Time and staff member are recorded by the system.' }, fields: [
      { name: 'note', type: 'textarea', required: true, maxLength: 2000 },
      { type: 'row', fields: [{ name: 'at', type: 'date', admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } }, { name: 'by', type: 'relationship', relationTo: 'admins', admin: { readOnly: true } }] },
    ] },
    { name: 'notifications', type: 'array', labels: { singular: 'Required report', plural: 'Required reports' }, admin: { description: 'Added automatically from the countries and the boxes above, with the deadline from detection. Record each report when made, or mark it not required with the reason. Deadlines are defaults: compliance confirms them.' }, fields: [
      { type: 'row', fields: [
        { name: 'authority', type: 'select', required: true, options: Object.entries(AUTHORITIES).map(([value, a]) => ({ label: a.label, value })), admin: { readOnly: true } },
        { name: 'dueAt', type: 'date', required: true, admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime' } } },
      ] },
      { type: 'row', fields: [
        { name: 'notifiedAt', type: 'date', admin: { date: { pickerAppearance: 'dayAndTime' }, description: 'When the report was made.' } },
        { name: 'reference', type: 'text', maxLength: 120, admin: { description: 'The authority’s reference or case number.' } },
      ] },
      { type: 'row', fields: [
        { name: 'notRequired', type: 'checkbox', label: 'Not required' },
        { name: 'reason', type: 'text', maxLength: 400, admin: { description: 'Why no report is required (needed to close).' } },
      ] },
      { name: 'by', type: 'relationship', relationTo: 'admins', admin: { readOnly: true } },
    ] },
    { name: 'rootCause', type: 'textarea', maxLength: 4000, admin: { description: 'Needed to close.' } },
    { name: 'resolution', type: 'textarea', maxLength: 4000, admin: { description: 'What was done to contain and fix it. Needed to close.' } },
    { name: 'lessons', type: 'textarea', maxLength: 4000, admin: { description: 'What changes to prevent it happening again.' } },
    { type: 'row', fields: [
      { name: 'closedAt', type: 'date', admin: { readOnly: true } },
      { name: 'closedBy', type: 'relationship', relationTo: 'admins', admin: { readOnly: true } },
    ] },
  ],
}
