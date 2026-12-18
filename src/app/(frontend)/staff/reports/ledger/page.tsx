import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatMoney } from '@/lib/money'
import { formatLedgerAmount, LEDGER_CURRENCY_INFO } from '@/lib/currency'
import { roleOf } from '@/collections/banking-access'
import { cassettesOf, cassetteValues } from '@/lib/atm'
import type { LedgerCurrency } from '@/lib/currency'
import { ledgerReport } from '@/lib/ledger'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'General ledger', robots: { index: false, follow: false } }

/** Trial balance and reconciliation of the general ledger against customer balances. Finance roles only. */
export default async function LedgerReport() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !['super-admin', 'operations', 'compliance', 'finance', 'treasury', 'audit'].includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">General ledger</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, compliance or super-admin account, then open this page again.</p></main>
  }
  // One snapshot: no posting can land between the reads, so both sides of every check are from the same moment.
  const { tb, tbZar, foreign, rec, atms, pendingCashEvents } = await ledgerReport(payload)
  // Notes in all cassettes against cash in ATMs (1020), per currency.
  const atmTotals: Partial<Record<LedgerCurrency, number>> = {}
  for (const a of atms) for (const [c, v] of Object.entries(cassetteValues(cassettesOf(a)))) atmTotals[c as LedgerCurrency] = (atmTotals[c as LedgerCurrency] ?? 0) + (v ?? 0)
  const books = [tb, tbZar, ...foreign]
  const gl1020 = (c: LedgerCurrency) => books.find(b => b.currency === c)?.rows.find(r => r.code === '1020')?.balance ?? 0
  const currenciesShown = [...new Set<LedgerCurrency>(['ZMW', ...(Object.keys(atmTotals) as LedgerCurrency[]), ...books.filter(b => gl1020(b.currency) !== 0).map(b => b.currency)])]
  const valuesText = (v: Partial<Record<LedgerCurrency, number>>) => Object.entries(v).filter(([, n]) => n).map(([c, n]) => formatLedgerAmount(n ?? 0, c as LedgerCurrency)).join(' · ') || '0'
  const groups: [string, string][] = [['asset', 'Assets'], ['liability', 'Liabilities'], ['equity', 'Equity'], ['income', 'Income'], ['expense', 'Expenses']]
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">General ledger</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Every posting writes a balanced double-entry journal in the same database transaction. Kwacha and rand are separate books: each balances and reconciles on its own. <a className="underline" href="/staff/reports">Back to the operations summary</a></p>

    <h2 className="mt-10 text-xl font-semibold">Reconciliation</h2>
    <p className={`mt-2 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${rec.ok ? 'bg-[var(--mint)] text-[var(--green)]' : 'bg-[#fde8e8] text-[var(--danger)]'}`}>{rec.ok ? 'All checks pass' : 'Attention needed: a check failed'}</p>
    <ul className="mt-4 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
      {rec.checks.map(c => <li key={c.name} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"><span><b className={c.ok ? 'text-[var(--green)]' : 'text-[var(--danger)]'}>{c.ok ? 'PASS' : 'FAIL'}</b> {c.name}</span><span className="tabular-nums text-[var(--muted)]">expected {c.unit === 'count' ? c.expected : formatLedgerAmount(c.expected, c.currency ?? 'ZMW')} · found {c.unit === 'count' ? c.actual : formatLedgerAmount(c.actual, c.currency ?? 'ZMW')}</span></li>)}
    </ul>

    <h2 className="mt-10 text-xl font-semibold">ATM cash</h2>
    <p className="mt-2 text-sm text-[var(--muted)]">Notes in each terminal&apos;s cassettes against cash in ATMs (1020). Cash is loaded, unloaded and counted only through ATM cash events, each approved by a second person. {pendingCashEvents > 0 && <b className="text-[var(--danger)]">{pendingCashEvents} cash event{pendingCashEvents === 1 ? '' : 's'} waiting for approval.</b>}</p>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-[var(--soft)]"><tr><th className="p-3">Terminal</th><th className="p-3">Status</th><th className="p-3">Cassettes (position currency note × notes)</th><th className="p-3 text-right">Value</th><th className="p-3">Last count</th></tr></thead>
        <tbody>
          {atms.map(a => { const c = a.lastCount; return <tr key={a.id} className="border-t border-[var(--line)]"><td className="p-3"><span className="font-mono">{a.terminalId}</span> <span className="text-[var(--muted)]">{a.displayName}</span></td><td className="p-3">{a.status}</td><td className="p-3 text-xs tabular-nums">{cassettesOf(a).map(k => `${k.position} ${k.currency} ${k.denomination}×${k.notes}`).join(' · ') || '—'}</td><td className="p-3 text-right tabular-nums">{valuesText(cassetteValues(cassettesOf(a)))}</td><td className="p-3">{c?.at ? `${new Date(c.at).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka' })}${c.difference ? `, ${c.difference < 0 ? 'short' : 'over'} ${formatMoney(Math.abs(c.difference))}` : ', balanced'}` : <span className="text-[var(--muted)]">Never counted</span>}</td></tr> })}
          {currenciesShown.map(c => { const notes = atmTotals[c] ?? 0, gl = gl1020(c); return <tr key={c} className="border-t-2 border-[var(--text)] font-semibold"><td className="p-3" colSpan={3}>All terminals / general ledger 1020 · {c}</td><td className="p-3 text-right tabular-nums">{formatLedgerAmount(notes, c)} / {formatLedgerAmount(gl, c)}</td><td className={`p-3 ${notes === gl ? 'text-[var(--green)]' : 'text-[var(--danger)]'}`}>{notes === gl ? 'Matches' : 'Does not match'}</td></tr> })}
        </tbody>
      </table>
    </div>
    {!atms.length && <p className="mt-4 text-sm text-[var(--muted)]">No ATMs registered.</p>}

    {[tb, tbZar, ...foreign.filter(b => b.rows.some(r => r.debits || r.credits))].map(book => <TrialBalance key={book.currency} book={book} groups={groups} />)}
    <p className="mt-6 text-xs text-[var(--muted)]">Migration suspense (1990) holds opening balances brought onto the ledger at cut-over; operations clears it against bank and cash records. Internal transfer clearing (1950) must always be zero. ATM cash differences (1960) holds count shortages (debit) and overages (credit) until operations investigates and clears them.</p>
  </main>
}

function TrialBalance({ book, groups }: { book: Awaited<ReturnType<typeof ledgerReport>>['tb']; groups: [string, string][] }) {
  const used = book.rows.filter(r => r.debits || r.credits)
  return <>
    <h2 className="mt-10 text-xl font-semibold">Trial balance · {LEDGER_CURRENCY_INFO[book.currency].name} ({book.currency})</h2>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-[var(--soft)]"><tr><th className="p-3">Code</th><th className="p-3">Account</th><th className="p-3 text-right">Debits</th><th className="p-3 text-right">Credits</th><th className="p-3 text-right">Balance</th></tr></thead>
        <tbody>
          {groups.map(([type, label]) => {
            const rows = used.filter(r => r.type === type)
            if (!rows.length) return null
            return [<tr key={type} className="border-t border-[var(--line)] bg-[var(--surface)]"><td colSpan={5} className="p-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{label}</td></tr>,
              ...rows.map(r => <tr key={r.code} className="border-t border-[var(--line)]"><td className="p-3 font-mono">{r.code}</td><td className="p-3">{r.name}</td><td className="p-3 text-right tabular-nums">{formatLedgerAmount(r.debits, book.currency)}</td><td className="p-3 text-right tabular-nums">{formatLedgerAmount(r.credits, book.currency)}</td><td className="p-3 text-right font-semibold tabular-nums">{formatLedgerAmount(r.balance, book.currency)}</td></tr>)]
          })}
          <tr className="border-t-2 border-[var(--text)] font-semibold"><td className="p-3" colSpan={2}>Totals</td><td className="p-3 text-right tabular-nums">{formatLedgerAmount(book.totalDebits, book.currency)}</td><td className="p-3 text-right tabular-nums">{formatLedgerAmount(book.totalCredits, book.currency)}</td><td className="p-3" /></tr>
        </tbody>
      </table>
    </div>
    {!used.length && <p className="mt-4 text-sm text-[var(--muted)]">No journals yet.</p>}
  </>
}
