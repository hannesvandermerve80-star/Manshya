import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatMoney } from '@/lib/money'
import { roleOf } from '@/collections/banking-access'
import { mayOpen } from '@/lib/staff-access'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Staff reports', robots: { index: false, follow: false } }

/** Staff-only operations summary. Sign in at /admin first, then open /staff/reports. */
export default async function Reports() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!mayOpen('reports', role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Staff reports</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a staff account that can view reports, then return to this page.</p></main>
  }
  const count = (collection: 'accounts' | 'withdrawal-requests' | 'bill-payments' | 'cards' | 'risk-flags' | 'applications' | 'support-requests' | 'commitment-fees', where: object) => payload.count({ collection, where: where as never, overrideAccess: true }).then(r => r.totalDocs)
  const startOfDay = new Date(); startOfDay.setUTCHours(-2, 0, 0, 0); if (startOfDay.getTime() > Date.now()) startOfDay.setUTCDate(startOfDay.getUTCDate() - 1)
  const [accounts, today, pending] = await Promise.all([
    payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, limit: 5000, pagination: false }),
    payload.find({ collection: 'transactions', overrideAccess: true, depth: 0, limit: 5000, pagination: false, where: { createdAt: { greater_than_equal: startOfDay.toISOString() } } }),
    Promise.all([count('applications', { status: { in: ['submitted', 'in-review'] } }), count('withdrawal-requests', { status: { in: ['pending', 'approved'] } }), count('bill-payments', { status: { in: ['pending', 'approved'] } }), count('cards', { status: { equals: 'requested' } }), count('risk-flags', { status: { equals: 'open' } }), count('support-requests', { status: { equals: 'new' } })]),
  ])
  const fees = await payload.find({ collection: 'commitment-fees', overrideAccess: true, depth: 0, limit: 5000, pagination: false })
  const feeTotal = fees.docs.reduce((n, f) => n + (f.amount ?? 0), 0)
  const everyday = accounts.docs.filter(a => a.type !== 'Savings')
  const founding: [string, string][] = [['Accounts registered', String(everyday.length)], ['Approved', String(everyday.filter(a => a.status === 'approved' || a.status === 'active').length)], ['Accepted the non-refundable terms', String(everyday.filter(a => a.commitmentAcceptedAt).length)], ['Commitment fees received', `${fees.totalDocs} (${formatMoney(feeTotal)})`]]
  const byStatus: Record<string, number> = {}; let held = 0
  for (const a of accounts.docs) { byStatus[a.status ?? 'unknown'] = (byStatus[a.status ?? 'unknown'] ?? 0) + 1; if (a.status === 'active' || a.status === 'frozen') held += a.balance ?? 0 }
  const sum = (types: string[]) => today.docs.filter(t => types.includes(t.type)).reduce((n, t) => n + t.amount, 0)
  const countOf = (types: string[]) => today.docs.filter(t => types.includes(t.type)).length
  const cards: [string, string][] = [['Deposits today', `${formatMoney(sum(['deposit']))} (${countOf(['deposit'])})`], ['Withdrawals paid today', `${formatMoney(sum(['withdrawal']))} (${countOf(['withdrawal'])})`], ['Transfers between customers today', `${formatMoney(sum(['transfer-out']))} (${countOf(['transfer-out'])})`], ['Bill payments today', `${formatMoney(sum(['payment']))} (${countOf(['payment'])})`], ['Fees charged today', formatMoney(sum(['fee']))], ['Customer money held', formatMoney(held)]]
  const queue: [string, number][] = [['Applications to review', pending[0]], ['Withdrawals to pay', pending[1]], ['Bill payments to make', pending[2]], ['Card requests', pending[3]], ['Open risk flags', pending[4]], ['New support requests', pending[5]]]
  const today10 = new Date().toISOString().slice(0, 10)
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p><h1 className="mt-2 text-4xl font-semibold">Operations summary</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Live figures from the ledger. Times are Africa/Lusaka.</p>
    <h2 className="mt-10 text-xl font-semibold">Waiting for staff</h2>
    <div className="mt-4 grid gap-4 sm:grid-cols-3">{queue.map(([k, v]) => <div key={k} className="rounded-2xl border border-[var(--line)] p-5"><p className="text-3xl font-semibold">{v}</p><p className="mt-1 text-sm text-[var(--muted)]">{k}</p></div>)}</div>
    <h2 className="mt-10 text-xl font-semibold">Today</h2>
    <div className="mt-4 grid gap-4 sm:grid-cols-3">{cards.map(([k, v]) => <div key={k} className="rounded-2xl border border-[var(--line)] p-5"><p className="text-xl font-semibold">{v}</p><p className="mt-1 text-sm text-[var(--muted)]">{k}</p></div>)}</div>
    <h2 className="mt-10 text-xl font-semibold">Founding members (pre-licence)</h2>
    <p className="mt-2 text-sm text-[var(--muted)]">Commitment fees are non-refundable and are not deposits. They are not part of any account balance or the ledger.</p>
    <div className="mt-4 grid gap-4 sm:grid-cols-4">{founding.map(([k, v]) => <div key={k} className="rounded-2xl border border-[var(--line)] p-5"><p className="text-xl font-semibold">{v}</p><p className="mt-1 text-sm text-[var(--muted)]">{k}</p></div>)}</div>
    <h2 className="mt-10 text-xl font-semibold">Accounts by status</h2>
    <ul className="mt-4 grid gap-2 sm:grid-cols-3">{Object.entries(byStatus).map(([k, v]) => <li key={k} className="rounded-xl border border-[var(--line)] px-4 py-3 text-sm"><b>{v}</b> {k}</li>)}{!accounts.docs.length && <li className="text-sm text-[var(--muted)]">No accounts yet.</li>}</ul>
    {mayOpen('ledger', role) && <p className="mt-10 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>General ledger:</b> trial balance and reconciliation against customer balances. <a className="font-semibold underline" href="/staff/reports/ledger">Open the general ledger</a></p>}
    {mayOpen('operations', role) && <p className="mt-4 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>Operations dashboard:</b> registrations, accounts, deposits and withdrawals, kwacha and rand balances, loans, suspicious and failed transactions, settlements, revenue and expenses. <a className="font-semibold underline" href="/staff/reports/operations">Open the dashboard</a></p>}
    {mayOpen('treasury', role) && <p className="mt-4 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>Treasury:</b> liquidity in kwacha and rand, foreign currency exposure, banknotes held, treasury transfers, cash flow, exchange rate history and the liquidity report. <a className="font-semibold underline" href="/staff/reports/treasury">Open treasury</a></p>}
    {mayOpen('settlement', role) && <p className="mt-4 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>Settlement reconciliation:</b> settlement bank, mobile money and card scheme statements matched against the ledger, with what is overdue and what is unexplained. <a className="font-semibold underline" href="/staff/reports/settlement">Open reconciliations</a></p>}
    {mayOpen('readiness', role) && <p className="mt-4 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>Production readiness:</b> settings, ledger, security, backups and integrations checked by the running bank, with what is live, sandbox only or waiting on a provider. <a className="font-semibold underline" href="/staff/reports/readiness">Open readiness</a></p>}
    {mayOpen('incidents', role) && <p className="mt-4 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>Security incidents:</b> open incidents, reports due to regulators and the police, and exports. <a className="font-semibold underline" href="/staff/reports/incidents">Open the register</a></p>}
    {mayOpen('atmGlobal', role) && <p className="mt-4 rounded-2xl border border-[var(--line)] p-5 text-sm"><b>ATM network:</b> today&apos;s monitoring, the global network by country and city, cash forecast, fees and FX revenue, with CSV, Excel and PDF exports. <a className="font-semibold underline" href="/staff/reports/atm">Monitoring</a> · <a className="font-semibold underline" href="/staff/reports/atm/global">Global network</a></p>}
    <h2 className="mt-10 text-xl font-semibold">Download</h2>
    <p className="mt-2 text-sm text-[var(--muted)]">All ledger entries in a date range, as CSV.</p>
    <form action="/staff/reports/transactions" className="mt-4 flex flex-wrap items-end gap-4"><label className="text-sm">From<input name="from" type="date" defaultValue={today10} className="field mt-1" /></label><label className="text-sm">To<input name="to" type="date" defaultValue={today10} className="field mt-1" /></label><button className="min-h-12 rounded-xl bg-[#14C38E] px-5 text-sm font-semibold text-[#0B1F3A]">Download CSV</button></form>
  </main>
}
