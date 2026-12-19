import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { staffRoleFor } from '@/lib/staff-page'
import { exportRange } from '@/lib/compliance-export'
import { activity, COUNTRY_NAMES, forecast, geography, mapPoints, REPORTS } from '@/lib/atm-reports'
import { ATM_REPORT_ROLES, loadAtmReport } from '@/lib/atm-reports-server'
import { formatLedgerAmount, LEDGER_CURRENCY_INFO, ledgerCurrencies, type LedgerCurrency } from '@/lib/currency'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Global ATM network', robots: { index: false, follow: false } }

type Money = Partial<Record<LedgerCurrency, number>>
const money = (m: Money) => Object.entries(m).filter(([, n]) => n).map(([c, n]) => formatLedgerAmount(n ?? 0, c as LedgerCurrency)).join(' · ') || '—'

/** The ATM network across countries: machines, banknotes available, activity, revenue, failures and cash forecast. */
export default async function GlobalAtmReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!role || !ATM_REPORT_ROLES.includes(role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Global ATM network</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, finance, treasury, compliance or audit role.</p></main>
  }
  const sp = await searchParams
  const range = exportRange(sp.from ?? null, sp.to ?? null) ?? exportRange(null, null)!
  const tooLong = range.end.getTime() - range.start.getTime() > 92 * 86_400_000
  const r = tooLong ? exportRange(null, null)! : range
  const { terminals, txs, truncated } = await loadAtmReport(payload, r.start, r.end)
  const geo = geography(terminals), act = activity(txs), fc = forecast(terminals, txs, r.start, r.end)
  const countries = [...new Set(geo.map(g => g.country))]
  const pts = mapPoints(terminals, 720, 360)
  const qs = `from=${r.fromDay}&to=${r.toDay}`
  const th = 'p-3', td = 'p-3 tabular-nums', num = 'p-3 text-right tabular-nums'
  const card = (label: string, value: string, hint?: string) => <div className="rounded-2xl border border-[var(--line)] p-4"><p className="text-xs uppercase tracking-wider text-[var(--muted)]">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>{hint && <p className="mt-1 text-xs text-[var(--muted)]">{hint}</p>}</div>
  return <main className="mx-auto max-w-6xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Global ATM network</h1>
    <form className="mt-4 flex flex-wrap items-end gap-3 text-sm" method="get">
      <label className="flex flex-col">From<input className="rounded-lg border border-[var(--line)] px-2 py-1" type="date" name="from" defaultValue={r.fromDay} /></label>
      <label className="flex flex-col">To<input className="rounded-lg border border-[var(--line)] px-2 py-1" type="date" name="to" defaultValue={r.toDay} /></label>
      <button className="rounded-lg border border-[var(--line)] px-3 py-1 font-semibold" type="submit">Show</button>
      <a className="underline" href="/staff/reports/atm">Today&apos;s monitoring</a><a className="underline" href="/staff/reports/ledger">Reconciliation</a>
    </form>
    {(tooLong || truncated) && <p className="mt-3 text-sm font-semibold text-[var(--danger)]">{tooLong ? 'Ranges are limited to 92 days; showing the last 30 days.' : 'More transactions than one report reads: figures cover the first 50 000. Choose a shorter range.'}</p>}
    <p className="mt-3 text-sm text-[var(--muted)]">{r.fromDay} to {r.toDay} (Lusaka). Debits and fees are in the account&apos;s currency; cash in the banknote currency.</p>

    <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {card('Machines', String(geo.reduce((n, g) => n + g.terminals, 0)), `${geo.reduce((n, g) => n + g.online, 0)} connected · ${countries.length} ${countries.length === 1 ? 'country' : 'countries'}`)}
      {card('Withdrawals', String(act.withdrawals), `${act.converted} in another currency`)}
      {card('Cash paid', money(act.cashPaid))}
      {card('Fee and FX revenue', money(Object.fromEntries(ledgerCurrencies.map(c => [c, (act.fxFees[c] ?? 0) + (act.atmFees[c] ?? 0)]))), `FX ${money(act.fxFees)} · ATM ${money(act.atmFees)}`)}
      {card('Deposits', String(act.deposits), money(act.deposited))}
      {card('Declined', String(act.declined))}
      {card('Reversed', String(act.reversed), 'Cash not paid: money and fees returned')}
      {card('Not yet settled', String(act.unsettled), 'Authorised or unconfirmed payouts')}
    </section>

    <h2 className="mt-10 text-xl font-semibold">Map</h2>
    {pts.length ? <figure className="mt-3 rounded-2xl border border-[var(--line)] p-3">
      <svg viewBox="0 0 720 360" role="img" aria-label={`Map of ${pts.length} ATMs with coordinates`} className="h-auto max-h-[420px] w-full">
        <rect width="720" height="360" rx="12" style={{ fill: 'var(--soft, #f3f7f5)', stroke: 'var(--line, #e1e6e5)' }} />
        {pts.map(p => <g key={String(p.id)}><a href={`/admin/collections/atms/${p.id}`}><circle cx={p.x} cy={p.y} r="6" style={{ fill: p.status === 'online' ? 'var(--green, #087453)' : 'var(--danger, #b42330)', stroke: '#fff', strokeWidth: 1.5 }}><title>{`${p.terminalId} ${p.name} (${p.status}) ${p.lat}, ${p.lon}`}</title></circle></a><text x={p.x + 9} y={p.y + 4} fontSize="11" style={{ fill: 'currentColor' }}>{p.terminalId}</text></g>)}
      </svg>
      <figcaption className="mt-2 text-xs text-[var(--muted)]">Positions from each ATM&apos;s latitude and longitude. Green: in service; red: not in service. {terminals.length - pts.length} without coordinates.</figcaption>
    </figure> : <p className="mt-3 text-sm text-[var(--muted)]">No ATM has coordinates yet. Add latitude and longitude on each ATM.</p>}

    <h2 className="mt-10 text-xl font-semibold">By country and city</h2>
    {countries.map(country => <div key={country} className="mt-4 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[760px] text-left text-sm">
      <caption className="bg-[var(--soft)] p-3 text-left font-semibold">{COUNTRY_NAMES[country] ?? country}</caption>
      <thead className="text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>City</th><th className={`${th} text-right`}>Machines</th><th className={`${th} text-right`}>Connected</th><th className={`${th} text-right`}>In service</th><th className={th}>Cash held</th><th className={th}>Can pay now (machines)</th></tr></thead>
      <tbody>{geo.filter(g => g.country === country).map(g => <tr key={g.city} className="border-t border-[var(--line)]"><td className="p-3">{g.city}</td><td className={num}>{g.terminals}</td><td className={num}>{g.online}</td><td className={num}>{g.inService}</td><td className={td}>{money(g.cash)}</td>
        <td className="p-3">{Object.keys(g.currencies).length ? Object.entries(g.currencies).map(([c, n]) => <span key={c} className="mr-1 inline-block rounded border border-[var(--line)] px-1.5 py-0.5 text-xs">{c} {n}</span>) : <span className="font-semibold text-[var(--danger)]">none</span>}</td></tr>)}</tbody>
    </table></div>)}
    {!geo.length && <p className="mt-3 text-sm text-[var(--muted)]">No machines.</p>}

    <h2 className="mt-10 text-xl font-semibold">Cash forecast</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">Notes in cassettes in service divided by the average paid out per day in this period. Plan a cash load before the date shown.</p>
    <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--line)]"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="bg-[var(--soft)] text-xs uppercase tracking-wider text-[var(--muted)]"><tr><th className={th}>Terminal</th><th className={th}>Place</th><th className={th}>Currency</th><th className={`${th} text-right`}>Cash</th><th className={`${th} text-right`}>Per day</th><th className={`${th} text-right`}>Days left</th><th className={th}>Empty by</th></tr></thead>
      <tbody>{fc.slice(0, 200).map(f => <tr key={`${f.id}-${f.currency}`} className="border-t border-[var(--line)]">
        <td className="p-3"><span className="font-mono">{f.terminalId}</span> <span className="text-[var(--muted)]">{f.name}</span></td><td className="p-3">{f.city}, {COUNTRY_NAMES[f.country]}</td><td className="p-3">{LEDGER_CURRENCY_INFO[f.currency].name}</td>
        <td className={num}>{formatLedgerAmount(f.cash, f.currency)}</td><td className={num}>{f.perDay ? formatLedgerAmount(f.perDay, f.currency) : '—'}</td>
        <td className={`${num} ${f.status === 'critical' ? 'font-semibold text-[var(--danger)]' : f.status === 'soon' ? 'font-semibold' : ''}`}>{f.daysLeft ?? '—'}</td><td className="p-3">{f.emptyBy ?? (f.status === 'idle' ? 'No payouts' : '')}</td></tr>)}
      {!fc.length && <tr><td colSpan={7} className="p-6 text-center text-[var(--muted)]">No cash in service.</td></tr>}</tbody>
    </table></div>

    <h2 className="mt-10 text-xl font-semibold">Exports</h2>
    <p className="mt-1 text-sm text-[var(--muted)]">For this period. No customer names; accounts show only their last four digits. Each export is recorded.</p>
    <ul className="mt-3 grid gap-2 sm:grid-cols-2">{(Object.entries(REPORTS) as [string, string][]).map(([k, label]) => <li key={k} className="rounded-xl border border-[var(--line)] p-3 text-sm"><span className="font-semibold">{label}</span>{' '}
      {(['csv', 'xlsx', 'pdf'] as const).map(f => <a key={f} className="ml-2 underline" href={`/staff/reports/atm/export?report=${k}&format=${f}&${qs}`}>{f === 'xlsx' ? 'Excel' : f.toUpperCase()}</a>)}</li>)}</ul>
  </main>
}
