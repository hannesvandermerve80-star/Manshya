'use client'
import { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { prefersReducedMotion } from './scene-utils'

const Globe3D = dynamic(() => import('./Globe3D'), { ssr: false })
const pairs = [['K', 'ZMW', 'Zambian kwacha'], ['$', 'USD', 'US dollar'], ['£', 'GBP', 'Pound sterling'], ['€', 'EUR', 'Euro'], ['R', 'ZAR', 'South African rand']]

/** Currency morph. Names currencies only. No exchange rates are shown because none exist yet. */
function CurrencyMorph() {
  const [i, setI] = useState(0)
  useEffect(() => { if (prefersReducedMotion()) return; const t = setInterval(() => setI(n => (n + 1) % pairs.length), 2200); return () => clearInterval(t) }, [])
  const [sym, code, name] = pairs[i]
  return <div className="flex items-center gap-4" aria-live="off"><span key={sym} className="mx-morph flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0B1F3A] text-2xl font-semibold text-[#6ce0b9]">{sym}</span>
    <div><p key={code} className="mx-morph text-lg font-semibold">{code}</p><p className="text-xs text-[var(--muted)]">{name}</p></div></div>
}
export default function PaymentsVisual() {
  const [failed, setFailed] = useState(false), fail = useCallback(() => setFailed(true), [])
  return <div className="space-y-5">
    <div className="relative h-[340px] overflow-hidden rounded-3xl bg-[#0B1F3A] sm:h-[420px]" role="img" aria-label="Illustration of a globe with payment routes from Zambia to cities around the world. International transfers are not yet available.">
      <div className="mx-grid-bg pointer-events-none absolute inset-0 opacity-40" />
      {failed ? <div className="absolute inset-0 grid place-items-center text-6xl text-[#35d6a2]/60">◍</div> : <Globe3D onFail={fail} />}
      <span className="absolute left-4 top-4 rounded-full border border-[#35d6a2]/50 bg-[#0B1F3A]/80 px-3 py-1.5 text-xs font-medium text-[#9fe8cd] backdrop-blur">Illustrative routes · not yet available</span>
    </div>
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm sm:p-6"><div className="flex flex-wrap items-center justify-between gap-4"><CurrencyMorph /><span className="rounded-full bg-[var(--soft)] px-3 py-1.5 text-xs font-medium">International transfers are not available yet</span></div></div>
  </div>
}
