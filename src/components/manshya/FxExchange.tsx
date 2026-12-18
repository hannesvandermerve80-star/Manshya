'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Field } from './banking-ui'
import { signInAgain, signOutAndBack, takeDraft } from './draft'
import { fxCurrencies, crossRate, type FxSnapshot } from '@/lib/fx'
import { useMarket } from './useMarket'

const buttonClass = 'inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] transition hover:bg-[#42d3a7] disabled:cursor-wait disabled:opacity-60'
const names = Object.fromEntries(fxCurrencies)
const fmt = (n: number, max = 2) => n.toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: max })
const rateText = (n: number) => n >= 100 ? fmt(n, 2) : n >= 1 ? fmt(n, 4) : n.toLocaleString('en-ZM', { maximumSignificantDigits: 5 })
const when = (iso: string) => new Date(iso).toLocaleString('en-ZM', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lusaka' })
/** Tells the truth about freshness: "Live" only when the provider itself published within the last 5 minutes. */
const ago = (iso: string) => { const s = Math.max(0, Math.round((Date.now() - +new Date(iso)) / 1000)); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : when(iso) }
export function Freshness({ at }: { at: string }) {
  const [, force] = useState(0)
  useEffect(() => { const id = setInterval(() => force(n => n + 1), 5_000); return () => clearInterval(id) }, [])
  const live = Date.now() - +new Date(at) < 5 * 60_000
  return <span className="inline-flex items-center gap-1.5"><span aria-hidden className={`inline-block size-2 rounded-full ${live ? 'animate-pulse bg-[#14C38E]' : 'bg-[#b8860b]'}`} />{live ? 'Live' : 'Last published'} · {ago(at)}</span>
}
/** The visitor's home currency and the major currencies shown against it. */
function useHome() {
  const { info } = useMarket()
  const home = info.currency, other = home === 'ZAR' ? 'ZMW' : 'ZAR'
  return { home, name: info.currencyName, majors: ['USD', 'EUR', 'GBP', other, 'CNY', 'AED'].map(c => [c, home] as const), strip: ['USD', 'EUR', 'GBP', other] }
}
/** Keep a currency field on the home currency when the visitor switches country (a choice of a third currency is kept). */
function useFollowHome(value: string, set: (v: string) => void, home: string) {
  useEffect(() => { if (value === 'ZMW' || value === 'ZAR') set(home) }, [home]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** One shared request for every component on the page, kept for a minute so remounting never hammers the endpoint. */
let shared: { at: number; promise: Promise<FxSnapshot> } | null = null
function loadRates(force = false) {
  if (force || !shared || Date.now() - shared.at > 20_000) {
    const promise = fetch('/fx-api/rates').then(async r => { if (!r.ok) throw new Error('rates'); return await r.json() as FxSnapshot })
    shared = { at: Date.now(), promise }
    promise.catch(() => { if (shared?.promise === promise) shared = null })
  }
  return shared!.promise
}
function useRates() {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ok'; data: FxSnapshot }>({ status: 'loading' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    loadRates(tick > 0).then(data => { if (alive) setState({ status: 'ok', data }) }).catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [tick])
  // Keep the page live: refresh every 30 seconds while the tab is visible, and straight away when it comes back into view.
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'visible') loadRates(true).then(data => setState({ status: 'ok', data })).catch(() => undefined) }
    const id = setInterval(go, 30_000)
    document.addEventListener('visibilitychange', go)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', go) }
  }, [])
  return { state, retry: () => { setState({ status: 'loading' }); setTick(t => t + 1) } }
}

