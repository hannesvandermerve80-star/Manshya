'use client'
import { useMarket } from './useMarket'
import { useEffect, useState } from 'react'

type Check = { id: string; name: string; level: 'operational' | 'degraded' | 'unavailable' | 'not-set-up'; detail: string }
type Health = { overall: 'operational' | 'degraded' | 'unavailable'; checkedAt: string; checks: Check[] }
const label = { operational: 'Working', degraded: 'Slower than usual', unavailable: 'Not working', 'not-set-up': 'Not switched on yet' } as const
const dot = { operational: 'bg-[#14C38E]', degraded: 'bg-[#d99a1f]', unavailable: 'bg-[#d6454d]', 'not-set-up': 'bg-[#8a97a6]' } as const
const headline = { operational: 'Everything we check is working', degraded: 'Some things are slower than usual', unavailable: 'A service is not working right now' } as const

export default function StatusPage() {
  const { info: m } = useMarket()
  const [state, setState] = useState<{ s: 'loading' } | { s: 'error' } | { s: 'ok'; data: Health }>({ s: 'loading' })
  useEffect(() => {
    let alive = true
    const load = () => fetch('/status-api/health', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(); return r.json() as Promise<Health> }).then(data => alive && setState({ s: 'ok', data })).catch(() => alive && setState({ s: 'error' }))
    void load(); const id = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(id) }
  }, [])
  return <section className="section"><div className="mx-auto max-w-[900px]">
    <p className="text-sm font-semibold text-[var(--green)]">MANSHYA STATUS</p><h1 className="mt-3 text-[38px] leading-tight font-semibold tracking-[-1px] md:text-[48px]">Service status</h1>
    <p className="mt-4 max-w-[640px] leading-7 text-[var(--muted)]">What we can check right now, refreshed every minute. If something here affects you, call {m.phone} or send us a message.</p>
    {state.s === 'loading' && <p role="status" className="mt-8 text-[var(--muted)]">Checking…</p>}
    {state.s === 'error' && <p role="alert" className="mt-8 rounded-xl border border-[#d6454d] p-5">We could not run the checks just now. That may mean the website itself is struggling. Please try again in a minute or call {m.phone}.</p>}
    {state.s === 'ok' && <>
      <div className="mt-8 flex items-center gap-4 rounded-2xl border border-[var(--line)] bg-[var(--soft)] p-6"><span aria-hidden className={`size-4 shrink-0 rounded-full ${dot[state.data.overall]}`} /><div><h2 className="text-xl font-semibold">{headline[state.data.overall]}</h2><p className="text-sm text-[var(--muted)]">Checked {new Date(state.data.checkedAt).toLocaleTimeString('en-ZM', { timeZone: 'Africa/Lusaka', hour: '2-digit', minute: '2-digit', second: '2-digit' })}, Lusaka time.</p></div></div>
      <ul className="mt-6 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">{state.data.checks.map(c => <li key={c.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 p-5"><div className="min-w-0 flex-1"><h3 className="font-semibold">{c.name}</h3><p className="mt-1 text-sm leading-6 text-[var(--muted)]">{c.detail}</p></div><p className="flex items-center gap-2 text-sm font-medium"><span aria-hidden className={`size-2.5 rounded-full ${dot[c.level]}`} />{label[c.level]}</p></li>)}</ul></>}
    <div className="mt-8 rounded-2xl bg-[var(--soft)] p-6 text-sm leading-7 text-[var(--muted)]"><h2 className="text-base font-semibold text-[var(--ink,inherit)]">What this page does not show</h2><p className="mt-2">We do not yet publish uptime history or past incidents, and we do not claim round-the-clock monitoring. This page shows live checks only. If you notice a problem we have not listed, please tell us.</p></div>
  </div></section>
}
