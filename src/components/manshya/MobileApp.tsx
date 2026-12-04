'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { formatMoney } from '@/lib/money'
import { api, Banner, card, Field, primary, secondary, when } from './banking-ui'
import { accountName, labels, Locked, noFilters, SendCash, SendMoney, Statements, Transactions, Withdraw, type Account, type Data, type Filters } from './AccountDashboard'
import { Beneficiaries, Bills, Cards, ForgotPassword, Notifications, Savings, Settings } from './BankingExtras'
import CashCode from './CashCode'
import CommitmentPanel from './CommitmentPanel'
import ConfirmationLetter from './ConfirmationLetter'
import { AppSecurity, call, getStatus, LockScreen } from './app-security'

type Tab = 'home' | 'pay' | 'cards' | 'activity' | 'more'
const IDLE_MS = 5 * 60_000 // without an app lock: signed out after five minutes of no use or in the background
const LOCK_AFTER_BACKGROUND_MS = 60_000 // with an app lock: locks after a minute away, or five minutes of no use
const SIGN_OUT_MS = 15 * 60_000 // with an app lock: fully signed out after fifteen minutes

const Icon = ({ d }: { d: ReactNode }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
const icons: Record<Tab, ReactNode> = {
  home: <Icon d={<><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></>} />,
  pay: <Icon d={<><path d="M4 12h16" /><path d="M14 6l6 6-6 6" /></>} />,
  cards: <Icon d={<><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19" /></>} />,
  activity: <Icon d={<><path d="M4 6h16M4 12h16M4 18h10" /></>} />,
  more: <Icon d={<><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></>} />,
}
const tabNames: Record<Tab, string> = { home: 'Home', pay: 'Pay', cards: 'Cards', activity: 'Activity', more: 'More' }
const isTab = (v: string | null): v is Tab => !!v && v in tabNames

export default function MobileApp() {
  const [user, setUser] = useState<{ name: string } | null | undefined>(undefined)
  const [locked, setLocked] = useState(false), [lockable, setLockable] = useState(false)
  const [notice, setNotice] = useState('')
  const refreshLockable = useCallback(async () => { try { const s = await getStatus(); setLockable(s.pin || s.passkeys.length > 0) } catch { /* keep the old value */ } }, [])
  const checkSession = useCallback(async () => {
    try {
      const d = await api<{ user: { name: string } | null; locked?: boolean }>('identity')
      setUser(d.user); setLocked(Boolean(d.user && d.locked))
      if (d.user && !d.locked) void refreshLockable()
    } catch { setUser(null) }
  }, [refreshLockable])
  useEffect(() => { void checkSession() }, [checkSession])
  useEffect(() => { if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => undefined) }, [])

  const signOut = useCallback(async (message = '') => {
    try { await api('logout', {}) } catch { /* the cookie may already be gone */ }
    setNotice(message); setLocked(false); setLockable(false); setUser(null)
  }, [])
  const lockNow = useCallback(async () => { try { await call('lock', {}); setLocked(true) } catch { void signOut('You were signed out to keep your money safe. Please sign in again.') } }, [signOut])

  // Idle handling. With an app lock set, the app locks after a minute away (or five idle minutes) and signs out after fifteen.
  // Without one, it simply signs out after five minutes.
  const lastActive = useRef(Date.now())
  useEffect(() => {
    if (!user) return
    const touch = () => { lastActive.current = Date.now() }
    const check = (returning = false) => {
      const idle = Date.now() - lastActive.current
      if (!lockable) { if (idle > IDLE_MS) void signOut('You were signed out to keep your money safe. Please sign in again.'); return }
      if (idle > SIGN_OUT_MS) void signOut('You were signed out to keep your money safe. Please sign in again.')
      else if (!locked && (idle > IDLE_MS || (returning && idle > LOCK_AFTER_BACKGROUND_MS))) void lockNow()
    }
    const visible = () => { if (document.visibilityState === 'visible') check(true); else touch() }
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    events.forEach(e => window.addEventListener(e, touch, { passive: true }))
    document.addEventListener('visibilitychange', visible)
    const timer = window.setInterval(() => check(), 15_000)
    return () => { events.forEach(e => window.removeEventListener(e, touch)); document.removeEventListener('visibilitychange', visible); window.clearInterval(timer) }
  }, [user, lockable, locked, signOut, lockNow])

  if (user === undefined) return <Shell><div role="status" className="grid flex-1 place-items-center text-sm text-[var(--muted)]">Loading…</div></Shell>
  if (!user) return <Shell><SignIn notice={notice} onDone={() => { setNotice(''); void checkSession() }} /></Shell>
  if (locked) return <Shell><LockScreen name={user.name} onUnlocked={() => { lastActive.current = Date.now(); setLocked(false) }} onSignedOut={m => void signOut(m)} /></Shell>
  return <Signed name={user.name} lockable={lockable} onLockChanged={refreshLockable} onSignOut={() => void signOut()} />
}

function Shell({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const q = window.matchMedia('(prefers-color-scheme: dark)'); const set = () => setDark(q.matches); set()
    q.addEventListener('change', set); return () => q.removeEventListener('change', set)
  }, [])
  useEffect(() => { document.body.style.background = dark ? '#0a1727' : '#ffffff' }, [dark])
  return <div data-theme={dark ? 'dark' : 'light'} className="min-h-dvh w-full bg-[var(--bg)] text-[var(--text)]"><div className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col" style={{ paddingTop: 'env(safe-area-inset-top)' }}>{children}</div></div>
}

