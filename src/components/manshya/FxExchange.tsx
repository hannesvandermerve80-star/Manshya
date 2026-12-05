'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { fxCurrencies, crossRate, type FxSnapshot } from '@/lib/fx'

const buttonClass = 'inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] transition hover:bg-[#42d3a7] disabled:cursor-wait disabled:opacity-60'
const names = Object.fromEntries(fxCurrencies)
const fmt = (n: number, max = 2) => n.toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: max })
const rateText = (n: number) => n >= 100 ? fmt(n, 2) : n >= 1 ? fmt(n, 4) : n.toLocaleString('en-ZM', { maximumSignificantDigits: 5 })
const when = (iso: string) => new Date(iso).toLocaleString('en-ZM', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lusaka' })
const majors = [['USD', 'ZMW'], ['EUR', 'ZMW'], ['GBP', 'ZMW'], ['ZAR', 'ZMW'], ['CNY', 'ZMW'], ['AED', 'ZMW']] as const

/** One shared request for every component on the page, kept for a minute so remounting never hammers the endpoint. */
let shared: { at: number; promise: Promise<FxSnapshot> } | null = null
function loadRates(force = false) {
  if (force || !shared || Date.now() - shared.at > 60_000) {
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
  return { state, retry: () => { setState({ status: 'loading' }); setTick(t => t + 1) } }
}

function Select({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return <div><label htmlFor={id} className="text-sm font-medium">{label}</label><select id={id} className="field mt-2" value={value} onChange={e => onChange(e.target.value)}>{fxCurrencies.map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}</select></div>
}

export function RateStatus({ state, retry }: { state: ReturnType<typeof useRates>['state']; retry: () => void }) {
  if (state.status === 'loading') return <p role="status" className="text-sm text-[var(--muted)]">Loading reference rates…</p>
  if (state.status === 'error') return <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">Reference rates are not available right now. We do not show estimated numbers. <button className="ms-1 min-h-11 underline underline-offset-4" onClick={retry}>Try again</button></p>
  return <p className="text-xs leading-5 text-[var(--muted)]">Reference rates as of {when(state.data.updatedAt)} (Lusaka time){state.data.stale ? '. The latest refresh failed, so these may be a little out of date' : ''}.</p>
}

export function Converter() {
  const { state, retry } = useRates()
  const [amount, setAmount] = useState('1000'), [from, setFrom] = useState('USD'), [to, setTo] = useState('ZMW')
  const value = Number(amount.replace(/,/g, ''))
  const valid = amount.trim() !== '' && /^\d{1,12}(\.\d{1,2})?$/.test(amount.replace(/,/g, '')) && value > 0
  const rate = state.status === 'ok' ? crossRate(state.data.usdRates, from, to) : null
  const result = valid && rate ? value * rate : null
  return <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm md:p-6">
    <h2 className="text-xl font-semibold">Currency converter</h2>
    <div className="mt-4 grid items-end gap-x-3 gap-y-1 sm:grid-cols-[1fr_auto_1fr]">
      <div className="sm:col-span-3"><label htmlFor="fx-amount" className="text-sm font-medium">Amount</label><input id="fx-amount" className={`field mt-2 ${amount && !valid ? '!border-[var(--danger)]' : ''}`} inputMode="decimal" autoComplete="off" value={amount} onChange={e => setAmount(e.target.value)} aria-invalid={amount !== '' && !valid} aria-describedby="fx-amount-help" /><p id="fx-amount-help" className={`mt-1 min-h-4 text-xs ${amount && !valid ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`}>{amount && !valid ? 'Enter a number above zero, up to two decimals.' : ''}</p></div>
      <Select id="fx-from" label="From" value={from} onChange={setFrom} />
      <button type="button" aria-label="Swap currencies" className="min-h-11 min-w-11 justify-self-center min-w-11 mb-0 rounded-xl border border-[var(--line)] text-lg hover:border-[var(--green)] sm:mb-0.5" onClick={() => { setFrom(to); setTo(from) }}>⇄</button>
      <Select id="fx-to" label="To" value={to} onChange={setTo} />
    </div>
    <div className="mt-2 rounded-xl bg-[var(--mint)] p-5" aria-live="polite">
      {result !== null && rate ? <><p className="text-sm text-[var(--muted)]">{fmt(value)} {from} ({names[from]}) is about</p><p className="mt-1 text-3xl font-semibold tracking-tight">{fmt(result)} {to}</p><p className="mt-2 text-sm text-[var(--muted)]">1 {from} = {rateText(rate)} {to} · 1 {to} = {rateText(1 / rate)} {from}</p></> : <p className="text-sm text-[var(--muted)]">{state.status === 'ok' ? (from === to ? 'Choose two different currencies to compare.' : 'Enter an amount to see the reference value.') : 'The reference value appears here once rates load.'}</p>}
    </div>
    <div className="mt-3"><RateStatus state={state} retry={retry} /></div>
    <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Mid-market reference rates only. They are not an offer, and the rate we quote you for a deal will differ and is confirmed on your quote. No money moves from this page.</p>
  </div>
}

export function RateBoard() {
  const { state, retry } = useRates()
  return <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
    <h2 className="text-xl font-semibold">Kwacha reference rates</h2>
    {state.status === 'ok' ? <table className="mt-4 w-full text-sm"><caption className="sr-only">Zambian kwacha per one unit of each currency</caption><thead><tr className="border-b border-[var(--line)] text-start text-xs text-[var(--muted)]"><th scope="col" className="py-2 text-start font-medium">Currency</th><th scope="col" className="py-2 text-end font-medium">1 unit buys (ZMW)</th><th scope="col" className="py-2 text-end font-medium">1 ZMW buys</th></tr></thead>
      <tbody>{majors.map(([c, z]) => { const r = crossRate(state.data.usdRates, c, z); return r ? <tr key={c} className="border-b border-[var(--line)] last:border-0"><th scope="row" className="py-3 text-start font-medium">{c} <span className="font-normal text-[var(--muted)]">{names[c]}</span></th><td className="py-3 text-end tabular-nums">{rateText(r)}</td><td className="py-3 text-end tabular-nums">{rateText(1 / r)} {c}</td></tr> : null })}</tbody></table> : null}
    <div className="mt-3"><RateStatus state={state} retry={retry} /></div>
  </div>
}

type Quote = { name: string; email: string; from: string; to: string; amount: string; purpose: string; notes: string; consent: boolean; website: string }
const purposes = ['Paying a supplier abroad', 'Receiving export income', 'Investment or savings', 'Personal or family transfer', 'Other']

export function QuoteForm() {
  const [v, setV] = useState<Quote>({ name: '', email: '', from: 'USD', to: 'ZMW', amount: '', purpose: purposes[0], notes: '', consent: false, website: '' })
  const [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [error, setError] = useState(''), [reference, setReference] = useState('')
  const patch = (k: keyof Quote, x: string | boolean) => { setV(p => ({ ...p, [k]: x })); setErrors(e => ({ ...e, [k]: '' })) }
  const problems = useMemo(() => {
    const e: Record<string, string> = {}
    if (v.name.trim().length < 2 || v.name.length > 100) e.name = 'Enter your name (2–100 characters).'
    if (v.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) e.email = 'Enter a valid email address.'
    if (v.from === v.to) e.to = 'Choose two different currencies.'
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(v.amount.replace(/,/g, '')) || Number(v.amount.replace(/,/g, '')) <= 0) e.amount = 'Enter the amount, above zero.'
    if (v.notes.length > 1500) e.notes = 'Keep notes under 1,500 characters.'
    if (!v.consent) e.consent = 'Confirm that we may store this request.'
    return e
  }, [v])
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setErrors(problems)
    if (Object.keys(problems).length) { setError('Please check the highlighted fields.'); return }
    setBusy(true)
    const message = `FX quote request\nSell: ${v.from}\nBuy: ${v.to}\nAmount: ${v.amount.replace(/,/g, '')} ${v.from}\nPurpose: ${v.purpose}\n${v.notes.trim() ? `Notes: ${v.notes.trim()}` : ''}`.trim()
    try {
      const response = await fetch('/banking/support', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: v.name, email: v.email, topic: 'FX quote', message, consent: v.consent, website: v.website }) })
      const data = await response.json()
      if (!response.ok) { setErrors(data.errors ?? {}); throw new Error(data.error || 'Your request could not be sent.') }
      setReference(data.reference)
    } catch (err) { setError(err instanceof Error ? err.message : 'Please check your connection and try again.') } finally { setBusy(false) }
  }
  if (reference) return <div role="status" className="rounded-2xl border border-[#59b494] bg-[var(--mint)] p-6"><h3 className="text-2xl font-semibold">Quote request received.</h3><p className="mt-3 text-sm leading-7 text-[var(--muted)]">Saved for our treasury staff to review. Keep this reference:</p><p className="mt-3 break-all font-mono text-lg font-semibold">{reference}</p><p className="mt-3 text-sm leading-6 text-[var(--muted)]">This is a request, not a deal: nothing is bought or sold until a quote is accepted, and we cannot deal in foreign exchange until our banking licence is in place.</p></div>
  const err = (k: string) => errors[k] ? <p className="mt-1 text-xs text-[var(--danger)]">{errors[k]}</p> : null
  return <form onSubmit={submit} noValidate className="space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 md:p-6">
    <div><h2 className="text-xl font-semibold">Request an FX quote</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Tell us what you need to exchange. Our treasury staff review requests. Do not include card numbers, passwords or identity documents.</p></div>
    {error && <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">{error}</p>}
    <div className="grid gap-5 sm:grid-cols-2">
      <div><label htmlFor="fxq-name" className="text-sm font-medium">Your name *</label><input id="fxq-name" className="field mt-2" autoComplete="name" value={v.name} onChange={e => patch('name', e.target.value)} />{err('name')}</div>
      <div><label htmlFor="fxq-email" className="text-sm font-medium">Email address *</label><input id="fxq-email" type="email" className="field mt-2" autoComplete="email" value={v.email} onChange={e => patch('email', e.target.value)} />{err('email')}</div>
      <Select id="fxq-from" label="You sell" value={v.from} onChange={x => patch('from', x)} />
      <div><Select id="fxq-to" label="You buy" value={v.to} onChange={x => patch('to', x)} />{err('to')}</div>
      <div><label htmlFor="fxq-amount" className="text-sm font-medium">Amount you sell ({v.from}) *</label><input id="fxq-amount" className="field mt-2" inputMode="decimal" autoComplete="off" value={v.amount} onChange={e => patch('amount', e.target.value)} />{err('amount')}</div>
      <div><label htmlFor="fxq-purpose" className="text-sm font-medium">Purpose</label><select id="fxq-purpose" className="field mt-2" value={v.purpose} onChange={e => patch('purpose', e.target.value)}>{purposes.map(p => <option key={p}>{p}</option>)}</select></div>
    </div>
    <div><label htmlFor="fxq-notes" className="text-sm font-medium">Anything else (optional)</label><textarea id="fxq-notes" className="field mt-2 min-h-24 resize-y" value={v.notes} onChange={e => patch('notes', e.target.value)} />{err('notes')}</div>
    <div className="hidden" aria-hidden="true"><label htmlFor="fxq-website">Leave this blank</label><input id="fxq-website" tabIndex={-1} autoComplete="off" value={v.website} onChange={e => patch('website', e.target.value)} /></div>
    <label className="flex min-h-12 items-start gap-3 text-sm leading-6"><input type="checkbox" checked={v.consent} onChange={e => patch('consent', e.target.checked)} className="mt-1" />I agree that this request and my contact details may be stored for authorised staff to review.</label>{err('consent')}
    <button className={buttonClass} type="submit" disabled={busy}>{busy ? 'Sending securely…' : 'Request a quote →'}</button>
  </form>
}

