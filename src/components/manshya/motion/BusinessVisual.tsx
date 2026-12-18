'use client'
import { useMarket } from '../useMarket'
import { useState } from 'react'
import CountUp from './CountUp'

const ranges = {
  '7 days': { total: 128450, in: [60, 52, 58, 40, 46, 30, 34, 18], out: [88, 84, 90, 76, 82, 70, 72, 62] },
  '30 days': { total: 412900, in: [84, 70, 76, 52, 60, 36, 44, 20], out: [96, 90, 94, 82, 88, 76, 80, 70] },
  '90 days': { total: 1189300, in: [96, 82, 70, 60, 50, 34, 28, 12], out: [100, 96, 92, 88, 84, 80, 76, 72] },
} as const
type Range = keyof typeof ranges
const pathFor = (v: readonly number[]) => v.map((y, i) => `${i ? 'L' : 'M'}${(i * 500) / (v.length - 1)} ${y + 20}`).join(' ')
const cards = [
  { t: 'Business accounts', d: 'One place for every balance, with users and approvals.' },
  { t: 'Payments and payroll', d: 'Pay suppliers and staff in one batch.' },
  { t: 'Team cards', d: 'Physical and virtual cards with spending limits.' },
  { t: 'Credit and FX', d: 'Working capital and foreign exchange when you need them.' },
]
const money = (n: number, symbol = 'K') => `${symbol} ${n.toLocaleString('en-ZM', { minimumFractionDigits: 2 })}`

export default function BusinessVisual() {
  const { info: m } = useMarket()
  const [range, setRange] = useState<Range>('7 days'), r = ranges[range]
  return <div className="relative">
    <div data-parallax="-24" className="mx-chip absolute -top-4 right-3 z-10 hidden items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[11px] shadow-xl sm:flex"><span className="text-[#067554]">✓</span><span><b>Invoice paid</b> +{m.symbol} 4,200.00</span></div>
    <div data-parallax="26" className="mx-chip absolute right-[-12px] top-[44%] z-10 hidden items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[11px] shadow-xl sm:flex" style={{ animationDelay: '1.2s' }}><span className="text-[#067554]">↻</span><span><b>Payroll scheduled</b></span></div>
    <div data-tilt className="mx-tilt rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-xl sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Cash-flow forecast</h3><p className="text-xs text-[var(--muted)]">Money in and money out, week by week</p></div>
        <div role="tablist" aria-label="Forecast range" className="flex gap-1 rounded-xl bg-[var(--soft)] p-1">{(Object.keys(ranges) as Range[]).map(k => <button key={k} role="tab" aria-selected={k === range} onClick={() => setRange(k)} className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition ${k === range ? 'bg-[#0B1F3A] text-white' : ''}`}>{k}</button>)}</div></div>
      <p className="mt-5 text-3xl font-semibold tabular-nums"><CountUp value={r.total} format={n => money(Math.round(n), m.symbol)} /></p>
      <div className="mt-4" data-inview><svg viewBox="0 0 500 140" preserveAspectRatio="none" className="h-44 w-full" role="img" aria-label="Illustrative cash-flow chart showing money in and money out"><defs><linearGradient id="bz-fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#14C38E" stopOpacity=".3" /><stop offset="1" stopColor="#14C38E" stopOpacity="0" /></linearGradient></defs>
        {[30, 70, 110].map(y => <line key={y} x1="0" x2="500" y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 6" />)}
        <path className="mx-morph-d" d={`${pathFor(r.in)} V140 H0Z`} fill="url(#bz-fill)" />
        <path data-chart-line className="mx-morph-d" pathLength={1} d={pathFor(r.in)} fill="none" stroke="#14C38E" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path data-chart-out className="mx-morph-d" d={pathFor(r.out)} fill="none" stroke="#0B1F3A" strokeOpacity=".55" strokeWidth="2" strokeDasharray="6 6" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg></div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]"><span className="flex items-center gap-3"><span className="flex items-center gap-1.5"><i className="h-2 w-4 rounded bg-[#14C38E]" /> Money in</span><span className="flex items-center gap-1.5"><i className="h-0.5 w-4 border-t-2 border-dashed border-[#0B1F3A]/60" /> Money out</span></span><span>{range} · illustration</span></div>
    </div>
    <ul className="mt-5 grid grid-cols-2 gap-3">{cards.map(c => <li key={c.t}><div data-tilt className="mx-tilt h-full rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 transition hover:border-[#14C38E]"><p className="text-sm font-semibold">{c.t}</p><p className="mt-1 text-xs leading-5 text-[var(--muted)]">{c.d}</p></div></li>)}</ul>
    <p className="mt-3 text-xs text-[var(--muted)]">Business accounts open once our team approves your application.</p>
  </div>
}
