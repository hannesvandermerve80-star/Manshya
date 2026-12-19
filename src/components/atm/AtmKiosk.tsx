'use client'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { formatMoney } from '@/lib/money'
import { formatLedgerAmount, isLedgerCurrency } from '@/lib/currency'
import { isLang, LANGUAGES, translate, type Lang } from './i18n'
import { getDevice, NO_NOTES, NOTE_DENOMINATIONS, type DispenseOutcome, type Notes } from './device'
import './atm.css'

type Cfg = { terminal: { terminalId: string; name: string; city: string }; acceptsDeposits: boolean; cash: Record<string, number>; banking: boolean; languages?: string[]; limits: { perWithdrawal: number; perDay: number; minimum: number; perDeposit: number } }
type Session = { token: string; name: string; account: { number: string; label: string } }
type Receipt = { title: string; rows: [string, string][] }
type Screen = 'pair' | 'booting' | 'down' | 'welcome' | 'code' | 'menu' | 'w-currency' | 'w-pick' | 'w-other' | 'w-notes' | 'w-confirm' | 'working' | 'take' | 'balance' | 'statement' | 'dep' | 't-to' | 't-amount' | 't-confirm' | 'ask' | 'bye'
const KEY = 'manshya.atm.key'
const kw = (n: number) => formatMoney(n)
/** An amount in any currency the machine handles (kwacha in the usual K style). */
const fmt = (n: number, c: string) => (c === 'ZMW' || !isLedgerCurrency(c) ? kw(n) : formatLedgerAmount(n, c))
const symbolOf = (c: string) => ({ ZMW: 'K', ZAR: 'R', USD: 'US$', EUR: '€', GBP: '£', CHF: 'CHF ' } as Record<string, string>)[c] ?? `${c} `
const notesText = (n: Record<string, number>, c: string) => Object.entries(n).filter(([, k]) => k > 0).sort((x, y) => Number(y[0]) - Number(x[0])).map(([d, k]) => `${k} × ${symbolOf(c)}${d}`).join(' + ')
type CashCurrency = { currency: string; name: string; symbol: string; denominations: number[]; step: number; available: boolean; reason: string | null; converted: boolean }
type CashList = { accountCurrency: string; currencies: CashCurrency[]; quoteSeconds: number; maxNotes: number }
type Quote = { quote: string; expiresAt: string; cashCurrency: string; accountCurrency: string; cashAmount: number; notes: Record<string, number>; notesLabel: string; rate: string; inverseRate: string; cost: number; fxFee: number; atmFee: number; debitAmount: number; converted: boolean; options?: { notes: Record<string, number>; label: string }[] }
const stamp = () => new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

