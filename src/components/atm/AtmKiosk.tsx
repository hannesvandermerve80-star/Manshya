'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatMoney } from '@/lib/money'
import { getDevice, type Notes } from './device'
import './atm.css'

type Cfg = { terminal: { terminalId: string; name: string; city: string }; acceptsDeposits: boolean; cash: Record<string, number>; banking: boolean; limits: { perWithdrawal: number; perDay: number; minimum: number; perDeposit: number } }
type Session = { token: string; name: string; account: { number: string; label: string } }
type Receipt = { title: string; rows: [string, string][] }
type Screen = 'pair' | 'booting' | 'down' | 'welcome' | 'code' | 'menu' | 'w-pick' | 'w-other' | 'w-confirm' | 'working' | 'take' | 'balance' | 'statement' | 'dep' | 't-to' | 't-amount' | 't-confirm' | 'ask' | 'bye'
const KEY = 'manshya.atm.key'
const kw = (n: number) => formatMoney(n)
const stamp = () => new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

class CallError extends Error { constructor(message: string, readonly status: number) { super(message) } }
async function call<T = Record<string, any>>(key: string, op: string, body: object = {}): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await fetch(`/atm-api/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new CallError(data.error || 'The ATM could not complete that.', res.status)
  return data as T
}

function Keypad({ value, onChange, max, allowZero = true }: { value: string; onChange: (v: string) => void; max: number; allowZero?: boolean }) {
  const press = (d: string) => { if (value.length < max && !(value === '' && d === '0' && !allowZero)) onChange(value + d) }
  return <div className="atm-keypad" role="group" aria-label="Number keys">
    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} onClick={() => press(d)}>{d}</button>)}
    <button className="alt" onClick={() => onChange('')} aria-label="Clear">Clear</button><button onClick={() => press('0')}>0</button><button className="alt" onClick={() => onChange(value.slice(0, -1))} aria-label="Delete last digit">⌫</button>
  </div>
}

export default function AtmKiosk() {
  const [key, setKey] = useState(''), [cfg, setCfg] = useState<Cfg | null>(null), [screen, setScreen] = useState<Screen>('booting'), [large, setLarge] = useState(false)
  const [session, setSession] = useState<Session | null>(null), [bal, setBal] = useState<number | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [qr, setQr] = useState<{ code: string; img: string } | null>(null), [typed, setTyped] = useState(''), [amount, setAmount] = useState(''), [to, setTo] = useState(''), [toName, setToName] = useState('')
  const [notes, setNotes] = useState<Notes | null>(null), [payRef, setPayRef] = useState(''), [receipt, setReceipt] = useState<Receipt | null>(null), [entries, setEntries] = useState<{ date: string; text: string; direction: string; amount: number }[]>([])
  const [dep, setDep] = useState<Notes>({ '20': 0, '50': 0, '100': 0 }), [idle, setIdle] = useState(0), [tKey, setTKey] = useState(() => crypto.randomUUID()), [pairKey, setPairKey] = useState('')
  const last = useRef(Date.now()), device = useRef(getDevice())
  const touch = useCallback(() => { last.current = Date.now(); setIdle(0) }, [])

  const run = useCallback(async <T,>(op: string, body: object = {}): Promise<T> => call<T>(key, op, { ...body, ...(session ? { session: session.token } : {}) }), [key, session])
  const reset = useCallback(() => { setSession(null); setBal(null); setError(''); setTyped(''); setAmount(''); setTo(''); setToName(''); setNotes(null); setReceipt(null); setEntries([]); setDep({ '20': 0, '50': 0, '100': 0 }); setTKey(crypto.randomUUID()); setScreen('welcome') }, [])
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

  // Fresh balance when the customer reaches the menu.
  useEffect(() => { if (screen === 'menu' && session) void run<{ balance: number }>('balance').then(r => setBal(r.balance)).catch(() => undefined) }, [screen, session, run])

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

  async function payOut(reference: string, n: Record<string, number>, title: string, rows: [string, string][], total: number) {
    setScreen('working'); const notesOut: Notes = { '20': n['20'] ?? 0, '50': n['50'] ?? 0, '100': n['100'] ?? 0 }; setNotes(notesOut)
    let ok = false; try { ok = await device.current.dispense(notesOut) } catch { ok = false }
    try { await call(key, 'withdraw-result', { reference, dispensed: ok }) } catch { /* flagged for staff */ }
    if (!ok) { setError('We could not pay out your cash. Any money taken from your account has been returned.'); setScreen(session ? 'menu' : 'welcome'); return }
    setReceipt({ title, rows: [...rows, ['Amount', kw(total)], ['Reference', reference]] }); setScreen('take')
  }
  async function withdraw(kwacha: number) {
    setBusy(true); setError('')
    try {
      const r = await run<{ reference: string; amount: number; notes: Record<string, number>; balanceAfter: number }>('withdraw', { amount: String(kwacha) })
      setBal(r.balanceAfter); await payOut(r.reference, r.notes, 'Cash withdrawal', [['Account', session?.account.number ?? ''], ['Balance after', kw(r.balanceAfter)]], r.amount)
    } catch (e) { fail(e); setScreen('w-pick') } finally { setBusy(false) }
  }
  async function redeem() {
    setBusy(true); setError('')
    try { const r = await call<{ reference: string; amount: number; notes: Record<string, number> }>(key, 'cashcode-redeem', { code: typed }); setTyped(''); await payOut(r.reference, r.notes, 'Cash code withdrawal', [], r.amount) }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.'); setTyped('') } finally { setBusy(false) }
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

  const header = <header className="atm-top"><div className="atm-brand"><span className="atm-mark">M</span><div><b>Manshya</b><small>{cfg?.terminal.name ?? 'ATM'}{cfg?.terminal.city ? ` · ${cfg.terminal.city}` : ''}</small></div></div>
    <div className="atm-top-actions">{session && inSession && <button className="atm-link" onClick={() => void finish()}>Cancel and finish</button>}<button className="atm-link" aria-pressed={large} onClick={() => setLarge(v => { const n = !v; try { window.localStorage.setItem('manshya.atm.large', n ? '1' : '0') } catch { /* ignore */ } return n })}>Larger text</button></div></header>
  const back = (to: Screen, label = 'Back') => <button className="atm-back" onClick={() => { setError(''); setScreen(to) }}>← {label}</button>
  const err = error && <p className="atm-error" role="alert">{error}</p>

  return <main className={`atm ${large ? 'atm-large' : ''}`} onPointerDown={touch}>
    {header}
    <section className="atm-body" aria-live="polite">
      {screen === 'booting' && <div className="atm-center"><div className="atm-spin" /><p>Starting up…</p></div>}
      {screen === 'down' && <div className="atm-center"><h1>Out of service</h1><p>This machine is not available right now. Please use another Manshya ATM or the app.</p></div>}
      {screen === 'pair' && <form className="atm-pair" onSubmit={async e => { e.preventDefault(); setBusy(true); if (await connect(pairKey.trim())) { try { window.localStorage.setItem(KEY, pairKey.trim()) } catch { /* ignore */ } setKey(pairKey.trim()); setPairKey(''); setError('') } else setError('That key was not accepted. Check it and try again.'); setBusy(false) }}>
        <h1>Connect this terminal</h1><p>For Manshya staff. Enter the terminal key set for this machine in the admin panel.</p>{err}
        <input type="password" autoComplete="off" value={pairKey} onChange={e => setPairKey(e.target.value)} aria-label="Terminal key" /><button className="atm-primary" disabled={busy || pairKey.trim().length < 32}>{busy ? 'Connecting…' : 'Connect'}</button></form>}

      {screen === 'welcome' && <div className="atm-welcome">
        <div><h1>Welcome to Manshya</h1><p className="atm-lead">Take out cash, check your balance and send money. No card or PIN needed.</p>{err}
          <ol className="atm-steps"><li>Open the Manshya app</li><li>Go to Transact, then Use an ATM</li><li>Scan this code and approve with your password</li></ol>
          <button className="atm-secondary" onClick={() => { setError(''); setTyped(''); setScreen('code') }}>I have a cash code</button></div>
        <div className="atm-qr" aria-label="Login code">{qr ? <><img src={qr.img} alt="QR code to start an ATM session from the Manshya app" width={260} height={260} /><span>Scan with the Manshya app</span></> : <div className="atm-spin" />}</div></div>}

      {screen === 'code' && <div className="atm-narrow">{back('welcome')}<h1>Enter your cash code</h1><p className="atm-lead">The 8-digit code from the Manshya app.</p>{err}
        <div className="atm-display" aria-label="Code entered">{typed.padEnd(8, '•').split('').join(' ')}</div><Keypad value={typed} onChange={setTyped} max={8} />
        <button className="atm-primary" disabled={busy || typed.length !== 8} onClick={() => void redeem()}>{busy ? 'Checking…' : 'Get cash'}</button></div>}

      {screen === 'menu' && session && <div><h1>Hello, {session.name}</h1><p className="atm-lead">{session.account.label} {session.account.number}{bal !== null ? ` · Balance ${kw(bal)}` : ''}</p>{err}
        <div className="atm-tiles">
          <button onClick={() => { setError(''); setScreen('w-pick') }}><b>Withdraw cash</b><span>Fast cash or any amount</span></button>
          {cfg?.acceptsDeposits && <button onClick={() => { setError(''); setScreen('dep') }}><b>Deposit cash</b><span>Put notes in the slot</span></button>}
          <button onClick={() => { setError(''); void run<{ balance: number }>('balance').then(r => { setBal(r.balance); setScreen('balance') }).catch(fail) }}><b>Check balance</b><span>See what you have</span></button>
          <button onClick={() => { setError(''); void run<{ entries: typeof entries }>('mini-statement').then(r => { setEntries(r.entries); setScreen('statement') }).catch(fail) }}><b>Mini statement</b><span>Your last 5 transactions</span></button>
          <button onClick={() => { setError(''); setTo(''); setAmount(''); setScreen('t-to') }}><b>Send money</b><span>To a Manshya account</span></button>
          <button className="end" onClick={() => void finish()}><b>Finish</b><span>End your session</span></button></div></div>}

      {screen === 'w-pick' && <div>{back('menu')}<h1>How much cash?</h1><p className="atm-lead">{bal !== null ? `Balance ${kw(bal)}` : ''} · Up to {kw(cfg?.limits.perWithdrawal ?? 0)} each time</p>{err}
        <div className="atm-fast">{[100, 200, 300, 500, 1000, 2000].filter(v => v * 100 <= (cfg?.limits.perWithdrawal ?? 0)).map(v => <button key={v} disabled={busy || (bal !== null && v * 100 > bal)} onClick={() => { setAmount(String(v)); setScreen('w-confirm') }}>K{v.toLocaleString('en-GB')}</button>)}
          <button className="other" onClick={() => { setAmount(''); setScreen('w-other') }}>Other amount</button></div></div>}
      {screen === 'w-other' && <div className="atm-narrow">{back('w-pick')}<h1>Enter an amount</h1><p className="atm-lead">In multiples of K10. Smallest {kw(cfg?.limits.minimum ?? 0)}.</p>{err}
        <div className="atm-display">K {amount || '0'}</div><Keypad value={amount} onChange={setAmount} max={5} allowZero />
        <button className="atm-primary" disabled={!amountNgwee || amountNgwee % 1000 !== 0 || amountNgwee < (cfg?.limits.minimum ?? 0)} onClick={() => setScreen('w-confirm')}>Continue</button></div>}
      {screen === 'w-confirm' && <div className="atm-narrow">{back('w-pick', 'Change amount')}<h1>Take out {kw(amountNgwee)}?</h1><p className="atm-lead">From {session?.account.label} {session?.account.number}. There is no fee.</p>{err}
        <button className="atm-primary" disabled={busy} onClick={() => void withdraw(Number(amount))}>{busy ? 'Please wait…' : 'Confirm and get cash'}</button></div>}
      {screen === 'working' && <div className="atm-center"><div className="atm-spin" /><h1>Counting your cash…</h1><p>Please wait. Do not walk away.</p>{device.current.simulated && <small className="atm-sim">Simulator: no real cash is paid out.</small>}</div>}
      {screen === 'take' && <div className="atm-center"><h1>Please take your cash</h1>{notes && <p className="atm-lead">{[['100', notes['100']], ['50', notes['50']], ['20', notes['20']]].filter(([, c]) => Number(c) > 0).map(([d, c]) => `${c} × K${d}`).join(' · ')}</p>}<button className="atm-primary" onClick={() => setScreen(session ? 'ask' : 'bye')}>I have taken my cash</button></div>}

      {screen === 'balance' && <div className="atm-narrow">{back('menu', 'Menu')}<h1>Your balance</h1><div className="atm-display big">{kw(bal ?? 0)}</div><p className="atm-lead">{session?.account.label} {session?.account.number}</p>
        <button className="atm-secondary" onClick={() => { setReceipt({ title: 'Balance enquiry', rows: [['Account', session?.account.number ?? ''], ['Balance', kw(bal ?? 0)]] }); setScreen('ask') }}>Get a receipt</button></div>}
      {screen === 'statement' && <div>{back('menu', 'Menu')}<h1>Last 5 transactions</h1>{entries.length ? <ul className="atm-list">{entries.map((e, i) => <li key={i}><span>{new Date(e.date).toLocaleDateString('en-GB', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'short' })}</span><span className="t">{e.text}</span><b className={e.direction}>{e.direction === 'credit' ? '+' : '−'}{kw(e.amount)}</b></li>)}</ul> : <p className="atm-lead">No transactions yet.</p>}
        <button className="atm-secondary" onClick={() => { setReceipt({ title: 'Mini statement', rows: entries.map(e => [`${new Date(e.date).toLocaleDateString('en-GB', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'short' })} ${e.text.slice(0, 24)}`, `${e.direction === 'credit' ? '+' : '−'}${kw(e.amount)}`] as [string, string]) }); setScreen('ask') }}>Print statement</button></div>}

      {screen === 'dep' && <div className="atm-narrow">{back('menu', 'Menu')}<h1>Deposit cash</h1>{err}
        {device.current.simulated ? <><p className="atm-lead">Simulator: add notes as if you put them in the slot.</p><div className="atm-fast">{(['20', '50', '100'] as const).map(d => <button key={d} onClick={() => setDep(v => ({ ...v, [d]: v[d] + 1 }))}>+ K{d} <small>({dep[d]})</small></button>)}</div></>
          : <button className="atm-secondary" disabled={busy} onClick={() => void device.current.acceptNotes?.().then(setDep).catch(() => setError('The machine could not count your notes.'))}>Put notes in the slot</button>}
        <div className="atm-display">{kw((dep['20'] * 20 + dep['50'] * 50 + dep['100'] * 100) * 100)}</div>
        <button className="atm-primary" disabled={busy || dep['20'] + dep['50'] + dep['100'] === 0} onClick={() => void deposit()}>{busy ? 'Please wait…' : 'Confirm deposit'}</button></div>}

      {screen === 't-to' && <div className="atm-narrow">{back('menu', 'Menu')}<h1>Send money</h1><p className="atm-lead">Enter the 12-digit account number of the person you are paying.</p>{err}
        <div className="atm-display mono">{to.padEnd(12, '•').replace(/(.{4})/g, '$1 ').trim()}</div><Keypad value={to} onChange={setTo} max={12} />
        <button className="atm-primary" disabled={busy || to.length !== 12} onClick={() => void lookup()}>{busy ? 'Checking…' : 'Continue'}</button></div>}
      {screen === 't-amount' && <div className="atm-narrow">{back('t-to')}<h1>How much to {toName}?</h1>{err}
        <div className="atm-display">K {amount || '0'}</div><Keypad value={amount} onChange={setAmount} max={7} /><button className="atm-primary" disabled={!amountNgwee} onClick={() => setScreen('t-confirm')}>Continue</button></div>}
      {screen === 't-confirm' && <div className="atm-narrow">{back('t-amount', 'Change amount')}<h1>Send {kw(amountNgwee)} to {toName}?</h1><p className="atm-lead">Account {to.slice(0, 4)}••••{to.slice(-3)}</p>{err}
        <button className="atm-primary" disabled={busy} onClick={() => void transfer()}>{busy ? 'Sending…' : 'Confirm and send'}</button></div>}

      {screen === 'ask' && <div className="atm-center"><h1>Would you like a receipt?</h1><div className="atm-row">
        <button className="atm-primary" onClick={async () => { if (rec) { if (device.current.print) await device.current.print([rec.title, ...rec.rows.map(r => `${r[0]}: ${r[1]}`)]).catch(() => undefined); else window.print() } setScreen('bye') }}>Print receipt</button>
        <button className="atm-secondary" onClick={() => setScreen('bye')}>No thanks</button></div></div>}
      {screen === 'bye' && <div className="atm-center"><h1>Thank you for banking with Manshya</h1><p className="atm-lead">Remember to take your receipt. Your session is ending.</p><button className="atm-primary" onClick={() => void finish()}>Done</button></div>}
    </section>
    {inSession && idle >= 45 && <div className="atm-overlay" role="alertdialog" aria-label="Still there?"><div><h2>Are you still there?</h2><p>For your safety this session ends in {Math.max(0, 60 - idle)} seconds.</p><button className="atm-primary" onClick={touch}>I am still here</button></div></div>}
    {rec && <div className="atm-receipt" aria-hidden="true"><h2>Manshya Bank</h2><p>{cfg?.terminal.name} ({cfg?.terminal.terminalId})</p><p>{stamp()}</p><hr /><h3>{rec.title}</h3>{rec.rows.map(([k, v], i) => <div key={i}><span>{k}</span><b>{v}</b></div>)}<hr /><p>Thank you for banking with Manshya.</p></div>}
  </main>
}