function Brand() {
  return <div className="flex items-center gap-3"><img src="/icon-192.png" alt="" width={36} height={36} className="rounded-lg" /><span className="text-lg font-semibold tracking-[1px]">MANSHYA</span></div>
}

function SignIn({ notice, onDone }: { notice: string; onDone: () => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [forgot, setForgot] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({})
    try { await api('login', { email, password }); onDone() }
    catch (er) { setError(er instanceof Error ? er.message : 'Sign-in failed.'); setErrors((er as { errors?: Record<string, string> }).errors ?? {}); setBusy(false) }
  }
  return <main className="flex flex-1 flex-col justify-center px-5 py-8">
    <Brand />
    <h1 className="mt-8 text-[32px] leading-tight font-semibold tracking-[-1px]">Welcome back</h1>
    <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Sign in to see your accounts and manage your money.</p>
    <div className="mt-6 space-y-4">
      {notice && <Banner>{notice}</Banner>}
      {forgot ? <ForgotPassword onBack={() => setForgot(false)} /> : <form onSubmit={submit} noValidate className="space-y-4">
        {error && <Banner tone="error">{error}</Banner>}
        <Field id="m-email" type="email" label="Email address" value={email} onChange={setEmail} error={errors.email} autoComplete="email" />
        <Field id="m-password" type="password" label="Password" value={password} onChange={setPassword} error={errors.password} autoComplete="current-password" />
        <button className={`${primary} w-full`} disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="min-h-11 w-full text-sm font-medium underline" onClick={() => setForgot(true)}>Forgot your password?</button>
      </form>}
      <div className="border-t border-[var(--line)] pt-5 text-center text-sm text-[var(--muted)]">New to Manshya? <a className="font-semibold underline text-[var(--text)]" href="/apply">Apply for an account</a></div>
      <p className="text-center text-xs leading-5 text-[var(--muted)]">Manshya is a digital bank being built by VINK Group Pty Ltd. Our banking licence is in the process of registration.</p>
    </div>
  </main>
}

