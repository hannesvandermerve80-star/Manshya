import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { formatLedgerAmount, type LedgerCurrency } from '@/lib/currency'
import { RECON_ACCOUNTS } from '@/lib/settlement-recon'
import { RECON_REPORT_ROLES, reconOverview } from '@/lib/settlement-recon-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Settlement reconciliation', robots: { index: false, follow: false } }
const fmt = (n: number, c: string) => formatLedgerAmount(n, c as LedgerCurrency)
const STATUS: Record<string, string> = { open: 'open', approved: 'approved', rejected: 'rejected' }

/** Settlement reconciliation: each settlement account against its statements, and the reconciliations themselves. */
export default async function SettlementPage() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !(RECON_REPORT_ROLES as readonly string[]).includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Settlement reconciliation</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a treasury, finance, operations, risk, audit, compliance or bank admin role.</p></main>
  }
  const o = await reconOverview(payload)
  const th = 'p-3', num = 'p-3 text-right tabular-nums'
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Settlement reconciliation</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Statements from the settlement bank, mobile money operators and the card scheme, matched against the ledger. A reconciliation never posts: differences are corrected with an adjustment or a treasury transfer. {['treasury', 'finance', 'super-admin'].includes(role) && <><a className="underline" href="/admin/collections/settlement-reconciliations/create">Record a statement</a> · </>}<a className="underline" href="/staff/reports/treasury">Treasury</a></p>

    <h2 className="mt-8 text-xl font-semibold">Accounts</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">An account is overdue when its last approved reconciliation ended more than {o.overdueDays} days ago, or it has never been reconciled.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{o.accounts.map(a => <div key={`${a.account}-${a.currency}`} className={`rounded-2xl border p-4 ${a.overdue ? 'border-[var(--danger,#b42318)]' : 'border-[var(--line,#ddd)]'}`}>
      <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{a.account} {RECON_ACCOUNTS[a.account].label} · {a.currency}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{fmt(a.balance, a.currency)}</p>
      <p className="mt-1 text-sm">{a.last ? <>Reconciled to {a.last.periodTo} (<a className="underline" href={`/staff/reports/settlement/${a.last.reference}`}>{a.last.reference}</a>{a.last.balanced ? '' : ', approved with a difference'}), {a.daysSince} days ago.</> : 'Never reconciled.'}{a.overdue && <b className="text-[var(--danger,#b42318)]"> Overdue.</b>}{a.open ? ` ${a.open} open.` : ''}</p>
    </div>)}</div>

    <h2 className="mt-8 text-xl font-semibold">Reconciliations</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[860px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Reference</th><th className={th}>Account</th><th className={th}>Statement</th><th className={th}>Period</th><th className={`${th} text-right`}>Matched</th><th className={`${th} text-right`}>Unmatched</th><th className={`${th} text-right`}>Unexplained difference</th><th className={th}>Status</th></tr></thead>
      <tbody>{o.recent.map(x => { const s = x.result?.summary; return <tr key={String(x.id)} className="border-t border-[var(--line)]">
        <td className="p-3"><a className="font-mono underline" href={`/staff/reports/settlement/${x.reference}`}>{x.reference}</a></td>
        <td className="p-3">{x.account} · {x.currency}</td><td className="p-3">{x.counterparty} {x.statementReference}</td><td className="p-3 tabular-nums">{x.periodFrom} to {x.periodTo}</td>
        <td className={num}>{s?.matched ?? 0}</td><td className={num}>{(x.result?.unmatchedLines.length ?? 0) + (x.result?.unmatchedItems.length ?? 0)}</td>
        <td className={`${num} ${s && s.unexplainedDifference !== 0 ? 'font-semibold text-[var(--danger,#b42318)]' : ''}`}>{s ? fmt(s.unexplainedDifference, x.currency) : '—'}</td>
        <td className="p-3">{STATUS[x.status] ?? x.status}</td></tr> })}
        {!o.recent.length && <tr><td colSpan={8} className="p-6 text-center text-[var(--muted)]">No statements recorded yet.</td></tr>}</tbody>
    </table></div>
  </main>
}
