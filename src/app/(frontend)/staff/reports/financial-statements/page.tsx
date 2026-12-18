import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatMoney } from '@/lib/money'
import { roleOf } from '@/collections/banking-access'
import { CURRENCY_INFO, currencies, currencyOf } from '@/lib/currency'
import { dayStart, financialStatements, type StatementRow } from '@/lib/financial-statements'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Financial statements', robots: { index: false, follow: false } }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const today = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10)
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Balance sheet and income statement per currency, from the general ledger. Finance roles only. */
export default async function FinancialStatements({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !['super-admin', 'finance', 'operations', 'compliance', 'treasury', 'audit'].includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Financial statements</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a finance, operations, compliance, treasury or audit role.</p></main>
  }
  const q = await searchParams
  const pick = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '')
  const currency = currencyOf(pick('currency'))
  const toDay = DAY.test(pick('to')) ? pick('to') : today()
  const fromDay = DAY.test(pick('from')) && pick('from') <= toDay ? pick('from') : `${toDay.slice(0, 4)}-01-01`
  // The period runs from the start of `from` to the end of `to` (Lusaka / Johannesburg time).
  const s = await financialStatements(payload, currency, dayStart(fromDay), dayStart(nextDay(toDay)))
  const m = (n: number) => formatMoney(n, currency)
  const Section = ({ title, rows, total, totalLabel }: { title: string; rows: StatementRow[]; total: number; totalLabel: string }) => <>
    <tr className="border-t border-[var(--line)] bg-[var(--surface)]"><td colSpan={3} className="p-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{title}</td></tr>
    {rows.map(r => <tr key={r.code} className="border-t border-[var(--line)]"><td className="p-3 font-mono">{r.code}</td><td className="p-3">{r.name}</td><td className="p-3 text-right tabular-nums">{m(r.amount)}</td></tr>)}
    {!rows.length && <tr className="border-t border-[var(--line)]"><td colSpan={3} className="p-3 text-[var(--muted)]">None</td></tr>}
    <tr className="border-t border-[var(--text)] font-semibold"><td className="p-3" colSpan={2}>{totalLabel}</td><td className="p-3 text-right tabular-nums">{m(total)}</td></tr>
  </>
  const table = 'w-full min-w-[560px] text-left text-sm'
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Financial statements</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">From the general ledger, {CURRENCY_INFO[currency].name}. Each currency is a separate book. Management accounts, not audited. <a className="underline" href="/staff/reports/ledger">Trial balance and reconciliation</a></p>
    <form className="mt-6 flex flex-wrap items-end gap-3 text-sm" method="get">
      <label className="flex flex-col gap-1">Currency<select name="currency" defaultValue={currency} className="field">{currencies.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
      <label className="flex flex-col gap-1">From<input type="date" name="from" defaultValue={fromDay} className="field" /></label>
      <label className="flex flex-col gap-1">To<input type="date" name="to" defaultValue={toDay} className="field" /></label>
      <button className="rounded-full bg-[var(--text)] px-5 py-2 font-semibold text-white">Show</button>
    </form>

    <h2 className="mt-10 text-xl font-semibold">Income statement · {fromDay} to {toDay}</h2>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className={table}><tbody>
      <Section title="Income" rows={s.income} total={s.totalIncome} totalLabel="Total income" />
      <Section title="Expenses" rows={s.expenses} total={s.totalExpenses} totalLabel="Total expenses" />
      <tr className="border-t-2 border-[var(--text)] font-semibold"><td className="p-3" colSpan={2}>Net income</td><td className="p-3 text-right tabular-nums">{m(s.netIncome)}</td></tr>
    </tbody></table></div>

    <h2 className="mt-10 text-xl font-semibold">Balance sheet · end of {toDay}</h2>
    <p className={`mt-2 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${s.balanced ? 'bg-[var(--mint)] text-[var(--green)]' : 'bg-[#fde8e8] text-[var(--danger)]'}`}>{s.balanced ? 'Assets equal liabilities, equity and current earnings' : 'Does not balance: treat as an incident'}</p>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className={table}><tbody>
      <Section title="Assets" rows={s.assets} total={s.totalAssets} totalLabel="Total assets" />
      <Section title="Liabilities" rows={s.liabilities} total={s.totalLiabilities} totalLabel="Total liabilities" />
      <Section title="Equity" rows={s.equity} total={s.totalEquity} totalLabel="Total equity" />
      <tr className="border-t border-[var(--line)]"><td className="p-3" colSpan={2}>Current earnings (income less expenses, not yet closed to equity)</td><td className="p-3 text-right tabular-nums">{m(s.currentEarnings)}</td></tr>
      <tr className="border-t-2 border-[var(--text)] font-semibold"><td className="p-3" colSpan={2}>Liabilities, equity and current earnings</td><td className="p-3 text-right tabular-nums">{m(s.totalLiabilities + s.totalEquity + s.currentEarnings)}</td></tr>
    </tbody></table></div>
    <p className="mt-6 text-xs text-[var(--muted)]">Suspense (1900) and migration suspense (1990) are assets awaiting allocation. Foreign exchange position (1970) is the bank&apos;s open position in this currency. The chart has no equity accounts yet: share capital is recorded when it is paid in.</p>
  </main>
}
