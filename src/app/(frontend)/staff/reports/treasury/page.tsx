import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { exportRange } from '@/lib/compliance-export'
import { CHART, type GlCode } from '@/lib/gl'
import { formatLedgerAmount, LEDGER_CURRENCY_INFO, type LedgerCurrency } from '@/lib/currency'
import { TREASURY_KINDS, type TreasuryKind } from '@/lib/treasury'
import { loadTreasury, TREASURY_REPORT_ROLES } from '@/lib/treasury-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Treasury', robots: { index: false, follow: false } }
const fmt = (n: number, c: string) => formatLedgerAmount(n, c as LedgerCurrency)
const when = (iso?: string | null) => (iso ? new Date(Date.parse(iso) + 2 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : '')

/** Treasury: liquidity per currency, foreign currency exposure, banknotes held, rates, cash flow and treasury transfers. */
export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !(TREASURY_REPORT_ROLES as readonly string[]).includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Treasury</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a treasury, finance, audit or compliance role.</p></main>
  }
  const sp = await searchParams
  const asked = exportRange(sp.from ?? null, sp.to ?? null)
  const r = asked && asked.end.getTime() - asked.start.getTime() <= 92 * 86_400_000 ? asked : exportRange(null, null)!
  const t = await loadTreasury(payload, r.start, r.end)
  const th = 'p-3', num = 'p-3 text-right tabular-nums'
  const qs = `from=${r.fromDay}&to=${r.toDay}`
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Treasury</h1>
    <p className="mt-3 text-sm text-[var(--muted)]"><a className="underline" href="/admin/collections/treasury-transfers/create">Record a treasury transfer</a> · <a className="underline" href="/admin/collections/fx-rates/create">Propose an exchange rate</a> · <a className="underline" href="/staff/reports/ledger">Ledger and reconciliation</a> · <a className="underline" href="/staff/reports/settlement">Settlement reconciliation</a></p>

    <h2 className="mt-8 text-xl font-semibold">Liquidity (now)</h2>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{t.liquidity.map(l => <div key={l.currency} className={`rounded-2xl border p-4 ${l.breach ? 'border-[var(--danger)]' : 'border-[var(--line)]'}`}>
      <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{LEDGER_CURRENCY_INFO[l.currency].name}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${l.breach ? 'text-[var(--danger)]' : ''}`}>{l.ratioPct === null ? 'Nothing owed' : `${l.ratioPct}%`}</p>
      <p className="mt-1 text-sm">Liquid {fmt(l.liquid, l.currency)} against deposits and payables {fmt(l.obligations, l.currency)}. Minimum {l.minimumPct}%{l.breach ? ': below the minimum' : ''}.</p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 text-xs text-[var(--muted)]">{Object.entries(l.byAccount).map(([code, v]) => <div key={code} className="flex justify-between"><dt>{code} {CHART[code as GlCode].name}</dt><dd className="tabular-nums">{fmt(v, l.currency)}</dd></div>)}</dl>
    </div>)}</div>

    <h2 className="mt-8 text-xl font-semibold">Foreign currency exposure (now)</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">Open position on the foreign exchange account (1970) per currency: positive means the bank holds more of that currency than it has sold. Valued in kwacha at the latest approved rate.</p>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[560px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Currency</th><th className={`${th} text-right`}>Position</th><th className={`${th} text-right`}>Rate (1 ZMW =)</th><th className={`${th} text-right`}>In kwacha</th></tr></thead>
      <tbody>{t.exposure.map(e => <tr key={e.currency} className="border-t border-[var(--line)]"><td className="p-3">{LEDGER_CURRENCY_INFO[e.currency].name}</td><td className={num}>{fmt(e.position, e.currency)}</td><td className={num}>{e.rate ?? 'no approved rate'}</td><td className={num}>{e.inZmw === null ? '—' : fmt(e.inZmw, 'ZMW')}</td></tr>)}
        {!t.exposure.length && <tr><td colSpan={4} className="p-6 text-center text-[var(--muted)]">No open positions.</td></tr>}</tbody>
    </table></div>

    {t.vaultCash.length > 0 && <><h2 className="mt-8 text-xl font-semibold">Banknotes held (now)</h2>
      <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[480px] text-left text-sm">
        <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Currency</th><th className={`${th} text-right`}>Vault (1010)</th><th className={`${th} text-right`}>ATMs (1020)</th></tr></thead>
        <tbody>{t.vaultCash.map(v => <tr key={v.currency} className="border-t border-[var(--line)]"><td className="p-3">{v.currency}</td><td className={num}>{fmt(v.vault, v.currency)}</td><td className={num}>{fmt(v.atms, v.currency)}</td></tr>)}</tbody>
      </table></div></>}

    <h2 className="mt-8 text-xl font-semibold">Treasury transfers</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[720px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Reference</th><th className={th}>Kind</th><th className={th}>Detail</th><th className={th}>Status</th><th className={th}>Recorded (Lusaka)</th></tr></thead>
      <tbody>{[...t.pending, ...t.recent].map(x => <tr key={String(x.id)} className="border-t border-[var(--line)]"><td className="p-3"><a className="font-mono underline" href={`/admin/collections/treasury-transfers/${x.id}`}>{x.reference}</a></td><td className="p-3">{TREASURY_KINDS[x.kind as TreasuryKind]?.label ?? x.kind}</td><td className="p-3 tabular-nums">{x.summary}</td>
        <td className={`p-3 ${x.status === 'pending' ? 'font-semibold' : ''}`}>{x.status === 'pending' ? 'waiting for approval' : x.status}</td><td className="p-3">{when(x.createdAt)}</td></tr>)}
      {!t.pending.length && !t.recent.length && <tr><td colSpan={5} className="p-6 text-center text-[var(--muted)]">No treasury transfers yet.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-8 text-xl font-semibold">Cash flow</h2>
    <form className="mt-2 flex flex-wrap items-end gap-3 text-sm" method="get">
      <label className="flex flex-col">From<input className="rounded-lg border border-[var(--line)] px-2 py-1" type="date" name="from" defaultValue={r.fromDay} /></label>
      <label className="flex flex-col">To<input className="rounded-lg border border-[var(--line)] px-2 py-1" type="date" name="to" defaultValue={r.toDay} /></label>
      <button className="rounded-lg border border-[var(--line)] px-3 py-1 font-semibold" type="submit">Show</button>
    </form>
    <p className="mt-1 text-sm text-[var(--muted)]">Money into and out of the liquid accounts (vault, drawers, ATMs, settlement bank, mobile money) per day, {r.fromDay} to {r.toDay} (Lusaka). Moves between those accounts are neither.{t.flowTruncated ? ' More journals than one report reads: choose a shorter period.' : ''}</p>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[560px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Day</th><th className={th}>Currency</th><th className={`${th} text-right`}>In</th><th className={`${th} text-right`}>Out</th><th className={`${th} text-right`}>Net</th></tr></thead>
      <tbody>{t.flow.map(f => <tr key={`${f.day}-${f.currency}`} className="border-t border-[var(--line)]"><td className="p-3">{f.day}</td><td className="p-3">{f.currency}</td><td className={num}>{fmt(f.inflow, f.currency)}</td><td className={num}>{fmt(f.outflow, f.currency)}</td><td className={`${num} ${f.net < 0 ? 'text-[var(--danger)]' : ''}`}>{fmt(f.net, f.currency)}</td></tr>)}
      {!t.flow.length && <tr><td colSpan={5} className="p-6 text-center text-[var(--muted)]">No movements.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-8 text-xl font-semibold">Exchange rate history</h2>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[560px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Approved (Lusaka)</th><th className={th}>Pair</th><th className={`${th} text-right`}>Rate</th><th className={th}>Source</th></tr></thead>
      <tbody>{t.rates.map(x => <tr key={`${x.reference}`} className="border-t border-[var(--line)]"><td className="p-3">{when(x.decidedAt)}</td><td className="p-3">1 {x.from} = {x.to}</td><td className={num}>{x.rate}</td><td className="p-3 text-[var(--muted)]">{x.source}</td></tr>)}
      {!t.rates.length && <tr><td colSpan={4} className="p-6 text-center text-[var(--muted)]">No approved rates yet.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-8 text-xl font-semibold">Liquidity report</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">Liquidity, exposure and cash flow for the period above. Each export is recorded.
      {(['csv', 'xlsx', 'pdf'] as const).map(f => <a key={f} className="ml-2 underline" href={`/staff/reports/treasury/export?format=${f}&${qs}`}>{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</a>)}</p>
  </main>
}