class CallError extends Error { constructor(message: string, readonly status: number) { super(message) } }
async function call<T = Record<string, any>>(key: string, op: string, body: object = {}): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await fetch(`/atm-api/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new CallError(data.error || 'The ATM could not complete that.', res.status)
  return data as T
}

const campaigns = [
  { image: '/atm/everyday-confidence.png', alt: 'Zambian entrepreneur walking through a modern business district', tag: 'BANKING FOR AMBITION', title: 'Make every move count.', copy: 'Simple tools, secure access and a bank built to move at your pace.', accent: 'Manshya Business' },
  { image: '/atm/global-access.png', alt: 'Zambian traveller walking through a modern airport', tag: 'GLOBAL CARD ACCESS', title: 'Your world. Within reach.', copy: 'Use eligible global cards with confidence, wherever your journey takes you.', accent: 'Travel with confidence' },
  { image: '/atm/digital-family.png', alt: 'Zambian family enjoying digital banking together at home', tag: 'MANSHYA DIGITAL', title: 'Banking that brings life closer.', copy: 'Stay connected to the people and possibilities that matter most.', accent: 'Simple. Secure. Together.' },
] as const
const SLIDE_MS = 6500

function Icon({ name, size = 24 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    banknote: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M17 14h.01" /><circle cx="12" cy="12" r="2.5" /></>,
    deposit: <path d="M4 15v4h16v-4M12 4v11M8 11l4 4 4-4" />,
    wallet: <><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H18v4H6.5a2.5 2.5 0 0 0 0 5H20v6H6a2 2 0 0 1-2-2Z" /><path d="M16 10h4v5h-4a2.5 2.5 0 0 1 0-5Z" /></>,
    receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2Z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
    transfer: <path d="m7 7 4-4 4 4M11 3v13M17 17l-4 4-4-4M13 21V8" />,
    phone: <><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M10 5h4M11 18h2" /></>,
    shield: <><path d="M12 3 4.5 6v5c0 4.8 3.2 8.1 7.5 10 4.3-1.9 7.5-5.2 7.5-10V6Z" /><path d="m9 12 2 2 4-4" /></>,
    arrow: <path d="M5 12h14M14 7l5 5-5 5" />, back: <path d="m15 18-6-6 6-6" />, close: <path d="m6 6 12 12M18 6 6 18" />,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.7 2.7 0 1 1 3.3 2.6c-.8.3-.8.9-.8 1.4M12 17h.01" /></>,
    eye: <><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.5" /></>,
    check: <path d="m5 12 4 4L19 6" />, print: <path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7Z" />,
    access: <><circle cx="12" cy="4.5" r="2" /><path d="M5 8h14M12 7v14M8 21l4-7 4 7" /></>,
    alert: <path d="M12 3 2.5 20h19ZM12 9v5M12 17h.01" />, chevron: <path d="m9 18 6-6-6-6" />,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}
function Logo({ compact = false }: { compact?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <div className={`atm-logo ${compact ? 'compact' : ''}`}><img src={compact ? '/atm/manshya-mark.png' : '/atm/manshya-wordmark.png'} alt="Manshya" width={compact ? 42 : 156} height={compact ? 41 : 40} /></div>
}

/** The sliding hero campaigns from the design. Advances every 6.5 s, pauses on touch or focus, and respects reduced motion. */
function Campaigns({ compact = false }: { compact?: boolean }) {
  const [i, setI] = useState(0), [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => setI(c => (c + 1) % campaigns.length), SLIDE_MS)
    return () => clearInterval(t)
  }, [paused, i])
  const to = (n: number) => setI((n + campaigns.length) % campaigns.length)
  return <section className={`atm-campaigns ${compact ? 'compact' : ''}`} aria-roledescription="carousel" aria-label="Manshya Bank campaigns"
    onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={() => setPaused(false)}>
    {!compact && <div className="atm-campaign-brand"><span>Welcome to</span><strong>Manshya Bank</strong></div>}
    {campaigns.map((c, n) => <article className={`atm-slide ${i === n ? 'active' : ''}`} aria-hidden={i !== n} key={c.title}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.image} alt={c.alt} loading={n === 0 ? 'eager' : 'lazy'} />
      <div className="atm-shade" />
      <div className="atm-campaign-copy"><span className="atm-campaign-tag"><i />{c.tag}</span>{compact ? <h2>{c.title}</h2> : <h1>{c.title}</h1>}{!compact && <p>{c.copy}</p>}<b>{c.accent}<Icon name="arrow" size={17} /></b></div>
    </article>)}
    <div className="atm-campaign-controls">
      <button className="atm-campaign-arrow" aria-label="Previous campaign" onClick={() => to(i - 1)}><Icon name="back" size={19} /></button>
      <div className="atm-dots" role="tablist" aria-label="Choose campaign">{campaigns.map((c, n) => <button key={c.title} role="tab" aria-selected={i === n} aria-label={`Show campaign ${n + 1}: ${c.title}`} className={i === n ? 'active' : ''} onClick={() => setI(n)}><i /></button>)}</div>
      <button className="atm-campaign-arrow" aria-label="Next campaign" onClick={() => to(i + 1)}><Icon name="arrow" size={19} /></button>
    </div>
    {!compact && <div className="atm-campaign-security"><Icon name="shield" size={17} /><span>Protected by Manshya Secure</span></div>}
  </section>
}

function Keypad({ value, onChange, max, allowZero = true }: { value: string; onChange: (v: string) => void; max: number; allowZero?: boolean }) {
  const press = (d: string) => { if (value.length < max && !(value === '' && d === '0' && !allowZero)) onChange(value + d) }
  return <div className="atm-keypad" role="group" aria-label="Number keys">
    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} onClick={() => press(d)}>{d}</button>)}
    <button className="alt" onClick={() => onChange('')} aria-label="Clear">Clear</button><button onClick={() => press('0')}>0</button><button className="alt" onClick={() => onChange(value.slice(0, -1))} aria-label="Delete last digit">⌫</button>
  </div>
}

export default function AtmKiosk() {
  const [lang, setLang] = useState<Lang>('en')
  const [key, setKey] = useState(''), [cfg, setCfg] = useState<Cfg | null>(null), [screen, setScreen] = useState<Screen>('booting'), [large, setLarge] = useState(false), [contrast, setContrast] = useState(false), [showBal, setShowBal] = useState(true)
  /** Languages this ATM offers (English always first). */
  const offered: Lang[] = ['en', ...((cfg?.languages ?? []).filter(isLang).filter(l => l !== 'en'))]
  const t = (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars)
  const [session, setSession] = useState<Session | null>(null), [bal, setBal] = useState<number | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [qr, setQr] = useState<{ code: string; img: string } | null>(null), [typed, setTyped] = useState(''), [codePin, setCodePin] = useState(''), [askPin, setAskPin] = useState(false), [amount, setAmount] = useState(''), [to, setTo] = useState(''), [toName, setToName] = useState('')
  const [notes, setNotes] = useState<Notes | null>(null), [payRef, setPayRef] = useState(''), [receipt, setReceipt] = useState<Receipt | null>(null), [entries, setEntries] = useState<{ date: string; text: string; direction: string; amount: number }[]>([])
  const [codeNotes, setCodeNotes] = useState<'any' | 'large' | 'small'>('any')
  const [cashList, setCashList] = useState<CashList | null>(null), [cashCur, setCashCur] = useState('ZMW'), [quote, setQuote] = useState<Quote | null>(null), [quoteOptions, setQuoteOptions] = useState<{ notes: Record<string, number>; label: string }[]>([]), [mix, setMix] = useState<Record<string, number> | null>(null), [now, setNow] = useState(() => Date.now()), [paidCur, setPaidCur] = useState('ZMW')
  const [dep, setDep] = useState<Notes>({ ...NO_NOTES }), [idle, setIdle] = useState(0), [tKey, setTKey] = useState(() => crypto.randomUUID()), [pairKey, setPairKey] = useState('')
  const last = useRef(Date.now()), device = useRef(getDevice())
  const touch = useCallback(() => { last.current = Date.now(); setIdle(0) }, [])

  const run = useCallback(async <T,>(op: string, body: object = {}): Promise<T> => call<T>(key, op, { ...body, ...(session ? { session: session.token } : {}) }), [key, session])
  const reset = useCallback(() => { setSession(null); setBal(null); setError(''); setTyped(''); setAmount(''); setTo(''); setToName(''); setNotes(null); setReceipt(null); setEntries([]); setDep({ ...NO_NOTES }); setCashList(null); setQuote(null); setQuoteOptions([]); setMix(null); setLang('en'); setTKey(crypto.randomUUID()); setScreen('welcome') }, [])
  const finish = useCallback(async () => { try { if (session) await run('end-session') } catch { /* already ended */ } reset() }, [run, session, reset])

  // Boot: use the saved terminal key, or ask for one.
  useEffect(() => {
    try { setLarge(window.localStorage.getItem('manshya.atm.large') === '1') } catch { /* ignore */ }
    let saved = ''; try { saved = window.localStorage.getItem(KEY) ?? '' } catch { /* ignore */ }
    if (!saved) { setScreen('pair'); return }
    setKey(saved)
  }, [])
  const connect = useCallback(async (k: string) => {
    try { const c = await call<Cfg>(k, 'heartbeat', { version: 'kiosk-1' }); setCfg(c); setScreen(s => (s === 'booting' || s === 'down' || s === 'pair') ? 'welcome' : s); return true }
    catch (e) { if (e instanceof CallError && e.status === 401) { try { window.localStorage.removeItem(KEY) } catch { /* ignore */ } setKey(''); setScreen('pair'); setError('This terminal key was not accepted.') } else setScreen(s => s === 'booting' || s === 'welcome' ? 'down' : s); return false }
  }, [])
  useEffect(() => { if (!key) return; void connect(key); const t = setInterval(() => void connect(key), 60_000); return () => clearInterval(t) }, [key, connect])
  useEffect(() => { if (screen !== 'down' || !key) return; const t = setInterval(() => void connect(key), 10_000); return () => clearInterval(t) }, [screen, key, connect])

  // Welcome: show a login QR code and wait for the customer to approve it in the app.
  useEffect(() => {
    if (screen !== 'welcome' || !key) return
    let stop = false, code = ''
    const start = async () => {
      try {
        const r = await call<{ code: string; qr: string }>(key, 'qr-start'); code = r.code
        const img = await (await import('qrcode')).toDataURL(r.qr, { margin: 1, width: 340, errorCorrectionLevel: 'M', color: { dark: '#0b1f3a', light: '#ffffff' } })
        if (!stop) setQr({ code: r.code, img })
      } catch { if (!stop) setScreen('down') }
    }
    void start()
    const poll = setInterval(async () => {
      if (stop || !code) return
      try {
        const s = await call<{ status: string; session?: string; customer?: { name: string }; account?: { number: string; label: string } }>(key, 'qr-status', { code })
        if (s.status === 'expired') { code = ''; setQr(null); void start() }
        else if (s.status === 'active' && s.session) { stop = true; setSession({ token: s.session, name: s.customer?.name ?? 'there', account: { number: s.account?.number ?? '', label: s.account?.label ?? 'Account' } }); touch(); setScreen('menu') }
      } catch { /* try again next tick */ }
    }, 1500)
    return () => { stop = true; clearInterval(poll) }
  }, [screen, key, touch])

  // Fresh available balance (funds reserved for card payments, withdrawal requests and bill payments excluded) when the
  // customer reaches the menu, which is where it is shown; the server refuses to pay out reserved funds.
  useEffect(() => { if (screen === 'menu' && session) void run<{ balance: number; available?: number }>('balance').then(r => setBal(r.available ?? r.balance)).catch(() => undefined) }, [screen, session, run])

  // Inactivity: warn after 45 seconds, end the session at 60.
  const inSession = !!session && !['welcome', 'pair', 'booting', 'down', 'bye', 'working', 'take'].includes(screen)
  useEffect(() => {
    if (!inSession) return
    const t = setInterval(() => { const s = Math.floor((Date.now() - last.current) / 1000); setIdle(s); if (s >= 60) void finish() }, 1000)
    return () => clearInterval(t)
  }, [inSession, finish])
  useEffect(() => { if (screen !== 'bye') return; const t = setTimeout(() => void finish(), 7000); return () => clearTimeout(t) }, [screen, finish])

  const fail = (e: unknown) => { setError(e instanceof Error ? e.message : 'Something went wrong.'); if (e instanceof CallError && e.status === 401) { setSession(null); setScreen('welcome') } }
  const goMenu = () => { setError(''); setAmount(''); setTyped(''); setTo(''); setToName(''); setScreen('menu') }

  async function payOut(reference: string, n: Record<string, number>, title: string, rows: [string, string][], total: number, currency = 'ZMW') {
    setScreen('working'); const notesOut = Object.fromEntries(Object.entries(n).map(([d, c]) => [d, Number(c) || 0])) as Notes; setNotes(notesOut); setPaidCur(currency)
    // Three outcomes (hal.ts): paid, not paid (no note left the cassettes: refunded at once), or unknown (left for staff).
    let out: DispenseOutcome = { result: 'unknown' }
    try { out = await device.current.dispenseCash(notesOut, currency) } catch (e) { out = { result: 'unknown', detail: e instanceof Error ? e.message.slice(0, 80) : 'device error' } }
    const ok = out.result === 'paid'
    // Report the outcome, retrying a short while. A payout the bank never hears about is flagged for staff to settle.
    // The customer is told the money is back only when the bank confirms the refund (reversed: true).
    let refunded = false
    const report = out.result === 'unknown' ? { reference, outcome: 'unknown', detail: out.detail } : { reference, dispensed: ok }
    for (let attempt = 0; attempt < 3; attempt++) {
      try { const r = await call<{ reversed?: boolean }>(key, 'withdraw-result', report); refunded = r.reversed === true; break }
      catch (e) { if (e instanceof CallError && e.status < 500) break; await new Promise(r => setTimeout(r, 1500 * (attempt + 1))) }
    }
    if (out.result === 'unknown') { setError(`We could not confirm that your cash was paid out. Our team will check the machine and return any money you did not receive. Keep this reference: ${reference}.`); setScreen(session ? 'menu' : 'welcome'); return }
    if (!ok) { setError(refunded ? 'We could not pay out your cash. The money taken from your account, fees included, has been returned.' : `We could not pay out your cash. Our team will check this payout and return any money taken. Keep this reference: ${reference}.`); setScreen(session ? 'menu' : 'welcome'); return }
    setReceipt({ title, rows: [...rows, ['Amount', fmt(total, currency)], ['Reference', reference]] }); setScreen('take')
  }
  /** Cash withdrawal starts with the banknote currencies this machine can pay; the customer chooses (never automatic). */
  async function startWithdrawal() {
    setBusy(true); setError('')
    try {
      const r = await run<CashList>('cash-currencies')
      setCashList(r); setQuote(null); setQuoteOptions([]); setMix(null); setAmount('')
      const usable = r.currencies.filter(c => c.available)
      if (!usable.length) { setError('This machine has no cash it can pay you right now. Please try another Manshya ATM.'); return }
      // Only the account's own currency and nothing else to offer: straight to the amount.
      if (r.currencies.length === 1 && usable[0].currency === r.accountCurrency) { setCashCur(usable[0].currency); setScreen('w-pick') } else setScreen('w-currency')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  /** A quote for the amount (fewest notes, or the notes chosen): rate, fees and total, locked for a short time. */
  async function getQuote(notesChosen?: Record<string, number>) {
    setBusy(true); setError('')
    try {
      const r = await run<Quote>('cash-quote', { currency: cashCur, amount: Number(amount), ...(notesChosen ? { notes: notesChosen } : {}) })
      setQuote(r); setNow(Date.now()); if (r.options) setQuoteOptions(r.options); setMix(null)
      if (screen !== 'w-notes' && screen !== 'w-confirm') setScreen('w-notes')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  async function withdrawQuoted() {
    if (!quote) return
    setBusy(true); setError('')
    try {
      const r = await run<{ reference: string; cashCurrency: string; cashAmount: number; notes: Record<string, number>; debitAmount: number; fxFee: number; atmFee: number; accountCurrency: string; balanceAfter: number }>('cash-withdraw', { quote: quote.quote })
      if (r.accountCurrency === 'ZMW') setBal(r.balanceAfter)
      const rows: [string, string][] = [['Account', session?.account.number ?? '']]
      if (quote.converted) rows.push(['Rate', `1 ${quote.cashCurrency} = ${Number(quote.inverseRate).toFixed(4)} ${quote.accountCurrency}`], ['Exchange fee', fmt(r.fxFee, r.accountCurrency)])
      rows.push(['ATM fee', fmt(r.atmFee, r.accountCurrency)], ['Total debit', fmt(r.debitAmount, r.accountCurrency)], ['Balance after', fmt(r.balanceAfter, r.accountCurrency)])
      setQuote(null); await payOut(r.reference, r.notes, 'Cash withdrawal', rows, r.cashAmount, r.cashCurrency)
    } catch (e) { fail(e); setQuote(null) } finally { setBusy(false) }
  }
  useEffect(() => { if (screen !== 'w-confirm' && screen !== 'w-notes') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [screen])
  // Cash Send: the 10-digit code, then the 4-digit withdrawal PIN from the sender. An older 8-digit code has no PIN.
  async function redeem() {
    if (typed.length === 10 && !askPin) { setError(''); setCodePin(''); setAskPin(true); return }
    setBusy(true); setError('')
    // The recipient's note preference: larger notes (K100, K200), smaller notes (K10 to K50), or any (fewest notes).
    const denominations = codeNotes === 'large' ? [200, 100] : codeNotes === 'small' ? [50, 20, 10] : undefined
    try { const r = await call<{ reference: string; amount: number; notes: Record<string, number> }>(key, 'cashcode-redeem', { code: typed, pin: codePin, ...(denominations ? { denominations } : {}) }); setTyped(''); setCodePin(''); setAskPin(false); setCodeNotes('any'); await payOut(r.reference, r.notes, 'Cash Send withdrawal', [], r.amount) }
    catch (e) {
      const message = e instanceof Error ? e.message : 'Something went wrong.'
      // The machine cannot pay in the notes chosen: nothing was used, keep the code and PIN and let them choose other notes.
      if (/Choose other notes/.test(message)) { setError(`${message} Or choose "Any notes".`); return }
      setError(message); setCodePin(''); if (!/PIN is not correct/.test(message)) { setTyped(''); setAskPin(false) }
    } finally { setBusy(false) }
  }
  async function deposit() {
    setBusy(true); setError('')
    try { const r = await run<{ reference: string; amount: number; balanceAfter: number }>('deposit', { notes: dep }); setBal(r.balanceAfter); setReceipt({ title: 'Cash deposit', rows: [['Account', session?.account.number ?? ''], ['Amount', kw(r.amount)], ['Balance after', kw(r.balanceAfter)], ['Reference', r.reference]] }); setScreen('ask') }
    catch (e) { fail(e) } finally { setBusy(false) }
  }
  async function lookup() { setBusy(true); setError(''); try { setToName((await run<{ name: string }>('lookup', { accountNumber: to })).name); setScreen('t-amount') } catch (e) { fail(e) } finally { setBusy(false) } }
  async function transfer() {
    setBusy(true); setError('')
    try { const r = await run<{ reference: string; amount: number; balanceAfter: number }>('transfer', { toAccountNumber: to, amount, idempotencyKey: tKey }); setBal(r.balanceAfter); setReceipt({ title: 'Money sent', rows: [['From', session?.account.number ?? ''], ['To', `${toName} · ${to.slice(0, 4)}••••${to.slice(-3)}`], ['Amount', kw(r.amount)], ['Balance after', kw(r.balanceAfter)], ['Reference', r.reference]] }); setScreen('ask') }
    catch (e) { fail(e); setScreen('t-amount') } finally { setBusy(false) }
  }
  const amountNgwee = Math.round((Number(amount) || 0) * 100)
  const rec = receipt
  const lim = cfg?.limits
  const curRow = cashList?.currencies.find(c => c.currency === cashCur)
  const step = curRow?.step ?? 10
  const own = !cashList || cashCur === cashList.accountCurrency
  // Same currency as the account: the kwacha limits shown apply; converted amounts are checked by the bank with fees.
  const amountOk = Number.isInteger(Number(amount)) && Number(amount) > 0 && Number(amount) % step === 0 && (!own || cashCur !== 'ZMW' || (amountNgwee >= (lim?.minimum ?? 0) && amountNgwee <= (lim?.perWithdrawal ?? Infinity) && (bal === null || amountNgwee <= bal)))
  const quoteLeft = quote ? Math.max(0, Math.ceil((Date.parse(quote.expiresAt) - now) / 1000)) : 0
  const mixTotal = (n: Record<string, number>) => Object.entries(n).reduce((t, [d, c]) => t + Number(d) * c, 0)
  const toggleLarge = () => setLarge(v => { const n = !v; try { window.localStorage.setItem('manshya.atm.large', n ? '1' : '0') } catch { /* ignore */ } return n })
  const err = error && <p className="atm-error" role="alert">{error}</p>
  const where = `${cfg?.terminal.name ?? 'ATM'}${cfg?.terminal.city ? ` · ${cfg.terminal.city}` : ''}`
  const goBack = (to: Screen) => () => { setError(''); setScreen(to) }
  const notesTotal = (n: Notes) => NOTE_DENOMINATIONS.reduce((sum, d) => sum + Number(d) * n[d], 0) * 100
  const depTotal = notesTotal(dep)
  const shell = (children: ReactNode, o: { title?: string; back?: () => void; cls?: string; foot?: ReactNode } = {}) => <div className={`atm-screen ${o.cls ?? ''}`}>
    <header className="atm-header">
      <div className="atm-header-side">{o.back && <button className="atm-icon-text" onClick={o.back}><Icon name="back" /> {t('Back')}</button>}</div>
      <Logo />
      <div className="atm-header-side end">{o.title && <span className="atm-secure-label"><Icon name="shield" size={17} /> {t(o.title)}</span>}
        <button className="atm-chip dark" aria-pressed={large} onClick={toggleLarge}>{t('Larger text')}</button>
        {inSession && <button className="atm-exit" onClick={() => void finish()}>{t('Finish')} <Icon name="close" size={18} /></button>}</div>
    </header>
    {children}
    <div className="atm-security-footer">{o.foot ?? <><Icon name="shield" size={17} /> Your banking session is encrypted and protected</>}</div>
  </div>

  return <main lang={lang} className={`atm ${large ? 'atm-large' : ''} ${contrast ? 'atm-contrast' : ''}`} onPointerDown={touch}>
    {screen === 'booting' && shell(<div className="atm-center-stage"><div className="atm-spin" /><h1>Starting up…</h1></div>)}
    {screen === 'down' && shell(<div className="atm-center-stage"><div className="atm-state-mark warn"><Icon name="alert" size={40} /></div><span className="atm-label">OUT OF SERVICE</span><h1>This machine is not available.</h1><p>Please use another Manshya ATM or the Manshya app. We are sorry for the inconvenience.</p></div>)}
    {screen === 'pair' && shell(<form className="atm-center-stage atm-pair" onSubmit={async e => { e.preventDefault(); setBusy(true); if (await connect(pairKey.trim())) { try { window.localStorage.setItem(KEY, pairKey.trim()) } catch { /* ignore */ } setKey(pairKey.trim()); setPairKey(''); setError('') } else setError('That key was not accepted. Check it and try again.'); setBusy(false) }}>
      <span className="atm-label">FOR MANSHYA STAFF</span><h1>Connect this terminal</h1><p>Enter the terminal key that was set for this machine in the admin panel.</p>{err}
      <input type="password" autoComplete="off" value={pairKey} onChange={e => setPairKey(e.target.value)} aria-label="Terminal key" /><button className="atm-primary" disabled={busy || pairKey.trim().length < 32}>{busy ? 'Connecting…' : 'Connect'} <Icon name="arrow" /></button></form>)}

    {screen === 'welcome' && <div className="atm-welcome">
      <div className="atm-ambient one" /><div className="atm-ambient two" />
      <header className="atm-welcome-header"><Logo /><div className="atm-welcome-tools"><button onClick={toggleLarge} aria-pressed={large}><Icon name="access" size={19} />{t('Larger text')}</button><button onClick={() => setContrast(v => !v)} aria-pressed={contrast}><Icon name="eye" size={19} />High contrast</button></div></header>
      <div className="atm-welcome-main">
        <Campaigns />
        <section className="atm-start-card">
          <div className="atm-start-eyebrow"><span>{where}</span><i />{t('Available now')}</div>
          <div className="atm-qr-visual" aria-label="Login code">{qr ? <><img src={qr.img} alt="QR code to start an ATM session from the Manshya app" width={190} height={190} /><span>{t('SCAN WITH THE MANSHYA APP')}</span></> : <div className="atm-spin" />}</div>
          <div className="atm-start-copy"><span>{t('SECURE SELF-SERVICE BANKING')}</span><h2>{t('Ready when you are.')}</h2><p>{t('Open the app, go to Transact, then Use an ATM. Scan this code and approve with your password. No card or PIN needed.')}</p></div>
          {err}
          <button className="atm-primary" onClick={() => { setError(''); setTyped(''); setCodePin(''); setAskPin(false); setScreen('code') }}>{t('I have a Cash Send code')} <Icon name="arrow" /></button>
          {offered.length > 1 && <div className="atm-lang" role="group" aria-label={t('Choose language')}>{offered.map(l => <button key={l} lang={l} aria-pressed={lang === l} className={lang === l ? 'selected' : ''} onClick={() => setLang(l)}>{LANGUAGES[l].native}</button>)}</div>}
          <div className="atm-alt-actions">
            <a href="tel:+260955548500"><Icon name="help" /><span><b>{t('Need help?')}</b><small>Call 0955 548 500</small></span><Icon name="chevron" size={18} /></a>
            <div><Icon name="phone" /><span><b>{t('Cardless banking')}</b><small>{t('Use the Manshya app')}</small></span></div></div>
        </section>
      </div>
      <footer className="atm-welcome-footer"><span><Icon name="shield" size={16} /> Protected by Manshya Secure</span><p>Manshya Bank · Licensed financial services provider</p></footer>
    </div>}

    {screen === 'code' && shell(<main className="atm-two-col">
      <section><div className="atm-phone-visual"><div className="atm-phone-frame"><Logo compact /><div className="atm-fake-qr"><i /><i /><i /><i /></div><small>CASH SEND</small></div></div><span className="atm-label">MANSHYA CASH SEND</span><h1>Collect cash without a card.</h1><p>Enter the 10-digit Cash Send code, then the 4-digit withdrawal PIN. The sender gives you both.</p></section>
      {askPin ? <section className="atm-panel"><label>4-DIGIT WITHDRAWAL PIN</label><div className="atm-code-boxes" aria-label="PIN entered">{Array.from({ length: 4 }, (_, i) => <i key={i} className={codePin.length > i ? 'filled' : ''}>{codePin[i] ? '•' : ''}</i>)}</div>{err}
        <Keypad value={codePin} onChange={setCodePin} max={4} />
        <label>YOUR NOTES</label><div className="atm-amount-grid">{([['any', 'Any notes'], ['large', 'K100 and K200'], ['small', 'K10 to K50']] as const).map(([v, label]) => <button key={v} className={codeNotes === v ? 'selected' : ''} onClick={() => setCodeNotes(v)}>{label}</button>)}</div>
        <button className="atm-primary" disabled={busy || codePin.length !== 4} onClick={() => void redeem()}>{busy ? 'Checking…' : 'Get cash'} <Icon name="arrow" /></button>
        <div className="atm-info"><Icon name="shield" size={19} /><p>After 3 wrong PINs the code is blocked and the money goes back to the sender.</p></div></section>
      : <section className="atm-panel"><label>10-DIGIT CASH SEND CODE</label><div className="atm-code-boxes" aria-label="Code entered">{Array.from({ length: 10 }, (_, i) => <i key={i} className={typed.length > i ? 'filled' : ''}>{typed[i] ? '•' : ''}</i>)}</div>{err}
        <Keypad value={typed} onChange={setTyped} max={10} />
        <button className="atm-primary" disabled={busy || (typed.length !== 10 && typed.length !== 8)} onClick={() => void redeem()}>{busy ? 'Checking…' : typed.length === 8 ? 'Get cash (older 8-digit code)' : 'Next: withdrawal PIN'} <Icon name="arrow" /></button>
        <div className="atm-info"><Icon name="shield" size={19} /><p>Codes expire and can only be used once.</p></div></section>}</main>, { back: askPin ? () => { setAskPin(false); setCodePin('') } : goBack('welcome'), title: 'Cash Send' })}

    {screen === 'menu' && session && shell(<main className="atm-menu-wrap">
      <div className="atm-menu-intro"><div><span className="atm-label">{t('WELCOME BACK')}</span><h1>{t('What would you like to do, {name}?', { name: session.name })}</h1><p>{session.account.label} · {session.account.number}</p></div>
        <div className="atm-balance-card"><span>AVAILABLE BALANCE <button onClick={() => setShowBal(v => !v)} aria-label={showBal ? 'Hide balance' : 'Show balance'}><Icon name="eye" size={18} /></button></span><strong>{bal === null ? '…' : showBal ? kw(bal) : 'K ••••••'}</strong><small>{session.account.label}</small></div></div>
      {err}
      <div className="atm-menu-grid">
        {([['w-pick', 'Cash withdrawal', 'banknote'], ...(cfg?.acceptsDeposits ? [['dep', 'Cash deposit', 'deposit']] : []), ['balance', 'Balance inquiry', 'wallet'], ['statement', 'Mini statement', 'receipt'], ['t-to', 'Send money', 'transfer']] as [string, string, string][]).map(([target, label, icon]) => <button key={target} onClick={() => {
          setError('')
          if (target === 'balance') void run<{ balance: number }>('balance').then(r => { setBal(r.balance); setScreen('balance') }).catch(fail)
          else if (target === 'statement') void run<{ entries: typeof entries }>('mini-statement').then(r => { setEntries(r.entries); setScreen('statement') }).catch(fail)
          else if (target === 'w-pick') void startWithdrawal()
          else { setAmount(''); setTo(''); setScreen(target as Screen) }
        }}><span className="atm-tile-icon"><Icon name={icon} /></span><b>{t(label)}</b><Icon name="chevron" size={19} /></button>)}</div>
      <Campaigns compact />
      <div className="atm-quick-footer"><a href="tel:+260955548500"><Icon name="help" size={18} />{t('Help & assistance')}</a><span><Icon name="shield" size={17} />{t('Secure session')}</span></div></main>, { title: 'Secure session' })}

    {screen === 'w-currency' && cashList && shell(<main className="atm-two-col"><section><span className="atm-step">{t('STEP {n} OF 4', { n: 1 })}</span><h1>{t('Which currency would you like?')}</h1><p>Your account is in {cashList.accountCurrency}. Other banknotes are paid at the rate shown before you approve.</p></section>
      <section className="atm-panel"><div className="atm-amount-grid">{cashList.currencies.map(c => <button key={c.currency} disabled={!c.available} className={cashCur === c.currency ? 'selected' : ''} onClick={() => { setError(''); setCashCur(c.currency); setAmount(''); setQuote(null); setScreen('w-pick') }}><small>{c.available ? (c.converted ? t('EXCHANGE RATE APPLIES') : t('YOUR CURRENCY')) : (c.reason ?? 'NOT AVAILABLE').toUpperCase()}</small>{c.currency}<small>{c.name}</small></button>)}</div>{err}
        <div className="atm-info"><Icon name="shield" size={19} /><p>{t('We never change the currency for you. Choose another currency yourself if the one you want is not available.')}</p></div></section></main>, { back: goBack('menu'), title: 'Cash withdrawal' })}
    {screen === 'w-pick' && shell(<main className="atm-amount-layout"><section><div className="atm-title"><span className="atm-step">{t('STEP {n} OF 4', { n: 2 })}</span><h1>{t('How much would you like?')}</h1><p>{cashList && cashCur !== cashList.accountCurrency ? `${curRow?.name ?? cashCur} banknotes. You will see the rate and fees next.` : `${bal !== null && cashCur === 'ZMW' ? `Balance ${kw(bal)} · ` : ''}Up to ${kw(lim?.perWithdrawal ?? 0)} each time.`}</p></div>
      <div className="atm-amount-grid">{(cashCur === 'ZMW' ? [100, 200, 300, 500, 1000, 2000] : [20, 50, 100, 200, 300, 500]).filter(v => v % step === 0).filter(v => !own || cashCur !== 'ZMW' || v * 100 <= (lim?.perWithdrawal ?? 0)).map(v => <button key={v} className={amount === String(v) ? 'selected' : ''} disabled={own && cashCur === 'ZMW' && bal !== null && v * 100 > bal} onClick={() => setAmount(String(v))}><small>{cashCur}</small>{v.toLocaleString('en-GB')}</button>)}</div></section>
      <aside className="atm-custom"><label>{t('OTHER AMOUNT')}</label><div className="atm-amount-input"><span>{symbolOf(cashCur).trim()}</span><output>{amount || '0'}</output></div>{err}<p>Enter a multiple of {symbolOf(cashCur)}{step}.{own && cashCur === 'ZMW' ? ` Smallest ${kw(lim?.minimum ?? 0)}.` : ''}</p>
        <Keypad value={amount} onChange={setAmount} max={5} allowZero />
        {own && cashCur === 'ZMW' && <div className="atm-limit-row"><span>{t('Daily limit')}</span><b>{kw(lim?.perDay ?? 0)}</b></div>}
        <button className="atm-primary" disabled={!amountOk || busy} onClick={() => void getQuote()}>{busy ? t('Please wait…') : t('Choose your notes')} <Icon name="arrow" /></button></aside></main>, { back: goBack(cashList && cashList.currencies.length > 1 ? 'w-currency' : 'menu'), title: 'Cash withdrawal' })}
    {screen === 'w-notes' && quote && shell(<main className="atm-two-col"><section><span className="atm-step">{t('STEP {n} OF 4', { n: 3 })}</span><h1>{t('Which notes would you like?')}</h1><p>{fmt(quote.cashAmount, quote.cashCurrency)} · up to {cashList?.maxNotes ?? 40} notes.</p>
      <div className="atm-amount-grid">{quoteOptions.map(o => { const on = !mix && notesText(quote.notes, quote.cashCurrency) === notesText(o.notes, quote.cashCurrency); return <button key={o.label} className={on ? 'selected' : ''} disabled={busy} onClick={() => void getQuote(o.notes)}><small>{(k => `${k} NOTE${k === 1 ? '' : 'S'}`)(Object.values(o.notes).reduce((t, c) => t + c, 0))}</small>{o.label}</button> })}
        <button className={mix ? 'selected' : ''} onClick={() => setMix(Object.fromEntries((curRow?.denominations ?? []).map(d => [String(d), 0])))}><small>YOUR MIX</small>{t('Choose my own')}</button></div></section>
      <aside className="atm-custom">{mix ? <><label>YOUR NOTES</label>
        {(curRow?.denominations ?? []).map(String).map(d => <div key={d} className="atm-limit-row"><span>{symbolOf(cashCur)}{d}</span><b><button aria-label={`One fewer ${symbolOf(cashCur)}${d}`} disabled={!mix[d]} onClick={() => setMix(c => c && ({ ...c, [d]: (c[d] ?? 0) - 1 }))}>−</button> {mix[d] ?? 0} <button aria-label={`One more ${symbolOf(cashCur)}${d}`} disabled={mixTotal({ ...mix, [d]: (mix[d] ?? 0) + 1 }) > Number(amount)} onClick={() => setMix(c => c && ({ ...c, [d]: (c[d] ?? 0) + 1 }))}>+</button></b></div>)}
        <div className="atm-limit-row"><span>Still to choose</span><b>{symbolOf(cashCur)}{Number(amount) - mixTotal(mix)}</b></div>
        <button className="atm-outline wide" disabled={busy || mixTotal(mix) !== Number(amount)} onClick={() => void getQuote(Object.fromEntries(Object.entries(mix).filter(([, c]) => c > 0)))}>{t('Use these notes')}</button></> : <p>{quote.notesLabel}</p>}{err}
        <button className="atm-primary" disabled={busy || !!mix} onClick={() => { setError(''); setScreen('w-confirm') }}>{t('See rate, fees and total')} <Icon name="arrow" /></button></aside></main>, { back: goBack('w-pick'), title: 'Choose your notes' })}
    {screen === 'w-confirm' && quote && shell(<main className="atm-two-col"><section><span className="atm-step">{t('STEP {n} OF 4', { n: 4 })}</span><h1>{t('Everything look right?')}</h1><p>{t('This is exactly what you get and what we take from your account. Nothing moves until you confirm.')}</p>
      <div className="atm-cash-illustration"><div className="atm-notes"><i /><i /><i /></div><span><Icon name="shield" />SECURE WITHDRAWAL</span></div></section>
      <section className="atm-summary"><h2>{t('Withdrawal summary')}</h2><div><span>{t('From account')}</span><b>{session?.account.label}<small> {session?.account.number}</small></b></div>
        <div><span>{t('You get')}</span><strong>{fmt(quote.cashAmount, quote.cashCurrency)}</strong></div><div><span>{t('Your notes')}</span><b>{quote.notesLabel}</b></div>
        {quote.converted && <><div><span>{t('Exchange rate')}</span><b>1 {quote.cashCurrency} = {Number(quote.inverseRate).toFixed(4)} {quote.accountCurrency}</b></div><div><span>{t('Cost of the notes')}</span><b>{fmt(quote.cost, quote.accountCurrency)}</b></div><div><span>{t('Exchange fee')}</span><b>{fmt(quote.fxFee, quote.accountCurrency)}</b></div></>}
        <div><span>{t('ATM fee')}</span><b>{fmt(quote.atmFee, quote.accountCurrency)}</b></div>
        <div className="total"><span>{t('Total debit')}</span><strong>{fmt(quote.debitAmount, quote.accountCurrency)}</strong></div>
        <p className="atm-quote-timer" aria-live="polite">{quoteLeft > 0 ? t('Rate and fees held for {n} seconds.', { n: quoteLeft }) : t('This quote has expired. The rate may have changed.')}</p>{err}
        {quoteLeft > 0 ? <button className="atm-primary" disabled={busy} onClick={() => void withdrawQuoted()}>{busy ? t('Please wait…') : t('Confirm & withdraw')} <Icon name="arrow" /></button>
          : <button className="atm-primary" disabled={busy} onClick={() => void getQuote(quote.notes)}>{busy ? t('Please wait…') : t('Get a new quote')} <Icon name="arrow" /></button>}
        <button className="atm-cancel" onClick={goBack('menu')}>{t('Cancel transaction')}</button></section></main>, { back: goBack('w-notes'), title: 'Review transaction' })}

    {screen === 'working' && shell(<div className="atm-center-stage"><div className="atm-orbit"><Icon name="banknote" size={42} /><i /></div><span className="atm-label">PAYING OUT SECURELY</span><h1>{t('Counting your cash…')}</h1><p>{t('Please wait. Do not walk away from the machine.')}</p>{device.current.simulated && <small className="atm-sim">Simulator: no real cash is paid out.</small>}</div>, { title: 'Secure transaction', foot: <><Icon name="shield" size={17} /> This may take a few moments. Please do not repeat the transaction.</> })}
    {screen === 'take' && shell(<main className="atm-success"><section className="atm-success-copy"><div className="atm-success-mark"><Icon name="check" size={48} /></div><span className="atm-label">TRANSACTION APPROVED</span><h1>{t('Please take your cash.')}</h1><p>{notes ? notesText(notes, paidCur).replace(/ \+ /g, ' · ') : 'Your cash is ready below.'}</p><div className="atm-cash-slot"><i /><span>COLLECT CASH</span></div></section>
      <section className="atm-receipt-card"><div className="atm-receipt-head"><Logo /><span>APPROVED</span></div><div className="atm-receipt-amount"><small>{(rec?.title ?? 'Withdrawal').toUpperCase()}</small><strong>{rec ? rec.rows.find(r => r[0] === 'Amount')?.[1] : ''}</strong></div>{rec?.rows.filter(r => r[0] !== 'Amount').map(([k, v], i) => <div className="row" key={i}><span>{k}</span><b>{v}</b></div>)}
        <button className="atm-primary" onClick={() => setScreen(session ? 'ask' : 'bye')}>{t('I have taken my cash')} <Icon name="arrow" /></button></section></main>, { cls: 'success', title: 'Transaction complete' })}

    {screen === 'balance' && shell(<main className="atm-stage"><div className="atm-title"><span className="atm-label">{session?.account.label} · {session?.account.number}</span><h1>{t('Your account balance')}</h1><p>Balance information updated moments ago.</p></div>
      <div className="atm-balance-display"><div><span>{t('AVAILABLE BALANCE')}</span><strong>{kw(bal ?? 0)}</strong><p>Available for withdrawal or transfer</p></div><div className="atm-balance-details"><span><small>ACCOUNT</small><b>{session?.account.label}</b></span><span><small>NUMBER</small><b>{session?.account.number}</b></span><span><small>CURRENCY</small><b>Zambian Kwacha (ZMW)</b></span></div></div>
      <div className="atm-bottom-actions"><button className="atm-outline" onClick={() => { setReceipt({ title: 'Balance enquiry', rows: [['Account', session?.account.number ?? ''], ['Balance', kw(bal ?? 0)]] }); setScreen('ask') }}><Icon name="print" />{t('Get a receipt')}</button><button className="atm-primary" onClick={goBack('menu')}>{t('Back to main menu')} <Icon name="arrow" /></button></div></main>, { back: goBack('menu'), title: 'Balance inquiry' })}

    {screen === 'statement' && shell(<main className="atm-stage wide"><div className="atm-title-row"><div><span className="atm-label">{session?.account.label} · {session?.account.number}</span><h1>{t('Recent transactions')}</h1><p>Your last 5 transactions</p></div>
      <button className="atm-outline" disabled={!entries.length} onClick={() => { setReceipt({ title: 'Mini statement', rows: entries.map(e => [`${new Date(e.date).toLocaleDateString('en-GB', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'short' })} ${e.text.slice(0, 24)}`, `${e.direction === 'credit' ? '+' : '−'}${kw(e.amount)}`] as [string, string]) }); setScreen('ask') }}><Icon name="print" />Print statement</button></div>
      {entries.length ? <div className="atm-table"><div className="atm-trow head"><span>DATE</span><span>DESCRIPTION</span><span>AMOUNT</span></div>{entries.map((e, i) => <div className="atm-trow" key={i}><span>{new Date(e.date).toLocaleDateString('en-GB', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'short' })}</span><span><b>{e.text}</b></span><span className={e.direction === 'credit' ? 'credit' : ''}>{e.direction === 'credit' ? '+' : '−'}{kw(e.amount)}</span></div>)}</div> : <p className="atm-empty">No transactions yet.</p>}
      <div className="atm-bottom-actions end"><button className="atm-primary" onClick={goBack('menu')}>{t('Back to main menu')} <Icon name="arrow" /></button></div></main>, { back: goBack('menu'), title: 'Mini statement' })}

    {screen === 'dep' && shell(<main className="atm-two-col"><section><span className="atm-step">CASH ACCEPTOR READY</span><h1>Insert your banknotes</h1><p>Place unfolded Zambian Kwacha notes into the illuminated deposit slot.</p><div className="atm-deposit-machine"><div className="atm-deposit-slot"><i /><span>INSERT NOTES HERE</span></div><div className="atm-accepts">Accepts K20, K50 and K100 notes</div></div></section>
      <section className="atm-panel"><label>DEPOSITING TO</label><div className="atm-selected-account"><Icon name="wallet" /><span><b>{session?.account.label}</b><small>{session?.account.number}</small></span></div>{err}
        {device.current.simulated ? <><label>SIMULATOR: ADD NOTES</label><div className="atm-notes-add">{[...NOTE_DENOMINATIONS].reverse().map(d => <button key={d} onClick={() => setDep(v => ({ ...v, [d]: v[d] + 1 }))}>+ K{d}<small>{dep[d]} in slot</small></button>)}</div></>
          : <button className="atm-outline wide" disabled={busy} onClick={() => void device.current.acceptNotes?.('ZMW').then(n => setDep({ ...NO_NOTES, ...n } as Notes)).catch(() => setError('The machine could not count your notes.'))}>Put notes in the slot</button>}
        <label>COUNTED AMOUNT</label><div className="atm-amount-input"><span>K</span><output>{(depTotal / 100).toLocaleString('en-GB')}</output></div>
        <div className="atm-info"><Icon name="alert" size={19} /><p>Cash deposits are credited immediately, subject to note verification and reconciliation.</p></div>
        <button className="atm-primary" disabled={busy || depTotal === 0} onClick={() => void deposit()}>{busy ? t('Please wait…') : 'Confirm deposit'} <Icon name="arrow" /></button></section></main>, { back: goBack('menu'), title: 'Cash deposit' })}

    {screen === 't-to' && shell(<main className="atm-two-col"><section><span className="atm-step">SEND MONEY</span><h1>Who are you paying?</h1><p>Enter the 12-digit Manshya account number of the person you are paying.</p></section>
      <section className="atm-panel"><label>RECIPIENT ACCOUNT NUMBER</label><div className="atm-display mono">{to.padEnd(12, '•').replace(/(.{4})/g, '$1 ').trim()}</div>{err}<Keypad value={to} onChange={setTo} max={12} />
        <button className="atm-primary" disabled={busy || to.length !== 12} onClick={() => void lookup()}>{busy ? 'Checking…' : 'Continue'} <Icon name="arrow" /></button></section></main>, { back: goBack('menu'), title: 'Send money' })}
    {screen === 't-amount' && shell(<main className="atm-two-col"><section><span className="atm-step">SEND MONEY</span><h1>How much to {toName}?</h1><p>Account {to.slice(0, 4)}••••{to.slice(-3)}</p></section>
      <section className="atm-panel"><label>AMOUNT</label><div className="atm-amount-input"><span>K</span><output>{amount || '0'}</output></div>{err}<Keypad value={amount} onChange={setAmount} max={7} />
        <button className="atm-primary" disabled={!amountNgwee} onClick={() => setScreen('t-confirm')}>Review & continue <Icon name="arrow" /></button></section></main>, { back: goBack('t-to'), title: 'Send money' })}
    {screen === 't-confirm' && shell(<main className="atm-two-col"><section><span className="atm-step">SEND MONEY</span><h1>{t('Everything look right?')}</h1><p>Please check the name before you send.</p></section>
      <section className="atm-summary"><h2>Transfer summary</h2><div><span>{t('From account')}</span><b>{session?.account.label}<small> {session?.account.number}</small></b></div><div><span>To</span><b>{toName}<small> {to.slice(0, 4)}••••{to.slice(-3)}</small></b></div><div><span>Fee</span><b>K0.00</b></div><div className="total"><span>Total</span><strong>{kw(amountNgwee)}</strong></div>{err}
        <button className="atm-primary" disabled={busy} onClick={() => void transfer()}>{busy ? 'Sending…' : 'Confirm & send'} <Icon name="arrow" /></button><button className="atm-cancel" onClick={goBack('menu')}>Cancel</button></section></main>, { back: goBack('t-amount'), title: 'Review transaction' })}

    {screen === 'ask' && shell(<div className="atm-center-stage"><div className="atm-success-mark small"><Icon name="check" size={36} /></div><span className="atm-label">ALL DONE</span><h1>{t('Would you like a receipt?')}</h1><p>{t('We can print one for you.')}</p><div className="atm-row">
      <button className="atm-primary" onClick={async () => { if (rec) { if (device.current.print) await device.current.print([rec.title, ...rec.rows.map(r => `${r[0]}: ${r[1]}`)]).catch(() => undefined); else window.print() } setScreen('bye') }}><Icon name="print" />{t('Print receipt')}</button>
      <button className="atm-outline" onClick={() => setScreen('bye')}>{t('No thanks')}</button></div></div>, { title: 'Transaction complete' })}
    {screen === 'bye' && <div className="atm-screen atm-goodbye"><div className="atm-center-stage"><Logo /><div className="atm-return"><Icon name="shield" size={54} /><i /></div><span className="atm-label">SESSION COMPLETE</span><h1>{t('Thank you for banking with Manshya.')}</h1><p>Remember to take your receipt.<br />Your session has ended securely.</p><button className="atm-primary lime" onClick={() => void finish()}>Done</button></div><div className="atm-security-footer"><Icon name="shield" size={17} /> For your security, remember to take all your belongings</div></div>}

    {inSession && idle >= 45 && <div className="atm-overlay" role="alertdialog" aria-label="Still there?"><div><h2>{t('Are you still there?')}</h2><p>For your safety this session ends in {Math.max(0, 60 - idle)} seconds.</p><button className="atm-primary" onClick={touch}>{t('I am still here')}</button></div></div>}
    {rec && <div className="atm-receipt" aria-hidden="true"><h2>Manshya Bank</h2><p>{cfg?.terminal.name} ({cfg?.terminal.terminalId})</p><p>{stamp()}</p><hr /><h3>{rec.title}</h3>{rec.rows.map(([k, v], i) => <div key={i}><span>{k}</span><b>{v}</b></div>)}<hr /><p>{t('Thank you for banking with Manshya.')}</p></div>}
  </main>
}
