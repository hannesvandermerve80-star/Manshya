import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { exportRange } from '@/lib/compliance-export'
import { FAILURE_LABELS, operationsSummary, type Cur } from '@/lib/operations-report'
import { loadOperations, OPS_REPORT_ROLES } from '@/lib/operations-report-server'
import { CHART, type GlCode } from '@/lib/gl'
import { formatLedgerAmount } from '@/lib/currency'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Operations dashboard', robots: { index: false, follow: false } }

type Money = Partial<Record<Cur, number>>
const fmt = (n: number, c: Cur) => formatLedgerAmount(n, c)
const both = (m: Money) => (['ZMW', 'ZAR'] as Cur[]).filter(c => m[c]).map(c => fmt(m[c]!, c)).join(' · ') || '—'

/** Bank-wide operations: customers, accounts, money in and out, loans, risk, failures, settlements, revenue. */
export default async function OperationsDashboard({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !(OPS_REPORT_ROLES as readonly string[]).includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Operations dashboard</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, finance, treasury, compliance or audit role.</p></main>
  }
  const sp = await searchParams
  const asked = exportRange(sp.from ?? null, sp.to ?? null)
  const tooLong = !!asked && asked.end.getTime() - asked.start.getTime() > 92 * 86_400_000
  const r = asked && !tooLong ? asked : exportRange(null, null)!
  const { input, truncated } = await loadOperations(payload, r.start, r.end)
  const s = operationsSummary(input)
  const days = Object.entries(s.volume).sort(([a], [b]) => a.localeCompare(b))
  const peak = Math.max(1, ...days.map(([, n]) => n))
  const card = (label: string, value: string, hint?: string, danger = false) => <div className="rounded-2xl border border-[var(--line)] p-4"><p className="text-xs uppercase tracking-wider text-[var(--muted)]">{label}</p><p className={`mt-1 text-xl font-semibold tabular-nums ${danger ? 'text-[var(--danger)]' : ''}`}>{value}</p>{hint && <p className="mt-1 text-xs text-[var(--muted)]">{hint}</p>}</div>
  const failedTotal = Object.values(s.failed).reduce((a, b) => a + b, 0)
  const qs = `from=${r.fromDay}&to=${r.toDay}`
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Operations dashboard</h1>
    <form className="mt-4 flex flex-wrap items-end gap-3 text-sm" method="get">
      <label className="flex flex-col">From<input className="rounded-lg border border-[var(--line)] px-2 py-1" type="date" name="from" defaultValue={r.fromDay} /></label>
      <label className="flex flex-col">To<input className="rounded-lg border border-[var(--line)] px-2 py-1" type="date" name="to" defaultValue={r.toDay} /></label>
      <button className="rounded-lg border border-[var(--line)] px-3 py-1 font-semibold" type="submit">Show</button>
      <a className="underline" href="/staff/reports/ledger">Ledger and reconciliation</a><a className="underline" href="/staff/reports/incidents">Security incidents</a>
    </form>
    {(tooLong || truncated) && <p className="mt-3 text-sm font-semibold text-[var(--danger)]">{tooLong ? 'Periods are limited to 92 days; showing the last 30 days.' : 'More records than one report reads: figures are incomplete. Choose a shorter period.'}</p>}
    <p className="mt-3 text-sm text-[var(--muted)]">{r.fromDay} to {r.toDay} (Lusaka). Balances and settlement positions are as at now.</p>

    <h2 className="mt-8 text-xl font-semibold">Customers and accounts</h2>
    <section className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card('New registrations', String(s.registrations.total), `Zambia ${s.registrations.ZM} · South Africa ${s.registrations.ZA}`)}
      {card('Active accounts (now)', String((s.accounts.active.ZMW ?? 0) + (s.accounts.active.ZAR ?? 0)), `Kwacha ${s.accounts.active.ZMW ?? 0} · Rand ${s.accounts.active.ZAR ?? 0}`)}
      {card('Kwacha balances (now)', fmt(s.balances.ZMW ?? 0, 'ZMW'), 'Customer accounts, excluding closed')}
      {card('Rand balances (now)', fmt(s.balances.ZAR ?? 0, 'ZAR'), 'Customer accounts, excluding closed')}
    </section>
    <p className="mt-2 text-xs text-[var(--muted)]">All accounts by status: {Object.entries(s.accounts.byStatus).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none'}</p>

    <h2 className="mt-8 text-xl font-semibold">Money in and out</h2>
    <section className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card('Deposits', both(s.deposits), `${(s.depositCount.ZMW ?? 0) + (s.depositCount.ZAR ?? 0)} deposits`)}
      {card('Withdrawals', both(s.withdrawals), `${(s.withdrawalCount.ZMW ?? 0) + (s.withdrawalCount.ZAR ?? 0)} withdrawals`)}
      {card('Transactions', String(s.transactions), 'All customer postings')}
      {card('Loan repayments', both(s.repayments))}
    </section>
    {days.length > 0 && <figure className="mt-4 rounded-2xl border border-[var(--line)] p-4">
      <figcaption className="text-sm font-semibold">Transactions per day</figcaption>
      <div className="mt-3 flex h-32 items-end gap-1" role="img" aria-label={`Transactions per day, highest ${peak}`}>
        {days.map(([d, n]) => <div key={d} className="flex-1 rounded-t bg-[var(--green,#087453)]" style={{ height: `${Math.max(3, (n / peak) * 100)}%` }} title={`${d}: ${n}`} />)}
      </div>
      <div className="mt-1 flex justify-between text-xs text-[var(--muted)]"><span>{days[0][0]}</span><span>highest {peak}</span><span>{days[days.length - 1][0]}</span></div>
    </figure>}

    <h2 className="mt-8 text-xl font-semibold">Loans</h2>
    <section className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card('Applications', String(s.loans.applied), Object.entries(s.loans.byStatus).map(([k, n]) => `${k} ${n}`).join(' · '))}
      {card('Paid out', fmt(s.loans.disbursedAmount, 'ZMW'), `${s.loans.disbursed} loans`)}
      {card('Outstanding (those paid out)', fmt(s.loans.outstanding, 'ZMW'))}
      {card('Repayments', both(s.repayments))}
    </section>

    <h2 className="mt-8 text-xl font-semibold">Risk and failures</h2>
    <section className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card('Suspicious payments flagged', String(s.suspicious.flagged), `${s.suspicious.open} open · ${s.suspicious.escalated} escalated · ${s.suspicious.highScore} scored 70+`, s.suspicious.open > 0)}
      {card('Failed transactions', String(failedTotal), undefined, failedTotal > 0)}
    </section>
    {failedTotal > 0 && <ul className="mt-2 text-sm">{Object.entries(s.failed).map(([k, n]) => <li key={k}>{FAILURE_LABELS[k] ?? k}: <b>{n}</b></li>)}</ul>}

    <h2 className="mt-8 text-xl font-semibold">Payment settlements</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[640px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className="p-3">Position (now)</th><th className="p-3 text-right">Kwacha</th><th className="p-3 text-right">Rand</th></tr></thead>
      <tbody>{([['Settlement bank account (1030)', 'bank'], ['Mobile money settlement (1040)', 'mobileMoney'], ['Card scheme settlement payable (2400)', 'cardScheme'], ['Suspense to clear (1900)', 'suspense']] as const).map(([label, k]) => <tr key={k} className="border-t border-[var(--line)]"><td className="p-3">{label}</td>
        {(['ZMW', 'ZAR'] as Cur[]).map(c => <td key={c} className="p-3 text-right tabular-nums">{fmt(s.settlementPositions.find(p => p.currency === c)![k], c)}</td>)}</tr>)}</tbody>
    </table></div>
    <p className="mt-2 text-xs text-[var(--muted)]">Payment gateway messages in the period: {Object.entries(s.settlements.byStatus).map(([k, v]) => `${k} ${v.count}`).join(' · ') || 'none'}</p>

    <h2 className="mt-8 text-xl font-semibold">Revenue and expenses</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[640px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className="p-3">General ledger account</th><th className="p-3 text-right">Kwacha</th><th className="p-3 text-right">Rand</th></tr></thead>
      <tbody>
        {[...new Set(s.pl.flatMap(p => [...Object.keys(p.revenueBy), ...Object.keys(p.expensesBy)]))].sort().map(code => <tr key={code} className="border-t border-[var(--line)]"><td className="p-3">{code} {CHART[code as GlCode]?.name ?? ''}</td>
          {s.pl.map(p => <td key={p.currency} className="p-3 text-right tabular-nums">{fmt(p.revenueBy[code] ?? p.expensesBy[code] ?? 0, p.currency)}</td>)}</tr>)}
        {(['Revenue', 'Expenses', 'Net'] as const).map(k => <tr key={k} className="border-t border-[var(--line)] font-semibold"><td className="p-3">{k}</td>{s.pl.map(p => <td key={p.currency} className="p-3 text-right tabular-nums">{fmt(k === 'Revenue' ? p.revenue : k === 'Expenses' ? p.expenses : p.net, p.currency)}</td>)}</tr>)}
      </tbody>
    </table></div>
    <p className="mt-2 text-xs text-[var(--muted)]">Movements on income (4xxx) and expense (5xxx) accounts in the period. Operating costs such as salaries and premises are not booked in this system yet.</p>

    <h2 className="mt-8 text-xl font-semibold">Export</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">Totals only, no customer details. Each export is recorded.
      {(['csv', 'xlsx', 'pdf'] as const).map(f => <a key={f} className="ml-2 underline" href={`/staff/reports/operations/export?format=${f}&${qs}`}>{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</a>)}</p>
  </main>
}
