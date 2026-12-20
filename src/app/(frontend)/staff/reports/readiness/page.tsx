import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { mayOpen } from '@/lib/staff-access'
import { integrations, readinessChecks, summarise, type IntegrationStatus, type Status } from '@/lib/readiness'
import { readinessFacts } from '@/lib/readiness-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Production readiness', robots: { index: false, follow: false } }
const STATUS: Record<Status, { label: string; cls: string }> = {
  pass: { label: 'Pass', cls: 'text-[var(--success,#067647)]' },
  warn: { label: 'Warning', cls: 'text-[var(--warning,#b54708)]' },
  fail: { label: 'Blocker', cls: 'font-semibold text-[var(--danger,#b42318)]' },
  info: { label: 'Info', cls: 'text-[var(--muted,#667085)]' },
}
const INTEGRATION: Record<IntegrationStatus, string> = { live: 'Live', sandbox: 'Sandbox only', 'pending-external': 'Waiting on a provider', off: 'Not set up' }

/** What the running bank can check about its own readiness for production. No customer data, no secret values. */
export default async function ReadinessPage() {
  const payload = await getPayload({ config })
  const h = await headers()
  const { user } = await payload.auth({ headers: h })
  const role = staffRoleFor(user)
  if (!mayOpen('readiness', role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Production readiness</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a bank admin, system operator, compliance or audit role.</p></main>
  }
  const checks = readinessChecks(await readinessFacts(payload, h))
  const sum = summarise(checks), links = integrations(process.env)
  const areas = [...new Set(checks.map(c => c.area))]
  const th = 'p-3'
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Production readiness</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">What the running bank can check about itself, right now. Licences, regulatory approvals and provider contracts cannot be checked by software: see <code>docs/production-readiness.md</code>. Checked {new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.</p>
    <div className="mt-6 grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-[var(--danger,#b42318)] p-4"><p className="text-xs uppercase tracking-wider text-[var(--muted)]">Blockers</p><p className="mt-1 text-3xl font-semibold tabular-nums">{sum.fail}</p></div>
      <div className="rounded-2xl border border-[var(--line,#ddd)] p-4"><p className="text-xs uppercase tracking-wider text-[var(--muted)]">Warnings</p><p className="mt-1 text-3xl font-semibold tabular-nums">{sum.warn}</p></div>
      <div className="rounded-2xl border border-[var(--line,#ddd)] p-4"><p className="text-xs uppercase tracking-wider text-[var(--muted)]">Passing</p><p className="mt-1 text-3xl font-semibold tabular-nums">{sum.pass}</p></div>
    </div>
    {areas.map(area => <section key={area} className="mt-8">
      <h2 className="text-xl font-semibold">{area}</h2>
      <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={`${th} w-28`}>Status</th><th className={`${th} w-80`}>Check</th><th className={th}>Detail</th></tr></thead>
        <tbody>{checks.filter(c => c.area === area).map(c => <tr key={c.id} className="border-t border-[var(--line)]"><td className={`p-3 ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</td><td className="p-3">{c.title}</td><td className="p-3">{c.detail}</td></tr>)}</tbody>
      </table></div>
    </section>)}
    <h2 className="mt-8 text-xl font-semibold">Integrations</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[720px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={`${th} w-80`}>Service</th><th className={`${th} w-44`}>Status</th><th className={th}>Detail</th></tr></thead>
      <tbody>{links.map(i => <tr key={i.id} className="border-t border-[var(--line)]"><td className="p-3">{i.name}</td><td className={`p-3 ${i.status === 'live' ? 'text-[var(--success,#067647)]' : i.status === 'sandbox' ? 'text-[var(--warning,#b54708)]' : 'text-[var(--muted,#667085)]'}`}>{INTEGRATION[i.status]}</td><td className="p-3">{i.detail}</td></tr>)}</tbody>
    </table></div>
  </main>
}
