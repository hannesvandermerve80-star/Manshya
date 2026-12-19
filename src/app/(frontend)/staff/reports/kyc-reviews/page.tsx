import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { mayOpen } from '@/lib/staff-access'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'KYC reviews due', robots: { index: false, follow: false } }

/** Customers whose periodic KYC review is overdue or due in the next 30 days, highest risk first. Compliance and audit. */
export default async function KycReviewsDue() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!mayOpen('kycReviews', role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">KYC reviews due</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a compliance or audit role.</p></main>
  }
  const today = new Date().toISOString().slice(0, 10)
  const horizon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
  const due = await payload.find({ collection: 'users', depth: 0, limit: 500, overrideAccess: true, sort: 'kycReviewDue', select: { name: true, riskRating: true, kycReviewDue: true, kycReviewedAt: true, jurisdiction: true }, where: { kycReviewDue: { less_than_equal: `${horizon}T23:59:59.999Z` } } })
  const order = { high: 0, medium: 1, low: 2 } as Record<string, number>
  const rows = [...due.docs].sort((a, b) => (order[a.riskRating ?? 'low'] - order[b.riskRating ?? 'low']) || String(a.kycReviewDue).localeCompare(String(b.kycReviewDue)))
  const overdue = rows.filter(r => String(r.kycReviewDue).slice(0, 10) < today).length
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">KYC reviews due</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">{overdue} overdue · {rows.length - overdue} due in the next 30 days. Record each review in <a className="underline" href="/admin/collections/kyc-reviews/create">Compliance &gt; KYC reviews</a>.</p>
    <div className="mt-6 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[640px] text-left text-sm">
      <thead className="bg-[var(--surface)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className="p-3">Customer</th><th className="p-3">Country</th><th className="p-3">Risk</th><th className="p-3">Due</th><th className="p-3">Last reviewed</th></tr></thead>
      <tbody>{rows.map(r => { const late = String(r.kycReviewDue).slice(0, 10) < today; return <tr key={r.id} className="border-t border-[var(--line)]">
        <td className="p-3"><a className="underline" href={`/admin/collections/users/${r.id}`}>{r.name}</a></td>
        <td className="p-3">{r.jurisdiction === 'ZA' ? 'South Africa' : 'Zambia'}</td>
        <td className="p-3 capitalize">{r.riskRating ?? 'low'}</td>
        <td className={`p-3 ${late ? 'font-semibold text-[var(--danger)]' : ''}`}>{String(r.kycReviewDue).slice(0, 10)}{late ? ' · overdue' : ''}</td>
        <td className="p-3">{r.kycReviewedAt ? String(r.kycReviewedAt).slice(0, 10) : 'At onboarding'}</td>
      </tr> })}
      {!rows.length && <tr><td colSpan={5} className="p-6 text-center text-[var(--muted)]">No reviews due in the next 30 days.</td></tr>}</tbody>
    </table></div>
  </main>
}
