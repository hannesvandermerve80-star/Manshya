import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { kycLevels, kycLimits } from '@/lib/compliance'
import { formatMoney } from '@/lib/money'
import { mayOpen } from '@/lib/staff-access'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Compliance', robots: { index: false, follow: false } }

/** Compliance overview: open matches and flags, KYC levels and their limits, and the audit export. Compliance and super-admins only. */
export default async function ComplianceReport() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!mayOpen('compliance', role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Compliance</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a compliance or super-admin account, then open this page again.</p></main>
  }
  // On behalf of the signed-in officer: collection access applies as well as the role check above.
  const count = (collection: 'screening-hits' | 'risk-flags' | 'users', where: object) => payload.count({ collection, user, overrideAccess: false, where: where as never }).then(r => r.totalDocs)
  const [openHits, openFlags, structuring, ...levels] = await Promise.all([
    count('screening-hits', { status: { equals: 'open' } }), count('risk-flags', { status: { equals: 'open' } }), count('risk-flags', { and: [{ status: { equals: 'open' } }, { rule: { equals: 'structuring' } }] }),
    ...kycLevels.map(l => count('users', { kycLevel: { equals: l } })),
  ])
  const log = await payload.find({ collection: 'compliance-log', user, overrideAccess: false, depth: 0, limit: 20, sort: '-createdAt' })
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Compliance</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Customers with an open sanctions match cannot move money out until the match is decided. <a className="underline" href="/staff/reports">Back to the operations summary</a></p>
    <ul className="mt-8 grid gap-4 sm:grid-cols-3">
      <li className="rounded-2xl border border-[var(--line)] p-5"><p className="text-sm text-[var(--muted)]">Open sanctions matches</p><p className={`mt-1 text-3xl font-semibold ${openHits ? 'text-[var(--danger)]' : ''}`}>{openHits}</p><a className="text-sm underline" href="/admin/collections/screening-hits">Review</a></li>
      <li className="rounded-2xl border border-[var(--line)] p-5"><p className="text-sm text-[var(--muted)]">Open monitoring flags</p><p className="mt-1 text-3xl font-semibold">{openFlags}</p><p className="text-sm text-[var(--muted)]">{structuring} for structuring · <a className="underline" href="/admin/collections/risk-flags">Review</a></p></li>
      <li className="rounded-2xl border border-[var(--line)] p-5"><p className="text-sm text-[var(--muted)]">Audit export (CSV)</p><a className="mt-2 inline-block rounded-full bg-[var(--green)] px-4 py-2 text-sm font-semibold text-white" href="/staff/reports/compliance/export">Last 30 days</a><p className="mt-2 text-xs text-[var(--muted)]">Other ranges: add ?from=YYYY-MM-DD&amp;to=YYYY-MM-DD</p></li>
    </ul>
    <h2 className="mt-10 text-xl font-semibold">KYC levels</h2>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]">
      <table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="border-b border-[var(--line)]"><th className="px-5 py-3">Level</th><th className="px-5 py-3">Customers</th><th className="px-5 py-3">Per payment</th><th className="px-5 py-3">Per day (money out)</th></tr></thead>
        <tbody>{kycLevels.map((l, i) => <tr key={l} className="border-b border-[var(--line)] last:border-0"><td className="px-5 py-3 capitalize">{l}</td><td className="px-5 py-3 tabular-nums">{levels[i]}</td><td className="px-5 py-3 tabular-nums">{formatMoney(kycLimits(l).perTransaction)}</td><td className="px-5 py-3 tabular-nums">{formatMoney(kycLimits(l).daily)}</td></tr>)}</tbody>
      </table>
    </div>
    <h2 className="mt-10 text-xl font-semibold">Recent compliance events</h2>
    <ul className="mt-4 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
      {log.docs.length === 0 && <li className="px-5 py-3 text-sm text-[var(--muted)]">Nothing recorded yet.</li>}
      {log.docs.map(e => <li key={e.id} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span>{e.detail}</span><span className="text-[var(--muted)]">{new Date(e.createdAt).toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka' })}</span></li>)}
    </ul>
  </main>
}
