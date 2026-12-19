import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { AUTHORITIES } from '@/lib/incidents'
import { incidentSummary, type IncidentDoc } from '@/lib/incidents-report'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Security incidents', robots: { index: false, follow: false } }
const when = (iso: string) => new Date(Date.parse(iso) + 2 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')
const left = (iso: string, now: number) => { const h = (Date.parse(iso) - now) / 3_600_000; return h < 0 ? `${Math.max(1, Math.floor(-h))} h overdue` : `${Math.floor(h)} h left` }

/** The security incident register: open incidents, reports due or overdue, and exports. */
export default async function IncidentsPage() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !['super-admin', 'compliance', 'operations', 'audit'].includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Security incidents</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a compliance, operations or audit role.</p></main>
  }
  const now = Date.now()
  const docs = (await payload.find({ collection: 'security-incidents', depth: 0, limit: 2000, pagination: false, overrideAccess: true, sort: '-detectedAt', where: { or: [{ status: { not_equals: 'closed' } }, { closedAt: { greater_than_equal: new Date(now - 90 * 86_400_000).toISOString() } }] } })).docs as unknown as IncidentDoc[]
  const s = incidentSummary(docs, now)
  const th = 'p-3', num = 'p-3 text-right tabular-nums'
  const card = (label: string, value: string, hint?: string, danger = false) => <div className="rounded-2xl border border-[var(--line)] p-4"><p className="text-xs uppercase tracking-wider text-[var(--muted)]">{label}</p><p className={`mt-1 text-2xl font-semibold tabular-nums ${danger ? 'text-[var(--danger)]' : ''}`}>{value}</p>{hint && <p className="mt-1 text-xs text-[var(--muted)]">{hint}</p>}</div>
  const today = new Date(now + 2 * 3_600_000).toISOString().slice(0, 10), yearAgo = new Date(now - 365 * 86_400_000).toISOString().slice(0, 10)
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Security incidents</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Open incidents and closed ones from the last 90 days. <a className="underline" href="/admin/collections/security-incidents/create">Record an incident</a> · <a className="underline" href="/admin/collections/security-incidents">All incidents</a></p>
    <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card('Open', String(s.open.length), `${s.bySeverity.critical} critical · ${s.bySeverity.high} high · ${s.bySeverity.medium} medium · ${s.bySeverity.low} low`)}
      {card('Reports overdue', String(s.late.length), 'Required reports past their deadline', s.late.length > 0)}
      {card('Reports due within 12 hours', String(s.dueSoon.length))}
      {card('Closed (90 days)', String(s.closedCount), s.avgCloseHours === null ? undefined : `Average ${s.avgCloseHours} h from detection to close`)}
    </section>
    {(s.late.length > 0 || s.dueSoon.length > 0) && <><h2 className="mt-10 text-xl font-semibold">Reports due</h2>
      <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Incident</th><th className={th}>Report to</th><th className={th}>Basis</th><th className={th}>Due (Lusaka)</th><th className={th}>Time</th></tr></thead>
        <tbody>{[...s.late, ...s.dueSoon].map(({ incident, n }) => <tr key={`${incident.id}-${n.authority}`} className="border-t border-[var(--line)]"><td className="p-3"><a className="font-mono underline" href={`/admin/collections/security-incidents/${incident.id}`}>{incident.reference}</a> {incident.title}</td><td className="p-3">{AUTHORITIES[n.authority]?.label}</td><td className="p-3 text-xs text-[var(--muted)]">{AUTHORITIES[n.authority]?.basis}</td><td className="p-3">{when(n.dueAt)}</td><td className={`p-3 font-semibold ${Date.parse(n.dueAt) < now ? 'text-[var(--danger)]' : ''}`}>{left(n.dueAt, now)}</td></tr>)}</tbody>
      </table></div></>}
    <h2 className="mt-10 text-xl font-semibold">Open incidents</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Reference</th><th className={th}>Title</th><th className={th}>Severity</th><th className={th}>Status</th><th className={th}>Detected (Lusaka)</th><th className={`${th} text-right`}>Reports open</th></tr></thead>
      <tbody>{s.open.map(d => <tr key={String(d.id)} className="border-t border-[var(--line)]"><td className="p-3"><a className="font-mono underline" href={`/admin/collections/security-incidents/${d.id}`}>{d.reference}</a></td><td className="p-3">{d.title}</td>
        <td className={`p-3 font-semibold ${d.severity === 'critical' || d.severity === 'high' ? 'text-[var(--danger)]' : ''}`}>{d.severity}</td><td className="p-3">{d.status}</td><td className="p-3">{when(d.detectedAt)}</td><td className={num}>{(d.notifications ?? []).filter(n => !n.notifiedAt && !n.notRequired).length}</td></tr>)}
      {!s.open.length && <tr><td colSpan={6} className="p-6 text-center text-[var(--muted)]">No open incidents.</td></tr>}</tbody>
    </table></div>
    <h2 className="mt-10 text-xl font-semibold">Export</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">Incidents detected in the last year. Each export is recorded.{' '}
      {(['csv', 'xlsx', 'pdf'] as const).map(f => <a key={f} className="ml-2 underline" href={`/staff/reports/incidents/export?format=${f}&from=${yearAgo}&to=${today}`}>{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</a>)}</p>
    <p className="mt-6 text-xs text-[var(--muted)]">Reporting deadlines are defaults from published law and guidance (Zambia Data Protection Act 2021 s49; Bank of Zambia Cyber and Information Risk Management Guidelines 2023; POPIA s22; Cybercrimes Act 2020 s54). Compliance confirms the deadlines that apply.</p>
  </main>
}
