import { AUTHORITIES, isOpenNotification, overdue, type NotificationRow } from './incidents'
import type { Table } from './export-formats'

export type IncidentDoc = { id: number | string; reference?: string | null; title: string; category: string; severity: string; status: string; detectedAt: string; closedAt?: string | null; countries?: string[] | null; personalData?: boolean | null; cyber?: boolean | null; affectedCustomers?: number | null; owner?: unknown; notifications?: NotificationRow[] | null }
const hours = (a: string, b: string) => Math.round(((Date.parse(b) - Date.parse(a)) / 3_600_000) * 10) / 10
const lusaka = (iso?: string | null) => (iso ? new Date(Date.parse(iso) + 2 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '')

/** Figures for the register page. */
export function incidentSummary(docs: IncidentDoc[], now = Date.now()) {
  const open = docs.filter(d => d.status !== 'closed')
  const late = docs.flatMap(d => overdue(d.notifications ?? [], now).map(n => ({ incident: d, n })))
  const dueSoon = docs.flatMap(d => (d.notifications ?? []).filter(n => isOpenNotification(n) && Date.parse(n.dueAt) >= now && Date.parse(n.dueAt) - now < 12 * 3_600_000).map(n => ({ incident: d, n })))
  const closed = docs.filter(d => d.status === 'closed' && d.closedAt)
  const avgClose = closed.length ? Math.round((closed.reduce((s, d) => s + hours(d.detectedAt, d.closedAt!), 0) / closed.length) * 10) / 10 : null
  const bySeverity = Object.fromEntries(['critical', 'high', 'medium', 'low'].map(s => [s, open.filter(d => d.severity === s).length])) as Record<string, number>
  return { open, late, dueSoon, closedCount: closed.length, avgCloseHours: avgClose, bySeverity }
}

export function incidentsTable(docs: IncidentDoc[], ownerName: (d: IncidentDoc) => string): Table {
  return { title: 'Security incidents', headers: ['Reference', 'Title', 'Category', 'Severity', 'Status', 'Detected (Lusaka)', 'Closed (Lusaka)', 'Hours to close', 'Countries', 'Personal data', 'Cyber', 'Customers affected', 'Owner', 'Reports made', 'Reports outstanding', 'Reports overdue'],
    rows: docs.map(d => { const n = d.notifications ?? []; return [d.reference ?? '', d.title, d.category, d.severity, d.status, lusaka(d.detectedAt), lusaka(d.closedAt), d.closedAt ? hours(d.detectedAt, d.closedAt) : null, (d.countries ?? []).join(' '), d.personalData ? 'yes' : 'no', d.cyber ? 'yes' : 'no', d.affectedCustomers ?? null, ownerName(d),
      n.filter(r => r.notifiedAt).map(r => `${AUTHORITIES[r.authority]?.label ?? r.authority} ${lusaka(r.notifiedAt)}`).join('; '), n.filter(isOpenNotification).map(r => AUTHORITIES[r.authority]?.label ?? r.authority).join('; '), overdue(n).length] }) }
}
