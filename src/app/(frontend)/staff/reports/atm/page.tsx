import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatMoney } from '@/lib/money'
import { roleOf } from '@/collections/banking-access'
import { startOfLusakaDay } from '@/lib/atm'
import { formatLedgerAmount, type LedgerCurrency } from '@/lib/currency'
import { attention, summarise, type MonTx } from '@/lib/atm-monitoring'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'ATM monitoring', robots: { index: false, follow: false } }

/** ATM network today: connection, cash by note, payouts, deposits, failures and payouts to settle. Operations roles. */
export default async function AtmMonitoring() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !['super-admin', 'operations', 'compliance', 'audit', 'finance'].includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">ATM monitoring</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, compliance, finance or audit role.</p></main>
  }
  const since = startOfLusakaDay()
  const terminals = (await payload.find({ collection: 'atms', depth: 0, limit: 500, pagination: false, overrideAccess: true, where: { status: { not_equals: 'retired' } } })).docs
  const txs = (await payload.find({ collection: 'atm-transactions', depth: 0, limit: 5000, pagination: false, overrideAccess: true, sort: '-createdAt', select: { terminal: true, type: true, status: true, amount: true, createdAt: true, reference: true },
    where: { or: [{ createdAt: { greater_than_equal: since } }, { status: { in: ['authorized', 'unconfirmed'] } }] } })).docs as unknown as MonTx[]
  const rows = summarise(terminals, txs, since)
  const todo = attention(rows)
  const open = txs.filter(t => t.status === 'authorized' || t.status === 'unconfirmed')
  const total = (k: 'paidOut' | 'deposits') => rows.reduce((n, r) => n + r[k], 0)
  const cashBy: Partial<Record<LedgerCurrency, number>> = {}
  for (const r of rows) for (const [c, v] of Object.entries(r.values)) cashBy[c as LedgerCurrency] = (cashBy[c as LedgerCurrency] ?? 0) + (v ?? 0)
  const money = (v: Partial<Record<LedgerCurrency, number>>) => Object.entries(v).map(([c, n]) => formatLedgerAmount(n ?? 0, c as LedgerCurrency)).join(' · ') || 'none'
  const cell = 'p-3 text-right tabular-nums'
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">ATM monitoring</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Today since midnight (Lusaka). {rows.length} terminals · paid out {formatMoney(total('paidOut'))} · deposits {formatMoney(total('deposits'))} · cash in machines {money(cashBy)}. <a className="underline" href="/staff/reports/ledger">Reconciliation</a> · <a className="underline" href="/staff/reports/atm/global">Global network, forecast and exports</a></p>

    <h2 className="mt-8 text-xl font-semibold">Needs attention</h2>
    {todo.length ? <ul className="mt-3 space-y-2">{todo.map(({ row, issues }) => <li key={String(row.id)} className="rounded-xl border border-[var(--line)] p-3 text-sm"><a className="font-mono underline" href={`/admin/collections/atms/${row.id}`}>{row.terminalId}</a> {row.name} · <span className="font-semibold text-[var(--danger)]">{issues.join(', ')}</span></li>)}</ul> : <p className="mt-3 text-sm text-[var(--muted)]">Nothing needs attention.</p>}

    <div className="mt-8 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[960px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className="p-3">Terminal</th><th className="p-3">Status</th><th className="p-3">Link</th><th className="p-3">Cassettes</th><th className="p-3 text-right">Cash</th><th className="p-3 text-right">Paid out</th><th className="p-3 text-right">Deposits</th><th className="p-3 text-right">Failed</th><th className="p-3 text-right">To settle</th></tr></thead>
      <tbody>{rows.map(r => <tr key={String(r.id)} className="border-t border-[var(--line)]">
        <td className="p-3"><span className="font-mono">{r.terminalId}</span> <span className="text-[var(--muted)]">{r.name}</span></td>
        <td className="p-3 capitalize">{r.status}</td>
        <td className={`p-3 ${r.connection === 'online' ? 'text-[var(--green)]' : 'text-[var(--danger)]'}`}>{r.connection}</td>
        <td className="p-3 text-xs">{r.cassettes.length ? r.cassettes.map(c => <span key={c.position} className={`mr-1 mb-1 inline-block rounded border px-1.5 py-0.5 tabular-nums ${c.status !== 'in-service' ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--line)]'}`}>{c.position} {c.currency} {c.denomination}×{c.notes}{c.status !== 'in-service' ? ` (${c.status})` : ''}</span>) : <span className="text-[var(--muted)]">none</span>}</td>
        <td className={cell}>{money(r.values)}<br /><span className={r.level === 'OK' ? 'text-[var(--muted)]' : 'font-semibold text-[var(--danger)]'}>{r.level}</span></td>
        <td className={cell}>{formatMoney(r.paidOut)}<br /><span className="text-[var(--muted)]">{r.paidOutCount}</span></td>
        <td className={cell}>{formatMoney(r.deposits)}<br /><span className="text-[var(--muted)]">{r.depositCount}</span></td>
        <td className={cell}>{r.failed}</td>
        <td className={`${cell} ${r.open ? 'font-semibold text-[var(--danger)]' : ''}`}>{r.open}</td>
      </tr>)}
      {!rows.length && <tr><td colSpan={10} className="p-6 text-center text-[var(--muted)]">No terminals.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-10 text-xl font-semibold">Payouts to settle</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">The machine has not confirmed these. Check the journal or cash count, then record cash paid or not paid on each.</p>
    {open.length ? <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[640px] text-left text-sm"><tbody>{open.map(t => <tr key={t.reference ?? t.createdAt} className="border-t border-[var(--line)]">
      <td className="p-3 font-mono">{t.reference}</td><td className="p-3">{t.type}</td><td className="p-3">{t.status}</td><td className={cell}>{formatMoney(t.amount ?? 0)}</td><td className="p-3">{new Date(t.createdAt).toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka' })}</td>
    </tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-[var(--muted)]">None.</p>}
  </main>
}
