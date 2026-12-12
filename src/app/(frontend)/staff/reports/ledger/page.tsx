import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatMoney } from '@/lib/money'
import { roleOf } from '@/collections/banking-access'
import { cassetteValueNgwee, reconcile, trialBalance } from '@/lib/gl'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'General ledger', robots: { index: false, follow: false } }

/** Trial balance and reconciliation of the general ledger against customer balances. Finance roles only. */
export default async function LedgerReport() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = user?.collection === 'admins' ? roleOf({ user }) : null
  if (role !== 'super-admin' && role !== 'operations' && role !== 'compliance') {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">General ledger</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, compliance or super-admin account, then open this page again.</p></main>
  }
  const [tb, rec, atms, pendingCash] = await Promise.all([
    trialBalance(payload), reconcile(payload),
    payload.find({ collection: 'atms', depth: 0, limit: 500, pagination: false, overrideAccess: true, sort: 'terminalId', select: { terminalId: true, displayName: true, status: true, cash: true } }),
    payload.count({ collection: 'atm-cash-events', overrideAccess: true, where: { status: { equals: 'pending' } } }),
  ])
  const lastCounts = await payload.find({ collection: 'atm-cash-events', depth: 0, limit: 500, pagination: false, overrideAccess: true, sort: '-decidedAt', select: { atm: true, decidedAt: true, differenceNgwee: true }, where: { and: [{ kind: { equals: 'count' } }, { status: { equals: 'approved' } }] } })
  const lastCount = new Map<string, { at?: string | null; diff: number }>()
  for (const c of lastCounts.docs) { const id = String(typeof c.atm === 'object' ? c.atm?.id : c.atm); if (!lastCount.has(id)) lastCount.set(id, { at: c.decidedAt, diff: c.differenceNgwee ?? 0 }) }
  const atmTotal = atms.docs.reduce((n, a) => n + cassetteValueNgwee(a.cash), 0)
  const gl1020 = tb.rows.find(r => r.code === '1020')?.balance ?? 0
  const used = tb.rows.filter(r => r.debits || r.credits)
  const groups: [string, string][] = [['asset', 'Assets'], ['liability', 'Liabilities'], ['equity', 'Equity'], ['income', 'Income'], ['expense', 'Expenses']]
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">General ledger</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Every posting writes a balanced double-entry journal in the same database transaction. Amounts in kwacha. <a className="underline" href="/staff/reports">Back to the operations summary</a></p>

    <h2 className="mt-10 text-xl font-semibold">Reconciliation</h2>
    <p className={`mt-2 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${rec.ok ? 'bg-[var(--mint)] text-[var(--green)]' : 'bg-[#fde8e8] text-[var(--danger)]'}`}>{rec.ok ? 'All checks pass' : 'Attention needed: a check failed'}</p>
    <ul className="mt-4 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
      {rec.checks.map(c => <li key={c.name} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"><span><b className={c.ok ? 'text-[var(--green)]' : 'text-[var(--danger)]'}>{c.ok ? 'PASS' : 'FAIL'}</b> {c.name}</span><span className="tabular-nums text-[var(--muted)]">expected {c.unit === 'count' ? c.expected : formatMoney(c.expected)} · found {c.unit === 'count' ? c.actual : formatMoney(c.actual)}</span></li>)}
    </ul>

    <h2 className="mt-10 text-xl font-semibold">ATM cash</h2>
    <p className="mt-2 text-sm text-[var(--muted)]">Notes in each terminal&apos;s cassettes against cash in ATMs (1020). Cash is loaded, unloaded and counted only through ATM cash events, each approved by a second person. {pendingCash.totalDocs > 0 && <b className="text-[var(--danger)]">{pendingCash.totalDocs} cash event{pendingCash.totalDocs === 1 ? '' : 's'} waiting for approval.</b>}</p>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-[var(--soft)]"><tr><th className="p-3">Terminal</th><th className="p-3">Status</th><th className="p-3 text-right">K20</th><th className="p-3 text-right">K50</th><th className="p-3 text-right">K100</th><th className="p-3 text-right">Value</th><th className="p-3">Last count</th></tr></thead>
        <tbody>
          {atms.docs.map(a => { const c = lastCount.get(String(a.id)); return <tr key={a.id} className="border-t border-[var(--line)]"><td className="p-3"><span className="font-mono">{a.terminalId}</span> <span className="text-[var(--muted)]">{a.displayName}</span></td><td className="p-3">{a.status}</td><td className="p-3 text-right tabular-nums">{a.cash?.notes20 ?? 0}</td><td className="p-3 text-right tabular-nums">{a.cash?.notes50 ?? 0}</td><td className="p-3 text-right tabular-nums">{a.cash?.notes100 ?? 0}</td><td className="p-3 text-right tabular-nums">{formatMoney(cassetteValueNgwee(a.cash))}</td><td className="p-3">{c?.at ? `${new Date(c.at).toLocaleDateString('en-ZM')}${c.diff ? `, ${c.diff < 0 ? 'short' : 'over'} ${formatMoney(Math.abs(c.diff))}` : ', balanced'}` : <span className="text-[var(--muted)]">Never counted</span>}</td></tr> })}
          <tr className="border-t-2 border-[var(--text)] font-semibold"><td className="p-3" colSpan={5}>All terminals / general ledger 1020</td><td className="p-3 text-right tabular-nums">{formatMoney(atmTotal)} / {formatMoney(gl1020)}</td><td className={`p-3 ${atmTotal === gl1020 ? 'text-[var(--green)]' : 'text-[var(--danger)]'}`}>{atmTotal === gl1020 ? 'Matches' : 'Does not match'}</td></tr>
        </tbody>
      </table>
    </div>
    {!atms.docs.length && <p className="mt-4 text-sm text-[var(--muted)]">No ATMs registered.</p>}

    <h2 className="mt-10 text-xl font-semibold">Trial balance</h2>
    <div className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-[var(--soft)]"><tr><th className="p-3">Code</th><th className="p-3">Account</th><th className="p-3 text-right">Debits</th><th className="p-3 text-right">Credits</th><th className="p-3 text-right">Balance</th></tr></thead>
        <tbody>
          {groups.map(([type, label]) => {
            const rows = used.filter(r => r.type === type)
            if (!rows.length) return null
            return [<tr key={type} className="border-t border-[var(--line)] bg-[var(--surface)]"><td colSpan={5} className="p-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{label}</td></tr>,
              ...rows.map(r => <tr key={r.code} className="border-t border-[var(--line)]"><td className="p-3 font-mono">{r.code}</td><td className="p-3">{r.name}</td><td className="p-3 text-right tabular-nums">{formatMoney(r.debits)}</td><td className="p-3 text-right tabular-nums">{formatMoney(r.credits)}</td><td className="p-3 text-right font-semibold tabular-nums">{formatMoney(r.balance)}</td></tr>)]
          })}
          <tr className="border-t-2 border-[var(--text)] font-semibold"><td className="p-3" colSpan={2}>Totals</td><td className="p-3 text-right tabular-nums">{formatMoney(tb.totalDebits)}</td><td className="p-3 text-right tabular-nums">{formatMoney(tb.totalCredits)}</td><td className="p-3" /></tr>
        </tbody>
      </table>
    </div>
    {!used.length && <p className="mt-4 text-sm text-[var(--muted)]">No journals yet.</p>}
    <p className="mt-6 text-xs text-[var(--muted)]">Migration suspense (1990) holds opening balances brought onto the ledger at cut-over; operations clears it against bank and cash records. Internal transfer clearing (1950) must always be zero. ATM cash differences (1960) holds count shortages (debit) and overages (credit) until operations investigates and clears them.</p>
  </main>
}