export default function FxPage({ go }: { go: (page: string) => void }) {
  return <>
    <section className="bg-[var(--hero)]"><div className="section !py-14"><p className="eyebrow">TREASURY AND FX</p><h1 className="mt-4 max-w-[760px] text-[40px] leading-tight font-semibold tracking-[-1.5px] md:text-[56px]">Know the rate before you move money.</h1><p className="mt-5 max-w-[640px] text-lg leading-8 text-[var(--muted)]">See where the kwacha stands against the currencies Zambian businesses use most, and ask our treasury team for a quote.</p></div></section>
    <section className="section grid items-start gap-8 lg:grid-cols-[1.15fr_.85fr]"><Converter /><RateBoard /></section>
    <section className="section !pt-0 grid items-start gap-8 lg:grid-cols-[.8fr_1.2fr]">
      <div><p className="eyebrow">HOW IT WORKS</p><h2 className="mt-3 text-[32px] leading-tight font-semibold tracking-[-1px]">Rates today, dealing once we are licensed</h2>
        <ol className="mt-5 space-y-3 text-sm leading-6 text-[var(--muted)]"><li><b className="text-[var(--text)]">1. Check the reference rate.</b> Mid-market, refreshed about every 30 minutes.</li><li><b className="text-[var(--text)]">2. Request a quote.</b> Say what you sell, what you buy and how much.</li><li><b className="text-[var(--text)]">3. Treasury reviews it.</b> A person reads your request and replies.</li><li><b className="text-[var(--text)]">4. Dealing follows our licence.</b> Our banking licence registration is in progress. Until it is granted we cannot buy or sell foreign exchange for you.</li></ol>
        <button className="mt-6 min-h-11 text-sm font-semibold text-[var(--green)] underline underline-offset-4" onClick={() => go('Onboarding')}>Open an application</button></div>
      <QuoteForm />
    </section>
  </>
}
