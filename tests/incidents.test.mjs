import test from 'node:test'
import assert from 'node:assert/strict'
import './helpers/ts-resolve.mjs'

const inc = await import('../src/lib/incidents.ts')
const rep = await import('../src/lib/incidents-report.ts')
const detectedAt = '2026-12-19T08:00:00.000Z'

test('required reports follow the countries and what was affected', () => {
  assert.deepEqual(inc.requiredAuthorities({ countries: ['ZM'], personalData: true }), ['zm-dpc', 'zm-data-subjects'])
  assert.deepEqual(inc.requiredAuthorities({ countries: ['ZA'], cyber: true }), ['za-saps'])
  assert.deepEqual(inc.requiredAuthorities({ countries: ['ZM', 'ZA'], personalData: true, cyber: true }), ['zm-dpc', 'zm-data-subjects', 'zm-boz', 'za-regulator', 'za-data-subjects', 'za-saps'])
  assert.deepEqual(inc.requiredAuthorities({ countries: ['ZM'] }), [])
})

test('deadlines run from detection; existing rows are kept, never removed', () => {
  const rows = inc.mergeNotifications([], { countries: ['ZM'], personalData: true, detectedAt })
  assert.deepEqual(rows.map(r => [r.authority, r.dueAt]), [['zm-dpc', '2026-12-20T08:00:00.000Z'], ['zm-data-subjects', '2026-12-22T08:00:00.000Z']])
  const made = [{ ...rows[0], notifiedAt: '2026-12-19T12:00:00.000Z', reference: 'DPC/1' }, rows[1]]
  const later = inc.mergeNotifications(made, { countries: ['ZM'], personalData: false, cyber: true, detectedAt })
  assert.deepEqual(later.map(r => r.authority), ['zm-dpc', 'zm-data-subjects', 'zm-boz'])
  assert.equal(later[0].reference, 'DPC/1')
  assert.deepEqual(inc.mergeNotifications(later, { countries: ['ZM'], cyber: true, detectedAt }), later, 'no duplicates')
})

test('overdue, status changes and what closing needs', () => {
  const rows = inc.mergeNotifications([], { countries: ['ZA'], cyber: true, detectedAt })
  assert.equal(inc.overdue(rows, Date.parse('2026-12-22T07:59:00Z')).length, 0)
  assert.equal(inc.overdue(rows, Date.parse('2026-12-22T08:01:00Z')).length, 1)
  assert.equal(inc.overdue([{ ...rows[0], notRequired: true, reason: 'x' }], Date.parse('2027-01-01')).length, 0)
  assert.equal(inc.statusChangeProblem('investigating', 'contained'), null)
  assert.equal(inc.statusChangeProblem('resolved', 'investigating'), null)
  assert.match(inc.statusChangeProblem('closed', 'resolved'), /cannot be reopened/)
  assert.match(inc.statusChangeProblem('contained', 'open'), /back to open/)
  assert.deepEqual(inc.closeProblems({ rootCause: '', resolution: ' ', notifications: rows }).length, 3)
  assert.match(inc.closeProblems({ rootCause: 'a', resolution: 'b', notifications: [{ ...rows[0], notRequired: true }] })[0], /reason/)
  assert.deepEqual(inc.closeProblems({ rootCause: 'a', resolution: 'b', notifications: [{ ...rows[0], notifiedAt: detectedAt }] }), [])
})

test('register summary and export table', () => {
  const now = Date.parse('2026-12-20T09:00:00Z')
  const docs = [
    { id: 1, reference: 'SEC-1', title: 'Phish', category: 'phishing', severity: 'high', status: 'investigating', detectedAt, countries: ['ZM'], personalData: true, notifications: inc.mergeNotifications([], { countries: ['ZM'], personalData: true, detectedAt }) },
    { id: 2, reference: 'SEC-2', title: 'Old', category: 'fraud', severity: 'low', status: 'closed', detectedAt: '2026-12-01T00:00:00Z', closedAt: '2026-12-02T12:00:00Z', notifications: [] },
  ]
  const s = rep.incidentSummary(docs, now)
  assert.deepEqual([s.open.length, s.late.length, s.closedCount, s.avgCloseHours, s.bySeverity.high], [1, 1, 1, 36, 1])
  assert.equal(s.late[0].n.authority, 'zm-dpc')
  const t = rep.incidentsTable(docs, () => 'Ada')
  assert.deepEqual(t.rows[1].slice(0, 8), ['SEC-2', 'Old', 'fraud', 'low', 'closed', '2026-12-01 02:00', '2026-12-02 14:00', 36])
})