function Select({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return <div><label htmlFor={id} className="sr-only">{label}</label><select id={id} className="field" value={value} onChange={e => onChange(e.target.value)}>{fxCurrencies.map(([c, n]) => <option key={c} value={c}>{label} {c} · {n}</option>)}</select></div>
}

const navySelect = 'mt-1.5 min-h-12 w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 text-base font-semibold text-white outline-none transition focus:border-[#14C38E] [&>option]:text-[#0B1F3A]'
function DarkSelect({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return <div><label htmlFor={id} className="text-sm font-medium text-white/70">{label}</label><select id={id} className={navySelect} value={value} onChange={e => onChange(e.target.value)}>{fxCurrencies.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}</select></div>
}

export function Converter() {
  const { state, retry } = useRates()
  const { home } = useHome()
  const [amount, setAmount] = useState('1000'), [from, setFrom] = useState('USD'), [to, setTo] = useState<string>(home)
  useFollowHome(to, setTo, home)
  const clean = amount.replace(/,/g, '')
  const value = Number(clean)
  const valid = clean.trim() !== '' && /^\d{1,12}(\.\d{1,2})?$/.test(clean) && value > 0
  const rate = state.status === 'ok' ? crossRate(state.data.usdRates, from, to) : null
  const result = valid && rate ? value * rate : null
  return <div className="overflow-hidden rounded-3xl bg-[#0B1F3A] text-white shadow-[0_24px_60px_-28px_rgba(11,31,58,.7)] ring-1 ring-white/10">
    <div className="p-6 md:p-8">
      <h2 className="text-xl font-semibold">Convert</h2>
      <div className="mt-5 rounded-2xl border border-white/15 bg-white/[0.05] p-4 transition focus-within:border-[#14C38E]">
        <label htmlFor="fx-amount" className="text-sm font-medium text-white/70">You send</label>
        <div className="mt-1 flex items-baseline gap-3"><input id="fx-amount" className="min-w-0 flex-1 bg-transparent text-4xl font-semibold tracking-tight tabular-nums outline-none placeholder:text-white/30 md:text-5xl" inputMode="decimal" autoComplete="off" value={amount} onChange={e => setAmount(e.target.value)} aria-invalid={amount !== '' && !valid} aria-describedby="fx-amount-help" /><span className="text-xl font-semibold text-[#14C38E]">{from}</span></div>
        <p id="fx-amount-help" className={`mt-1 min-h-5 text-sm ${amount && !valid ? 'text-[#ffb3b6]' : 'text-white/50'}`}>{amount && !valid ? 'Enter a number above zero, up to two decimals.' : names[from]}</p>
      </div>
      <div className="my-3 grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <DarkSelect id="fx-from" label="From" value={from} onChange={setFrom} />
        <button type="button" aria-label="Swap currencies" className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[#14C38E] text-lg font-bold text-[#0B1F3A] transition hover:bg-[#42d3a7]" onClick={() => { setFrom(to); setTo(from) }}>⇄</button>
        <DarkSelect id="fx-to" label="To" value={to} onChange={setTo} />
        
      </div>
      <div className="mt-4 rounded-2xl bg-white/[0.07] p-5" aria-live="polite">
        {result !== null && rate ? <><p className="text-sm text-white/70">They receive about</p><p className="mt-1 break-words text-4xl font-semibold tracking-tight tabular-nums text-[#14C38E] md:text-5xl">{fmt(result)} <span className="text-2xl">{to}</span></p><p className="mt-3 text-sm text-white/70 tabular-nums">1 {from} = {rateText(rate)} {to}<span className="mx-2 text-white/30">|</span>1 {to} = {rateText(1 / rate)} {from}</p></> : <p className="text-sm text-white/70">{state.status === 'ok' ? (from === to ? 'Choose two different currencies to compare.' : 'Enter an amount to see the reference value.') : state.status === 'loading' ? 'Loading reference rates…' : 'The reference value appears here once rates load.'}</p>}
      </div>
    </div>
    <div className="border-t border-white/10 bg-black/15 px-6 py-4 text-sm leading-6 text-white/70 md:px-8">
      {state.status === 'error' ? <p role="alert" className="text-[#ffb3b6]">Reference rates are not available right now. We do not show estimated numbers. <button className="ms-1 min-h-11 font-semibold underline underline-offset-4" onClick={retry}>Try again</button></p> : state.status === 'ok' ? <p>Reference rates as of {when(state.data.updatedAt)}, Lusaka time{state.data.stale ? '. The latest refresh failed, so these may be slightly out of date' : ''}.</p> : null}
      <p className="mt-1">Reference rates, not an offer.</p>
    </div>
  </div>
}

/** A compact live strip of rates against the visitor's home currency for the home page. It shows nothing at all when rates are unavailable. */
export function RateStrip() {
  const { state } = useRates()
  const { home, name, strip } = useHome()
  if (state.status !== 'ok') return null
  const items = strip.map(c => [c, crossRate(state.data.usdRates, c, home)] as const).filter(([, r]) => r)
  if (!items.length) return null
  return <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
    <div className="flex items-baseline justify-between gap-3"><h3 className="text-base font-semibold">{name.charAt(0).toUpperCase() + name.slice(1)} today</h3><p className="text-xs text-[var(--muted)]"><Freshness at={state.data.updatedAt} /></p></div>
    <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{items.map(([c, r]) => <li key={c} className="rounded-xl bg-[var(--mint)] px-3 py-3"><span className="block text-xs font-medium text-[var(--muted)]">1 {c}</span><span className="block text-xl font-semibold tabular-nums">{rateText(r!)}</span><span className="block text-xs text-[var(--muted)]">{home}</span></li>)}</ul>
  </div>
}

export function RateBoard() {
  const { state, retry } = useRates()
  const { majors, name } = useHome()
  return <div className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-6 md:p-8">
    <h2 className="text-xl font-semibold">What one unit buys in {name}</h2>
    {state.status === 'ok' ? <ul className="mt-4 divide-y divide-[var(--line)]">{majors.map(([c, z]) => { const r = crossRate(state.data.usdRates, c, z); return r ? <li key={c} className="flex items-center gap-4 py-3.5"><span aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--mint)] text-xs font-bold text-[var(--green)]">{c}</span><span className="min-w-0 flex-1"><span className="block font-semibold">{names[c]}</span><span className="block text-sm text-[var(--muted)] tabular-nums">1 {z} = {rateText(1 / r)} {c}</span></span><span className="text-end"><span className="block text-xl font-semibold tabular-nums">{rateText(r)}</span><span className="block text-sm text-[var(--muted)]">{z}</span></span></li> : null })}</ul> : state.status === 'loading' ? <div className="mt-4 space-y-3" role="status" aria-label="Loading reference rates">{majors.map(([c]) => <div key={c} className="h-14 animate-pulse rounded-xl bg-[var(--soft)]" />)}</div> : <p role="alert" className="mt-4 rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">Reference rates are not available right now. We do not show estimated numbers. <button className="ms-1 min-h-11 underline underline-offset-4" onClick={retry}>Try again</button></p>}
    {state.status === 'ok' && <p className="mt-3 text-sm text-[var(--muted)]">Rate provider updated <Freshness at={state.data.updatedAt} />.</p>}
  </div>
}

type Quote = { name: string; email: string; from: string; to: string; amount: string; purpose: string; notes: string; consent: boolean; website: string }
const purposes = ['Paying a supplier abroad', 'Receiving export income', 'Investment or savings', 'Personal or family transfer', 'Other']

/** With signedIn, the customer's name and email come from their account: the form does not ask for them. */
export function QuoteForm({ signedIn = false, customerId }: { signedIn?: boolean; customerId?: number | string } = {}) {
  const { home } = useHome()
  const [v, setV] = useState<Quote>({ name: '', email: '', from: 'USD', to: home, amount: '', purpose: purposes[0], notes: '', consent: false, website: '' })
  useFollowHome(v.to, t => setV(x => ({ ...x, to: t })), home)
  const [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [error, setError] = useState(''), [reference, setReference] = useState(''), [sessionEnded, setSessionEnded] = useState(false), [wrongCustomer, setWrongCustomer] = useState(false)
  // A draft kept when the session ended comes back after signing in again.
  useEffect(() => { if (!signedIn || customerId === undefined) return; const d = takeDraft<Quote>('fxquote', customerId); if (d) setV(p => ({ ...p, from: d.from ?? p.from, to: d.to ?? p.to, amount: d.amount ?? p.amount, purpose: d.purpose ?? p.purpose, notes: d.notes ?? p.notes })) }, [signedIn, customerId])
  const patch = (k: keyof Quote, x: string | boolean) => { setV(p => ({ ...p, [k]: x })); setErrors(e => ({ ...e, [k]: '' })) }
  const problems = useMemo(() => {
    const e: Record<string, string> = {}
    if (!signedIn && (v.name.trim().length < 2 || v.name.length > 100)) e.name = 'Enter your name (2–100 characters).'
    if (!signedIn && (v.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))) e.email = 'Enter a valid email address.'
    if (v.from === v.to) e.to = 'Choose two different currencies.'
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(v.amount.replace(/,/g, '')) || Number(v.amount.replace(/,/g, '')) <= 0) e.amount = 'Enter the amount, above zero.'
    if (v.notes.length > 1500) e.notes = 'Keep notes under 1,500 characters.'
    if (!v.consent) e.consent = 'Confirm that we may store this request.'
    return e
  }, [v, signedIn])
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setSessionEnded(false); setWrongCustomer(false); setErrors(problems)
    if (Object.keys(problems).length) { setError('Please check the highlighted fields.'); return }
    setBusy(true)
    const message = `FX quote request\nSell: ${v.from}\nBuy: ${v.to}\nAmount: ${v.amount.replace(/,/g, '')} ${v.from}\nPurpose: ${v.purpose}\n${v.notes.trim() ? `Notes: ${v.notes.trim()}` : ''}`.trim()
    try {
      const response = await fetch('/banking/support', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v.name, email: v.email, topic: 'FX quote', message, consent: v.consent, website: v.website, signedIn, customerId }) })
      const data = await response.json()
      if (data.sessionEnded) setSessionEnded(true)
      if (data.wrongCustomer) setWrongCustomer(true)
      if (!response.ok) { setErrors(data.errors ?? {}); throw new Error(data.error || 'Your request could not be sent.') }
      setReference(data.reference)
    } catch (err) { setError(err instanceof Error ? err.message : 'Please check your connection and try again.') } finally { setBusy(false) }
  }
  if (reference) return <div role="status" className="rounded-2xl border border-[#59b494] bg-[var(--mint)] p-6"><h3 className="text-2xl font-semibold">Quote request received.</h3><p className="mt-3 text-sm text-[var(--muted)]">Reference:</p><p className="mt-3 break-all font-mono text-lg font-semibold">{reference}</p></div>
  const err = (k: string) => errors[k] ? <p className="mt-1 text-xs text-[var(--danger)]">{errors[k]}</p> : null
  return <form onSubmit={submit} noValidate className="space-y-5 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-6 md:p-8">
    <div><h2 className="text-xl font-semibold">Request an FX quote</h2><p className="mt-2 text-sm text-[var(--muted)]">Never include passwords, card numbers or ID document details.</p></div>
    {sessionEnded && <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">Your session ended. <button type="button" className="font-semibold underline" onClick={() => { if (customerId === undefined || !signInAgain('fxquote', customerId, { from: v.from, to: v.to, amount: v.amount, purpose: v.purpose, notes: v.notes }, 'fx')) { setSessionEnded(false); setError('Your request could not be kept. Copy it, then sign in again.') } }}>Sign in again</button> to send this. Your request is kept.</p>}
    {wrongCustomer && <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">You are signed in as someone else now. <button type="button" className="font-semibold underline" onClick={() => { if (customerId === undefined) return; void signOutAndBack('fxquote', customerId, { from: v.from, to: v.to, amount: v.amount, purpose: v.purpose, notes: v.notes }, 'fx').then(ok => { if (!ok) { setWrongCustomer(false); setError('Could not sign out. Copy your request, then sign out from Profile.') } }) }}>Sign out</button>, then sign in to your account. Your request is kept for you.</p>}
    {error && !sessionEnded && !wrongCustomer && <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">{error}</p>}
    <div className="grid gap-5 sm:grid-cols-2">
      {!signedIn && <><Field id="fxq-name" label="Name" value={v.name} onChange={x => patch('name', x)} error={errors.name} autoComplete="name" />
      <Field id="fxq-email" type="email" label="Email" value={v.email} onChange={x => patch('email', x)} error={errors.email} autoComplete="email" /></>}
      <Select id="fxq-from" label="Sell" value={v.from} onChange={x => patch('from', x)} />
      <div><Select id="fxq-to" label="Buy" value={v.to} onChange={x => patch('to', x)} />{err('to')}</div>
      <Field id="fxq-amount" label={`Amount in ${v.from}`} value={v.amount} onChange={x => patch('amount', x)} error={errors.amount} inputMode="decimal" autoComplete="off" />
      <div><label htmlFor="fxq-purpose" className="sr-only">Purpose</label><select id="fxq-purpose" className="field" value={v.purpose} onChange={e => patch('purpose', e.target.value)}>{purposes.map(p => <option key={p} value={p}>Purpose · {p}</option>)}</select></div>
    </div>
    <div><label htmlFor="fxq-notes" className="sr-only">Notes (optional)</label><textarea id="fxq-notes" placeholder="Notes (optional)" className="field min-h-24 resize-y" value={v.notes} onChange={e => patch('notes', e.target.value)} />{err('notes')}</div>
    <div className="hidden" aria-hidden="true"><label htmlFor="fxq-website">Leave this blank</label><input id="fxq-website" tabIndex={-1} autoComplete="off" value={v.website} onChange={e => patch('website', e.target.value)} /></div>
    <label className="flex min-h-12 items-start gap-3 text-sm leading-6"><input type="checkbox" checked={v.consent} onChange={e => patch('consent', e.target.checked)} className="mt-1" />I agree my request and contact details may be stored for review.</label>{err('consent')}
    <button className={buttonClass} type="submit" disabled={busy}>{busy ? 'Sending securely…' : 'Request a quote →'}</button>
  </form>
}

function Headline() {
  const { state } = useRates()
  const { home, name } = useHome()
  const r = state.status === 'ok' ? crossRate(state.data.usdRates, 'USD', home) : null
  return <div className="rounded-3xl bg-[#0B1F3A] p-6 text-white ring-1 ring-white/10 md:p-8" aria-live="polite">
    <p className="text-sm text-white/70">US dollar in {name}</p>
    <p className="mt-2 text-6xl font-semibold tracking-tight tabular-nums md:text-7xl">{r ? rateText(r) : <span className="text-white/30">––.––</span>}</p>
    <p className="mt-3 text-sm text-white/70">{r && state.status === 'ok' ? `1 USD · updated ${ago(state.data.updatedAt)}` : state.status === 'error' ? 'Rates are not available right now' : 'Loading the latest rate'}</p>
  </div>
}

export default function FxPage({ go }: { go: (page: string) => void }) {
  const { home } = useHome()
  const steps = [['Check the reference rate', 'Mid-market, with the time of the latest update shown.'], ['Request a quote', 'Say what you sell, what you buy and how much.'], ['Treasury reviews it', 'A person reads your request and replies.'], ['Dealing with our treasury team', 'We confirm the rate and fees in your quote before you accept. Nothing is bought or sold until you accept it.']]
  return <>
    <section className="bg-[var(--hero)]"><div className="section grid items-center gap-10 !py-14 lg:grid-cols-[1.2fr_.8fr]"><div><h1 className="max-w-[640px] text-[40px] leading-[1.05] font-semibold tracking-[-1.5px] md:text-[56px]">Know the rate before you move money.</h1><p className="mt-5 max-w-[560px] text-lg leading-8 text-[var(--muted)]">See where the {home === 'ZAR' ? 'rand' : 'kwacha'} stands against the currencies {home === 'ZAR' ? 'South African' : 'Zambian'} businesses use most, then ask our treasury team for a quote.</p><div className="mt-7 flex flex-wrap gap-3"><a href="#fx-convert" className="inline-flex min-h-12 items-center rounded-xl bg-[#14C38E] px-5 text-sm font-semibold text-[#0B1F3A] transition hover:bg-[#42d3a7]">Convert an amount</a><a href="#fx-quote" className="inline-flex min-h-12 items-center rounded-xl border border-[var(--line)] px-5 text-sm font-semibold transition hover:border-[var(--green)]">Request a quote</a></div></div><Headline /></div></section>
    <section id="fx-convert" className="section grid items-start gap-6 lg:grid-cols-[1.1fr_.9fr]"><Converter /><RateBoard /></section>
    <section id="fx-quote" className="section !pt-0 grid items-start gap-10 lg:grid-cols-[.8fr_1.2fr]">
      <div><h2 className="text-[32px] leading-tight font-semibold tracking-[-1px]">Rates today, deals with our treasury team</h2>
        <ol className="mt-6 space-y-5">{steps.map(([t, d], i) => <li key={t} className="flex gap-4"><span aria-hidden="true" className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${i < 3 ? 'bg-[var(--mint)] text-[var(--green)]' : 'bg-[#0B1F3A] text-white'}`}>{i + 1}</span><span className="text-sm leading-6 text-[var(--muted)]"><b className="block text-base text-[var(--text)]">{t}</b>{d}</span></li>)}</ol>
        <button className="mt-7 min-h-11 text-sm font-semibold text-[var(--green)] underline underline-offset-4" onClick={() => go('Onboarding')}>Open an application</button></div>
      <QuoteForm />
    </section>
  </>
}
