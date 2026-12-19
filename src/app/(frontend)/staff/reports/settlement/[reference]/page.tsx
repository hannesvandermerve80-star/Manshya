import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { formatLedgerAmount, type LedgerCurrency } from '@/lib/currency'
import { lineLabel, RECON_ACCOUNTS } from '@/lib/settlement-recon'
import { findReconciliation, RECON_REPORT_ROLES } from '@/lib/settlement-recon-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Settlement reconciliation', robots: { index: false, follow: false } }
const when = (iso?: string | null) => (iso ? new Date(Date.parse(iso) + 2 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '')
const nameOf = (v: unknown) => (v && typeof v === 'object' ? String((v as { email?: string }).email ?? (v as { id: unknown }).id) : v ? String(v) : '')

/** One reconciliation: summary, matches, and what stays unmatched with its explanation. */
export default async function ReconciliationPage({ params }: { params: Promise<{ reference: string }> }) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !(RECON_REPORT_ROLES as readonly string[]).includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Settlement reconciliation</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a treasury, finance, operations, risk, audit, compliance or bank admin role.</p></main>
  }
  const { reference } = await params
  const x = await findReconciliation(payload, reference)
  if (!x) notFound()
  const c = x.currency, fmt = (n: number) => formatLedgerAmount(n, c as LedgerCurrency)
  const r = x.result, s = r?.summary, ex = x.explanations ?? {}
  const th = 'p-3', num = 'p-3 text-right tabular-nums'
  const card = (label: string, value: string, warn = false) => <div className={`rounded-2xl border p-4 ${warn ? 'border-[var(--danger,#b42318)]' : 'border-[var(--line,#ddd)]'}`}><p className="text-xs uppercase tracking-wider text-[var(--muted)]">{label}</p><p className={`mt-1 text-xl font-semibold tabular-nums ${warn ? 'text-[var(--danger,#b42318)]' : ''}`}>{value}</p></div>
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · SETTLEMENT RECONCILIATION</p>
    <h1 className="mt-2 text-3xl font-semibold">{x.reference}: {x.account} {RECON_ACCOUNTS[x.account].label} · {c}</h1>
    <p className="mt-2 text-sm">{x.counterparty}, statement {x.statementReference}, {x.periodFrom} to {x.periodTo}. Status <b>{x.status}</b>{x.status === 'approved' && !x.balanced ? ' with a difference' : ''}. Prepared by {nameOf(x.preparedBy)} on {when(x.createdAt)}{x.decidedAt ? `; decided by ${nameOf(x.decidedBy)} on ${when(x.decidedAt)}` : ''}{x.decisionNote ? ` (${x.decisionNote})` : ''}.</p>
    <p className="mt-2 text-sm text-[var(--muted)]">{x.status === 'open' && <><a className="underline" href={`/admin/collections/settlement-reconciliations/${x.id}`}>Work on it or decide it in the admin panel</a> · </>}Download: <a className="underline" href={`/staff/reports/settlement/${x.reference}/export?format=csv`}>CSV</a> · <a className="underline" href={`/staff/reports/settlement/${x.reference}/export?format=xlsx`}>Excel</a> · <a className="underline" href={`/staff/reports/settlement/${x.reference}/export?format=pdf`}>PDF</a> · <a className="underline" href="/staff/reports/settlement">All reconciliations</a></p>
    {r?.carriedFrom && <p className="mt-2 text-sm">Outstanding items carried forward from {r.carriedFrom} (lines numbered C1, C2…).</p>}

    {s && <div className="mt-6 grid gap-3 sm:grid-cols-3">
      {card('Statement closing', fmt(s.statementClosing))}{card('Our books at period end', fmt(s.ledgerClosing))}{card('Difference', fmt(s.difference))}
      {card('In our books, not on the statement', fmt(s.inTransit))}{card('On the statement, not in our books', fmt(s.notInLedger))}{card('Unexplained difference', fmt(s.unexplainedDifference), s.unexplainedDifference !== 0)}
    </div>}
    {x.differenceNote && <p className="mt-3 rounded-2xl border border-[var(--line)] p-4 text-sm"><b>Difference note:</b> {x.differenceNote}</p>}
    {s && s.unexplainedItems.length > 0 && <p className="mt-3 text-sm text-[var(--danger,#b42318)]">{s.unexplainedItems.length} unmatched line(s) or item(s) still need an explanation before approval.</p>}

    <h2 className="mt-8 text-xl font-semibold">On the statement, not in our books ({r?.unmatchedLines.length ?? 0})</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Line</th><th className={th}>Date</th><th className={th}>Reference</th><th className={th}>Description</th><th className={`${th} text-right`}>Amount</th><th className={th}>Explanation</th></tr></thead>
      <tbody>{(r?.unmatchedLines ?? []).map(l => <tr key={l.line} className="border-t border-[var(--line)]"><td className="p-3 font-mono">{lineLabel(l.line)}</td><td className="p-3 whitespace-nowrap tabular-nums">{l.date}</td><td className="p-3 whitespace-nowrap font-mono">{l.reference}</td><td className="p-3">{l.description}</td><td className={num}>{fmt(l.amount)}</td><td className="p-3">{ex[lineLabel(l.line)] ?? <span className="text-[var(--danger,#b42318)]">needs an explanation</span>}</td></tr>)}
        {!r?.unmatchedLines.length && <tr><td colSpan={6} className="p-6 text-center text-[var(--muted)]">Every statement line is matched.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-8 text-xl font-semibold">In our books, not on the statement ({r?.unmatchedItems.length ?? 0})</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Journal</th><th className={th}>Date</th><th className={th}>Narrative</th><th className={`${th} text-right`}>Amount</th><th className={th}>Explanation</th></tr></thead>
      <tbody>{(r?.unmatchedItems ?? []).map(i => <tr key={i.journalId} className="border-t border-[var(--line)]"><td className="p-3 font-mono">{i.journalReference}</td><td className="p-3 whitespace-nowrap tabular-nums">{i.date}</td><td className="p-3">{i.narrative}</td><td className={num}>{fmt(i.amount)}</td><td className="p-3">{ex[i.journalReference] ?? <span className="text-[var(--danger,#b42318)]">needs an explanation</span>}</td></tr>)}
        {!r?.unmatchedItems.length && <tr><td colSpan={5} className="p-6 text-center text-[var(--muted)]">Every ledger item is matched.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-8 text-xl font-semibold">Matched ({r?.matches.length ?? 0})</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[640px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Statement lines</th><th className={th}>Journals</th><th className={th}>How</th><th className={`${th} text-right`}>Amount</th></tr></thead>
      <tbody>{(r?.matches ?? []).map((m, i) => <tr key={i} className="border-t border-[var(--line)]"><td className="p-3 font-mono">{m.lines.map(lineLabel).join(', ')}</td><td className="p-3 font-mono">{m.journals.join(', ')}</td><td className="p-3">{m.rule === 'manual' ? 'by hand' : m.rule === 'reference' ? 'reference' : 'amount and date'}</td><td className={num}>{fmt(m.amount)}</td></tr>)}
        {!r?.matches.length && <tr><td colSpan={4} className="p-6 text-center text-[var(--muted)]">Nothing matched.</td></tr>}</tbody>
    </table></div>
  </main>
}