function Signed({ name, lockable, onLockChanged, onSignOut }: { name: string; lockable: boolean; onLockChanged: () => void; onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>('home'), [sub, setSub] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState('')
  const [filters, setFilters] = useState<Filters>(noFilters), [page, setPage] = useState(1), [current, setCurrent] = useState(''), [unread, setUnread] = useState(0)
  const [installEvent, setInstallEvent] = useState<{ prompt: () => Promise<void> } | null>(null)

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page) }); if (current) qs.set('account', current)
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v)
    setData(await api<Data>(`accounts?${qs}`))
  }, [page, filters, current])
  const loadUnread = useCallback(async () => { try { setUnread((await api<{ unread: number }>('notifications')).unread) } catch { /* optional */ } }, [])
  useEffect(() => { load().catch(e => setError(e instanceof Error ? e.message : 'Could not load your account.')) }, [load])
  useEffect(() => { void loadUnread() }, [loadUnread, data?.transactions.length])
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (isTab(t)) setTab(t) }, [])
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setInstallEvent(e as unknown as { prompt: () => Promise<void> }) }
    window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h)
  }, [])
  const go = (t: Tab, s: string | null = null) => { setTab(t); setSub(s); window.scrollTo({ top: 0 }) }
  const refresh = async (open?: string) => { if (open) { setCurrent(open); setPage(1); setFilters(noFilters) } else await load(); void loadUnread() }

  const account = data?.account ?? null
  const active = account?.status === 'active', opened = active || account?.status === 'approved', savings = account?.type === 'Savings'
  const live = !!data?.live

  let body: ReactNode
  if (error) body = <Banner tone="error">{error}</Banner>
  else if (!data) body = <div role="status" className={card}>Loading your account…</div>
  else if (!account) body = <div className={card}><h2 className="text-2xl font-semibold">Open your account</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">You do not have an account yet. Finish your application and your account number appears here.</p><a href="/apply" className={`${primary} mt-5 w-full`}>Continue your application</a></div>
  else if (tab === 'home') body = <Home lockable={lockable} data={data} account={account} opened={!!opened} active={!!active} savings={savings} go={go} refresh={refresh} setCurrent={n => { setCurrent(n); setPage(1); setFilters(noFilters) }} />
  else if (!opened) body = <Banner>This area opens when your account is approved. You will get an email and a message here.</Banner>
  else if (tab === 'pay') body = (
    <Menu title="Pay and receive" sub={sub} setSub={setSub} items={[
      ['send', 'Send money', 'To a Manshya account, a saved person, or your own accounts'],
      ['cash', 'Send cash', 'Anyone with a mobile number can collect it'],
      ['code', 'Cash code', 'Withdraw cash without a card'],
      ['withdraw', 'Withdraw', 'To a bank account or mobile money'],
      ['bills', 'Pay bills', 'Airtime, utilities and more'],
      ['receive', 'Receive money', 'Your account details to share'],
    ]}>{id => {
      const gate = (n: ReactNode) => <Locked locked={!live}>{n}</Locked>
      const everydayOnly = (n: ReactNode) => savings ? <Banner>This is paid from your everyday account. Move money out of savings first, from Send money.</Banner> : gate(n)
      if (id === 'send') return gate(<SendMoney data={data} account={account as Account} onDone={refresh} />)
      if (id === 'cash') return everydayOnly(<SendCash account={account as Account} onDone={refresh} />)
      if (id === 'code') return everydayOnly(<CashCode accountNumber={account.accountNumber} onDone={refresh} />)
      if (id === 'withdraw') return everydayOnly(<Withdraw data={data} account={account as Account} onDone={refresh} />)
      if (id === 'bills') return everydayOnly(<Bills account={account} onDone={refresh} />)
      return gate(<Receive data={data} account={account} />)
    }}</Menu>)
  else if (tab === 'cards') body = <Locked locked={!live}><Cards account={account} /></Locked>
  else if (tab === 'activity') body = <div className="space-y-6"><Transactions data={data} filters={filters} setFilters={f => { setFilters(f); setPage(1) }} page={page} setPage={setPage} /><Statements account={account as Account} /></div>
  else body = (
    <Menu title="More" sub={sub} setSub={setSub} items={[
      ['notifications', unread ? `Notifications (${unread} new)` : 'Notifications', 'Alerts about your money and account'],
      ['savings', 'Savings', 'Goals and moving money to savings'],
      ['people', 'Saved people', 'Beneficiaries you pay often'],
      ['letter', 'Account letter', 'Proof of your account'],
      ['security', 'App lock and phone alerts', 'PIN, fingerprint or face, alerts on this phone'],
      ['settings', 'Settings and security', 'Address, contact details, password, devices'],
    ]} footer={<MoreFooter installEvent={installEvent} onSignOut={onSignOut} />}>{id => {
      if (id === 'notifications') return <Notifications onRead={loadUnread} />
      if (id === 'savings') return <Locked locked={!live}><Savings accounts={data.accounts} onDone={refresh} /></Locked>
      if (id === 'people') return <Beneficiaries />
      if (id === 'letter') return <ConfirmationLetter />
      if (id === 'security') return <AppSecurity onChanged={onLockChanged} />
      return <Settings />
    }}</Menu>)

  return <Shell>
    <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[var(--line)] bg-[var(--surface)] px-5 py-3"><Brand />
      <button className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-sm" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => go('more', 'notifications')}>
        <Icon d={<><path d="M6 17V11a6 6 0 1 1 12 0v6l1.5 2h-15z" /><path d="M10 21h4" /></>} />{unread > 0 && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-[#14C38E]" />}
      </button></header>
    <main id="app-main" className="flex-1 space-y-5 px-4 pt-5" style={{ paddingBottom: 'calc(96px + env(safe-area-inset-bottom))' }}>
      {data && data.accounts.length > 1 && tab === 'home' && <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Choose an account">{data.accounts.map(a => <button key={a.accountNumber} aria-pressed={a.accountNumber === account?.accountNumber} onClick={() => { setCurrent(a.accountNumber); setPage(1); setFilters(noFilters) }} className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${a.accountNumber === account?.accountNumber ? 'bg-[#14C38E] text-[#0B1F3A]' : 'border border-[var(--line)] bg-[var(--surface)]'}`}>{accountName(a)}</button>)}</div>}
      {data && !live && tab !== 'home' && <Banner>We do not hold a banking licence yet, so money services cannot be used until the Bank of Zambia grants it.</Banner>}
      {body}
    </main>
    <nav aria-label="App" className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <ul className="mx-auto grid max-w-[560px] grid-cols-5">{(Object.keys(tabNames) as Tab[]).map(t => <li key={t}><button onClick={() => go(t)} aria-current={tab === t ? 'page' : undefined} className={`relative flex min-h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold ${tab === t ? 'text-[var(--green)]' : 'text-[var(--muted)]'}`}>{icons[t]}{tabNames[t]}{t === 'more' && unread > 0 && <span className="absolute right-[28%] top-2 h-2 w-2 rounded-full bg-[#14C38E]" />}</button></li>)}</ul>
    </nav>
    <span className="sr-only">Signed in as {name}</span>
  </Shell>
}

function Home({ lockable, data, account, opened, active, savings, go, refresh, setCurrent }: { lockable: boolean; data: Data; account: Account; opened: boolean; active: boolean; savings: boolean; go: (t: Tab, s?: string | null) => void; refresh: (open?: string) => Promise<void>; setCurrent: (n: string) => void }) {
  void setCurrent
  const [hide, setHide] = useState(false)
  const quick: [string, string, () => void][] = [['Send', 'send', () => go('pay', 'send')], ['Cash code', 'code', () => go('pay', 'code')], ['Pay bills', 'bills', () => go('pay', 'bills')], ['Card', 'card', () => go('cards')]]
  return <>
    <section className="rounded-2xl bg-[#0B1F3A] p-6 text-white" aria-label="Balance">
      <p className="text-[11px] font-semibold tracking-[2px] text-[#6ce0b9]">{account.type.toUpperCase()} ACCOUNT · ZMW</p>
      <div className="mt-3 flex items-center justify-between gap-3"><p className="text-[36px] leading-tight font-semibold tracking-[-1px]" aria-live="polite">{hide ? 'K ••••' : active || account.balance ? formatMoney(account.balance) : 'K 0.00'}</p>
        <button className="min-h-11 rounded-lg px-3 text-xs underline" onClick={() => setHide(!hide)} aria-pressed={hide}>{hide ? 'Show' : 'Hide'}</button></div>
      <p className="mt-3 text-sm text-[#c3d2de]">Account <b className="font-mono tracking-wide text-white">{account.accountNumber}</b></p>
      <p className="mt-1 text-xs text-[#c3d2de]">{account.status === 'active' ? 'Active' : account.status === 'approved' ? 'Approved. Awaiting first deposit' : account.status === 'pending-approval' ? 'Pending approval' : account.status}</p>
    </section>
    {!lockable && <button className="w-full rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4 text-start text-sm" onClick={() => go('more', 'security')}><b>Protect your app.</b> Set a PIN or fingerprint unlock so it locks when you step away. <span className="underline">Set up</span></button>}
    {!data.live && <Banner>We do not hold a banking licence yet. You cannot make deposits, transfers, withdrawals or payments until the Bank of Zambia grants our licence. Your balance stays K 0.00 until then.</Banner>}
    {account.status === 'pending-approval' && <Banner>Your application is waiting for approval. We will email you when it is approved.</Banner>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call +260 955 548 500 for help.</Banner>}
    {data.commitment && (account.status === 'approved' || data.commitment.paidAt) && (data.live ? !!data.commitment.paidAt : true) && <CommitmentPanel c={data.commitment} accountNumber={account.accountNumber} onDone={refresh} />}
    {opened && <div className="grid grid-cols-4 gap-2" role="group" aria-label="Quick actions">{quick.map(([label, , fn]) => <button key={label} onClick={fn} disabled={savings && label !== 'Send' && label !== 'Card'} className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-1 text-xs font-semibold disabled:opacity-50">{label}</button>)}</div>}
    {opened && <section className={card} aria-labelledby="recent"><div className="flex items-center justify-between"><h2 id="recent" className="text-lg font-semibold">Recent activity</h2><button className="min-h-11 text-sm font-semibold underline" onClick={() => go('activity')}>See all</button></div>
      {!data.transactions.length ? <p className="mt-3 text-sm text-[var(--muted)]">No transactions yet.</p> : <ul className="mt-2 divide-y divide-[var(--line)]">{data.transactions.slice(0, 5).map(t => <li key={t.id} className="flex items-start justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{labels[t.type] ?? t.type}{t.counterpartyName ? ` · ${t.counterpartyName}` : ''}</p><p className="text-xs text-[var(--muted)]">{when(t.createdAt)}</p></div><p className={`shrink-0 text-sm font-semibold ${t.direction === 'credit' ? 'text-[var(--green)]' : ''}`}>{t.direction === 'credit' ? '+' : '−'}{formatMoney(t.amount)}</p></li>)}</ul>}
    </section>}
  </>
}

function Menu({ title, items, sub, setSub, children, footer }: { title: string; items: [string, string, string][]; sub: string | null; setSub: (s: string | null) => void; children: (id: string) => ReactNode; footer?: ReactNode }) {
  const current = items.find(i => i[0] === sub)
  if (current) return <div className="space-y-4"><button className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold" onClick={() => setSub(null)}>← {title}</button>{children(current[0])}</div>
  return <div className="space-y-4"><h1 className="text-2xl font-semibold tracking-[-0.5px]">{title}</h1>
    <ul className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">{items.map(([id, label, hint]) => <li key={id}><button onClick={() => setSub(id)} className="flex min-h-16 w-full items-center justify-between gap-3 px-5 py-3 text-start"><span><span className="block text-[15px] font-semibold">{label}</span><span className="block text-xs text-[var(--muted)]">{hint}</span></span><span aria-hidden="true" className="text-[var(--muted)]">›</span></button></li>)}</ul>{footer}</div>
}

function Receive({ data, account }: { data: Data; account: Account }) {
  return <div className={card}><h2 className="text-2xl font-semibold">Receive money</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Give these details to anyone who wants to pay you.</p>
    <dl className="mt-4 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-4 text-sm">{([['Bank', 'Manshya Bank Ltd'], ['Account number', account.accountNumber], ['Account type', account.type]] as const).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-3"><dt className="text-[var(--muted)]">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
    <p className="mt-4 text-sm leading-6 text-[var(--muted)]">To add money from another bank or mobile money, pay using your account number as the reference. {data.depositInstructions ?? 'Call +260 955 548 500 for our deposit details.'}</p>
    <button className={`${secondary} mt-4 w-full`} onClick={() => void navigator.clipboard?.writeText(account.accountNumber)}>Copy account number</button></div>
}

function MoreFooter({ installEvent, onSignOut }: { installEvent: { prompt: () => Promise<void> } | null; onSignOut: () => void }) {
  const [standalone, setStandalone] = useState(true), [ios, setIos] = useState(false)
  useEffect(() => { setStandalone(window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true); setIos(/iphone|ipad|ipod/i.test(navigator.userAgent)) }, [])
  return <div className="space-y-4">
    {!standalone && (installEvent
      ? <button className={`${secondary} w-full`} onClick={() => void installEvent.prompt()}>Add Manshya to your home screen</button>
      : ios ? <Banner>To add Manshya to your home screen, tap the Share button in Safari, then “Add to Home Screen”.</Banner> : null)}
    <a href="tel:+260955548500" className={`${secondary} w-full`}>Call us: +260 955 548 500</a>
    <button className={`${secondary} w-full`} onClick={onSignOut}>Sign out</button>
    <p className="px-2 text-center text-xs leading-5 text-[var(--muted)]">Manshya is a digital bank being built by VINK Group Pty Ltd. Our banking licence is in the process of registration. Nothing from your account is kept on this phone.</p>
  </div>
}

