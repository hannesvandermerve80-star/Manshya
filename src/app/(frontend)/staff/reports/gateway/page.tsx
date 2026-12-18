import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatMoney } from '@/lib/money'
import { roleOf } from '@/collections/banking-access'
import { gatewayReport } from '@/lib/payment-gateway'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Payment gateway', robots: { index: false, follow: false } }

/** EFT and mobile-money reconciliation for the last 30 days: provider messages against the ledger. Finance roles only. */
export default async function GatewayReport() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (role !== 'super-admin' && role !== 'operations' && role !== 'compliance') {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Payment gateway</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, compliance or super-admin account, then open this page again.</p></main>
  }
  const reports = await gatewayReport(payload, new Date(Date.now() - 30 * 86_400_000))
  const allOk = reports.every(r => r.checks.every(c => c.ok))
  const row = (label: string, v: { count: number; total: number }) => <li className="flex justify-between gap-4 px-5 py-3 text-sm"><span>{label}</span><span className="tabular-nums text-[var(--muted)]">{v.count} · {formatMoney(v.total)}</span></li>
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Payment gateway</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">EFT and mobile-money messages from payment providers over the last 30 days, checked against the ledger. Money with no matching account is held in suspense (1900) for operations to allocate or return. <a className="underline" href="/staff/reports">Back to the operations summary</a></p>
    <p className={`mt-6 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${allOk ? 'bg-[var(--mint)] text-[var(--green)]' : 'bg-[#fde8e8] text-[var(--danger)]'}`}>{allOk ? 'All checks pass' : 'Attention needed: a check failed'}</p>
    {reports.map(r => <section key={r.rail} className="mt-10">
      <h2 className="text-xl font-semibold">{r.rail === 'eft' ? 'EFT (settlement bank, 1030)' : 'Mobile money (1040)'}</h2>
      <ul className="mt-4 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
        {row('Money received and credited', r.creditsPosted)}
        {row('Money received with no matching account (in suspense)', r.creditsUnmatched)}
        {row('Payouts released by staff', r.payoutsReleased)}
        {row('Payouts settled', r.payoutsSettled)}
        {row('Payouts returned (customer credited back)', r.payoutsReturned)}
      </ul>
      <ul className="mt-4 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
        {r.checks.map(c => <li key={c.name} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span><b className={c.ok ? 'text-[var(--green)]' : 'text-[var(--danger)]'}>{c.ok ? 'PASS' : 'FAIL'}</b> {c.name}</span><span className="text-[var(--muted)]">{c.detail}</span></li>)}
      </ul>
      {r.awaitingResult.length > 0 && <div className="mt-4 rounded-2xl border border-[var(--line)] px-5 py-4 text-sm">
        <b>Released more than two days ago with no provider result ({r.awaitingResult.length}):</b>
        <ul className="mt-2 space-y-1 text-[var(--muted)]">{r.awaitingResult.slice(0, 50).map(p => <li key={p.reference}>{p.reference} · {formatMoney(p.amount)} · {new Date(p.paidAt).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka' })}</li>)}</ul>
      </div>}
    </section>)}
  </main>
}
