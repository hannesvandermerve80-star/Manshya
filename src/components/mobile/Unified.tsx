'use client'

import Image from 'next/image'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { formatMoney } from '@/lib/money'
import { api, Banner, secondary } from '../manshya/banking-ui'
import { accountName, labels, Locked, noFilters, SendCash, SendMoney, Statements, Transactions, Withdraw, type Account, type Data, type Filters } from '../manshya/AccountDashboard'
import { Beneficiaries, Bills, Cards, ForgotPassword, Loans, Notifications, Savings, Scheduled, Settings } from '../manshya/BankingExtras'
import CashCode from '../manshya/CashCode'
import CommitmentPanel from '../manshya/CommitmentPanel'
import ConfirmationLetter from '../manshya/ConfirmationLetter'
import SupportForm from '../manshya/SupportForm'
import { Converter, QuoteForm, RateBoard } from '../manshya/FxExchange'
import { AppSecurity } from '../manshya/app-security'
import { Icon, type IconName } from './icons'

type ScreenId = 'home' | 'transact' | 'accounts' | 'cards' | 'save' | 'loans' | 'insurance' | 'payments' | 'fx' | 'more' | 'profile'
const nav: { id: ScreenId; label: string; group: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', group: 'Overview', icon: 'home' },
  { id: 'transact', label: 'Transact', group: 'Banking', icon: 'transact' },
  { id: 'accounts', label: 'Accounts', group: 'Banking', icon: 'accounts' },
  { id: 'cards', label: 'Cards', group: 'Banking', icon: 'cards' },
  { id: 'save', label: 'Save', group: 'Grow', icon: 'save' },
  { id: 'loans', label: 'Loans', group: 'Grow', icon: 'loans' },
  { id: 'insurance', label: 'Insurance', group: 'Grow', icon: 'insurance' },
  { id: 'payments', label: 'Bills and people', group: 'Services', icon: 'payments' },
  { id: 'fx', label: 'Exchange rates', group: 'Services', icon: 'globe' },
  { id: 'more', label: 'More', group: 'Support', icon: 'more' },
  { id: 'profile', label: 'Profile and security', group: 'Support', icon: 'profile' },
]
const mobileNav: ScreenId[] = ['home', 'transact', 'accounts', 'cards', 'more']
const isScreen = (v: string | null): v is ScreenId => !!v && nav.some(n => n.id === v)
const legacyTabs: Record<string, ScreenId> = { pay: 'transact', activity: 'accounts' }

const readTheme = () => { try { return localStorage.getItem('manshya-theme') } catch { return null } }
const writeTheme = (t: string) => { try { localStorage.setItem('manshya-theme', t) } catch { /* the choice just is not remembered */ } }

export function Shell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState('light')
  useEffect(() => { const saved = readTheme(); setTheme(saved === 'dark' || saved === 'light' ? saved : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') }, [])
  useEffect(() => { document.body.style.background = theme === 'dark' ? '#0d1122' : '#f3f4f8' }, [theme])
  return <div className={`bank-app theme-${theme} one-app`} data-theme={theme} style={{ paddingTop: 'env(safe-area-inset-top)' }}><ThemeContext.Provider value={{ theme, setTheme: (t: string) => { setTheme(t); writeTheme(t) } }}>{children}</ThemeContext.Provider></div>
}

const ThemeContext = createContext<{ theme: string; setTheme: (t: string) => void }>({ theme: 'light', setTheme: () => undefined })

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className="brand"><Image src={compact ? '/assets/manshya-bank-icon.png' : '/assets/manshya-bank-logo.png'} alt="Manshya Bank" width={compact ? 38 : 150} height={compact ? 37 : 37} unoptimized priority /></div>
}

/* ---------- sign in ---------- */
export function SignIn({ notice, onDone }: { notice: string; onDone: () => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [forgot, setForgot] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({})
    try { await api('login', { email, password }); onDone() }
    catch (er) { setError(er instanceof Error ? er.message : 'Sign-in failed.'); setErrors((er as { errors?: Record<string, string> }).errors ?? {}); setBusy(false) }
  }
  return <main className="auth-shell">
    <section className="auth-story">
      <div className="auth-brand"><Image src="/assets/manshya-bank-icon.png" alt="" width={42} height={41} unoptimized /><span>MANSHYA<small>BANK</small></span></div>
      <div className="auth-prelogin-carousel"><article className="auth-slide future" style={{ position: 'relative' }}>
        <Image src="/assets/manshya-bank-hero.png" alt="" fill priority sizes="60vw" unoptimized />
        <div className="auth-slide-shade" />
        <div className="auth-slide-copy"><span className="auth-kicker">YOUR MONEY, CLEARLY</span><h1>Bank from anywhere.<br /><em>Stay in control.</em></h1><p>Send money, pay bills, save toward a goal and apply for a loan from one app.</p></div>
      </article></div>
      <div className="auth-trust"><span><b>Locks</b> when you step away</span><span><b>Alerts</b> for money in and out</span><span><b>Licensed</b> by the Bank of Zambia</span></div>
    </section>
    <section className="auth-panel">
      <div className="auth-mobile-brand"><Image src="/assets/manshya-bank-logo.png" alt="Manshya Bank" width={203} height={50} priority unoptimized /></div>
      <div className="auth-heading"><span>WELCOME BACK</span><h2>Sign in securely</h2><p>Access your accounts and manage your money.</p></div>
      {notice && <div className="auth-error" role="status">{notice}</div>}
      {forgot ? <ForgotPassword onBack={() => setForgot(false)} /> : <form onSubmit={submit} noValidate className="auth-form">
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label><span>Email address</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.com" aria-invalid={!!errors.email} />{errors.email && <em>{errors.email}</em>}</label>
        <label><span>Password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" aria-invalid={!!errors.password} />{errors.password && <em>{errors.password}</em>}</label>
        <button className="auth-submit" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in to Manshya'}<span>→</span></button>
        <button type="button" className="auth-link" onClick={() => setForgot(true)}>Forgot your password?</button>
      </form>}
      <div className="auth-explore"><span>New to Manshya?</span><a href="/apply">Apply for an account<small>Open your account online with your ID and a selfie</small></a></div>
      <div className="auth-disclaimer"><span>Run by VINK Group Pty Ltd</span><p>Manshya is a digital bank licensed by the Bank of Zambia. Call +260 955 548 500 if you need help.</p></div>
    </section>
  </main>
}

/* ---------- signed-in app ---------- */
const money = (n: number) => formatMoney(n)
const greeting = () => { const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Lusaka' })); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }
const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })

function PageHead({ eyebrow, title, text, action }: { eyebrow: string; title: string; text: string; action?: ReactNode }) {
  return <div className="page-title"><div><span>{eyebrow}</span><h1>{title}</h1><p>{text}</p></div>{action}</div>
}
function Back({ label, onClick }: { label: string; onClick: () => void }) { return <button type="button" className="one-back" onClick={onClick}><Icon name="arrow" size={16} />{label}</button> }

function Tiles({ items, onPick }: { items: [string, string, string, IconName][]; onPick: (id: string) => void }) {
  return <div className="service-grid">{items.map(([id, title, text, icon]) => <button key={id} onClick={() => onPick(id)}><span><Icon name={icon} /></span><strong>{title}</strong><small>{text}</small><Icon name="arrow" /></button>)}</div>
}

export function Signed({ name, lockable, onLockChanged, onSignOut }: { name: string; lockable: boolean; onLockChanged: () => void; onSignOut: () => void }) {
  const [screen, setScreen] = useState<ScreenId>('home'), [sub, setSub] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState('')
  const [filters, setFilters] = useState<Filters>(noFilters), [page, setPage] = useState(1), [current, setCurrent] = useState(''), [unread, setUnread] = useState(0)
  const [installEvent, setInstallEvent] = useState<{ prompt: () => Promise<void> } | null>(null), [collapsed, setCollapsed] = useState(false)
  const { theme, setTheme } = useContext(ThemeContext)

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page) }); if (current) qs.set('account', current)
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v)
    setData(await api<Data>(`accounts?${qs}`))
  }, [page, filters, current])
  const loadUnread = useCallback(async () => { try { setUnread((await api<{ unread: number }>('notifications')).unread) } catch { /* optional */ } }, [])
  useEffect(() => { load().catch(e => setError(e instanceof Error ? e.message : 'Could not load your account.')) }, [load])
  useEffect(() => { void loadUnread() }, [loadUnread, data?.transactions.length])
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t && legacyTabs[t]) setScreen(legacyTabs[t]); else if (isScreen(t)) setScreen(t) }, [])
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setInstallEvent(e as unknown as { prompt: () => Promise<void> }) }
    window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h)
  }, [])
  const go = (s: ScreenId, sb: string | null = null) => { setScreen(s); setSub(sb); window.scrollTo({ top: 0 }) }
  const refresh = async (open?: string) => { if (open) { setCurrent(open); setPage(1); setFilters(noFilters) } else await load(); void loadUnread() }
  const choose = (n: string) => { setCurrent(n); setPage(1); setFilters(noFilters) }

  const account = data?.account ?? null
  const active = account?.status === 'active', opened = active || account?.status === 'approved', savings = account?.type === 'Savings'
  const live = !!data?.live
  const initials = name.split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase()
  const currentNav = nav.find(n => n.id === screen)!
  const groups = useMemo(() => [...new Set(nav.map(n => n.group))], [])
  const gate = (n: ReactNode) => <Locked locked={!live}>{n}</Locked>
  const everyday = (n: ReactNode) => savings ? <Banner>This is paid from your everyday account. Switch to it, or move money out of savings first from Send money.</Banner> : gate(n)

  function Switcher() {
    if (!data || data.accounts.length < 2) return null
    return <div className="one-switch" role="group" aria-label="Choose an account">{data.accounts.map(a => <button key={a.accountNumber} className={a.accountNumber === account?.accountNumber ? 'active' : ''} aria-pressed={a.accountNumber === account?.accountNumber} onClick={() => choose(a.accountNumber)}>{accountName(a)}<small>{a.accountNumber.slice(-4).padStart(8, '•')}</small></button>)}</div>
  }

  let body: ReactNode
  if (error) body = <div className="page"><Banner tone="error">{error}</Banner></div>
  else if (!data) body = <div className="page"><div role="status" className="content-card">Loading your account…</div></div>
  else if (!account) body = <div className="page"><div className="content-card"><h2>Open your account</h2><p className="one-muted">You do not have an account yet. Finish your application and your account number appears here as soon as it is approved.</p><a className="app-button primary" href="/apply">Continue your application</a></div></div>
  else if (screen === 'home') body = <HomeScreen name={name} lockable={lockable} data={data} account={account} opened={!!opened} active={!!active} savings={savings} go={go} refresh={refresh} switcher={<Switcher />} />
  else if (!opened) body = <div className="page"><Banner>This area opens when your account is approved. You will get an email and a message here.</Banner></div>
  else if (screen === 'transact') {
    const items: [string, string, string, IconName][] = [['send', 'Send money', 'To a Manshya account, a saved person or your own accounts', 'send'], ['cash', 'Send cash', 'Anyone with a mobile number can collect it', 'cash'], ['code', 'Cash code', 'Withdraw cash without a card', 'scan'], ['withdraw', 'Withdraw', 'To a bank account or mobile money', 'receive'], ['scheduled', 'Scheduled', 'Once, weekly or monthly transfers', 'calendar'], ['receive', 'Receive money', 'Your account details to share', 'receipt']]
    body = <div className="page">{sub ? <><Back label="Transact" onClick={() => setSub(null)} /><div className="one-form">{
      sub === 'send' ? gate(<SendMoney data={data} account={account as Account} onDone={refresh} />)
      : sub === 'cash' ? everyday(<SendCash account={account as Account} onDone={refresh} />)
      : sub === 'code' ? everyday(<CashCode accountNumber={account.accountNumber} onDone={refresh} />)
      : sub === 'withdraw' ? everyday(<Withdraw data={data} account={account as Account} onDone={refresh} />)
      : sub === 'scheduled' ? everyday(<Scheduled account={account} />)
      : gate(<Receive data={data} account={account} />)}</div></>
      : <><PageHead eyebrow="MOVE MONEY" title="Transact" text="Send, schedule, withdraw and receive money." action={<button className="app-button primary" onClick={() => setSub('send')}><Icon name="send" size={17} /> New payment</button>} /><Switcher /><Tiles items={items} onPick={setSub} /></>}</div>
  } else if (screen === 'accounts') {
    body = <div className="page"><PageHead eyebrow="ACCOUNTS" title="Your accounts" text="Balances, activity, statements and your account letter." /><Switcher />
      <div className="content-card one-balance"><small>{accountName(account).toUpperCase()} · ZMW</small><strong>{money(account.balance)}</strong><span>Account <b>{account.accountNumber}</b> · {account.status === 'active' ? 'Active' : account.status === 'approved' ? 'Approved. Awaiting first deposit' : account.status}</span></div>
      <div className="one-form"><Transactions data={data} filters={filters} setFilters={f => { setFilters(f); setPage(1) }} page={page} setPage={setPage} /><Statements account={account as Account} /><ConfirmationLetter /></div></div>
  } else if (screen === 'cards') body = <div className="page"><PageHead eyebrow="CARDS" title="Cards" text="Request and manage your Visa or Mastercard debit card." /><div className="one-form">{gate(<Cards account={account} />)}</div></div>
  else if (screen === 'save') body = <div className="page"><PageHead eyebrow="SAVE" title="Savings and fixed deposits" text="Set a goal, move money in and out of your own accounts, or lock a savings account until a date." /><div className="one-form">{gate(<Savings accounts={data.accounts} onDone={refresh} />)}</div></div>
  else if (screen === 'loans') body = <div className="page"><PageHead eyebrow="BORROW" title="Loans" text="Apply online. Our team reviews every application and shows the full cost in writing before you accept." /><div className="one-form">{savings ? <Banner>Apply from your everyday account. Switch accounts first.</Banner> : gate(<Loans account={account} />)}</div></div>
  else if (screen === 'insurance') body = <div className="page"><PageHead eyebrow="INSURE" title="Insurance" text="Ask for a quote on life, health, home, vehicle, travel or business cover. Cover is provided by the insurer; Manshya acts as an intermediary." /><div className="one-form"><div className="content-card"><SupportForm topic="Insurance enquiry" /></div></div></div>
  else if (screen === 'payments') {
    const items: [string, string, string, IconName][] = [['bills', 'Pay bills', 'Airtime, utilities and more', 'receipt'], ['people', 'Saved people', 'Beneficiaries you pay often', 'users'], ['scheduled', 'Scheduled transfers', 'Once, weekly or monthly', 'calendar']]
    body = <div className="page">{sub ? <><Back label="Bills and people" onClick={() => setSub(null)} /><div className="one-form">{sub === 'bills' ? everyday(<Bills account={account} onDone={refresh} />) : sub === 'people' ? <Beneficiaries /> : everyday(<Scheduled account={account} />)}</div></>
      : <><PageHead eyebrow="SERVICES" title="Bills and people" text="Pay bills, keep the people you pay often, and schedule payments." /><Tiles items={items} onPick={setSub} /></>}</div>
  } else if (screen === 'fx') body = <div className="page"><PageHead eyebrow="EXCHANGE" title="Exchange rates" text="Reference rates against the kwacha. Our treasury team confirms every quote with you directly." /><div className="one-form"><Converter /><RateBoard /><QuoteForm /></div></div>
  else if (screen === 'more') {
    const items: [string, string, string, IconName][] = [['notifications', unread ? `Notifications (${unread} new)` : 'Notifications', 'Alerts about your money and account', 'bell'], ['save', 'Savings', 'Goals and fixed deposits', 'save'], ['loans', 'Loans', 'Apply online', 'loans'], ['insurance', 'Insurance', 'Ask for a quote', 'insurance'], ['payments', 'Bills and people', 'Bills, saved people, scheduled', 'payments'], ['fx', 'Exchange rates', 'Rates and quotes', 'globe'], ['profile', 'Profile and security', 'App lock, password, devices', 'settings']]
    body = <div className="page">{sub === 'notifications' ? <><Back label="More" onClick={() => setSub(null)} /><div className="one-form"><Notifications onRead={loadUnread} /></div></>
      : <><PageHead eyebrow="MORE" title="More services" text="Everything else, in one place." /><Tiles items={items} onPick={id => id === 'notifications' ? setSub('notifications') : go(id as ScreenId)} />
        <Footer installEvent={installEvent} onSignOut={onSignOut} /></>}</div>
  } else body = <div className="page"><PageHead eyebrow="PROFILE" title="Profile and security" text="Your details, app lock, phone alerts, password and signed-in devices." />
    <div className="one-form"><div className="content-card one-profile"><span className="large-avatar">{initials}</span><div><strong>{name}</strong><small>Account {account.accountNumber}</small></div>
      <button className="app-button secondary" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} /> {theme === 'dark' ? 'Light' : 'Dark'} mode</button></div>
      <AppSecurity onChanged={onLockChanged} /><Settings /><Footer installEvent={installEvent} onSignOut={onSignOut} /></div></div>

  return <>
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-head"><Brand compact={collapsed} /><button aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} onClick={() => setCollapsed(!collapsed)}><Icon name="menu" /></button></div>
      <nav aria-label="Main">{groups.map(g => <div key={g}><span>{g}</span>{nav.filter(n => n.group === g).map(n => <button key={n.id} className={screen === n.id ? 'active' : ''} aria-current={screen === n.id ? 'page' : undefined} onClick={() => go(n.id)}><Icon name={n.icon} /><strong>{n.label}</strong></button>)}</div>)}</nav>
      <a className="sidebar-support" href="tel:+260955548500"><Icon name="support" /><span><strong>Need help?</strong><small>+260 955 548 500</small></span></a>
    </aside>
    <div className="app-frame">
      <header className="app-header">
        <div className="mobile-brand"><Brand compact /></div>
        <div className="desktop-page-name"><span>{currentNav.group}</span><strong>{currentNav.label}</strong></div>
        <div className="header-actions">
          <button className="icon-button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
          <button className="icon-button notification-button" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => go('more', 'notifications')}><Icon name="bell" />{unread > 0 && <i>{unread}</i>}</button>
          <button className="header-profile" onClick={() => go('profile')}><span>{initials}</span><div><strong>{name.split(' ')[0]}</strong><small>Personal</small></div></button>
        </div>
      </header>
      <main id="app-main" className="main-content">{data && !live && screen !== 'home' && <div className="page" style={{ paddingBottom: 0 }}><Banner>Money services are not available on your account yet. We will tell you when they are.</Banner></div>}{body}</main>
    </div>
    <nav className="mobile-nav" aria-label="App">{mobileNav.map(id => { const n = nav.find(x => x.id === id)!; return <button key={id} className={screen === id ? 'active' : ''} aria-current={screen === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={n.icon} /><span>{id === 'more' ? 'More' : n.label}</span></button> })}</nav>
    <span className="sr-only">Signed in as {name}</span>
  </>
}

function Receive({ data, account }: { data: Data; account: Account }) {
  return <div className="content-card"><h2>Receive money</h2><p className="one-muted">Give these details to anyone who wants to pay you.</p>
    <dl className="one-dl">{([['Bank', 'Manshya Bank'], ['Account number', account.accountNumber], ['Account type', account.type]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p className="one-muted">To add money from another bank or mobile money, pay using your account number as the reference. {data.depositInstructions ?? 'Call +260 955 548 500 for our deposit details.'}</p>
    <button className={secondary} onClick={() => void navigator.clipboard?.writeText(account.accountNumber)}>Copy account number</button></div>
}

function Footer({ installEvent, onSignOut }: { installEvent: { prompt: () => Promise<void> } | null; onSignOut: () => void }) {
  const [standalone, setStandalone] = useState(true), [ios, setIos] = useState(false)
  useEffect(() => { setStandalone(window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true); setIos(/iphone|ipad|ipod/i.test(navigator.userAgent)) }, [])
  return <div className="one-footer">
    {!standalone && (installEvent ? <button className="app-button secondary" onClick={() => void installEvent.prompt()}>Add Manshya to your home screen</button> : ios ? <Banner>To add Manshya to your home screen, tap the Share button in Safari, then “Add to Home Screen”.</Banner> : null)}
    <a href="tel:+260955548500" className="app-button secondary">Call us: +260 955 548 500</a>
    <button className="app-button secondary" onClick={onSignOut}>Sign out</button>
    <p>Manshya is a digital bank run by VINK Group Pty Ltd and licensed by the Bank of Zambia. Nothing from your account is kept on this phone.</p>
  </div>
}

function HomeScreen({ name, lockable, data, account, opened, active, savings, go, refresh, switcher }: { name: string; lockable: boolean; data: Data; account: Account; opened: boolean; active: boolean; savings: boolean; go: (s: ScreenId, sub?: string | null) => void; refresh: (open?: string) => Promise<void>; switcher: ReactNode }) {
  const [hide, setHide] = useState(false)
  const [slide, setSlide] = useState(0), [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return
    const t = window.setInterval(() => setSlide(v => (v + 1) % 3), 5000)
    return () => window.clearInterval(t)
  }, [paused])
  const total = data.accounts.reduce((s, a) => s + a.balance, 0)
  const flow = data.cashflow ?? []
  const thisMonth = flow[flow.length - 1], lastMonth = flow[flow.length - 2]
  const maxFlow = Math.max(1, ...flow.flatMap(f => [f.income, f.spending]))
  const goal = data.accounts.find(a => a.type === 'Savings' && a.savingsTarget)
  const pct = goal ? Math.min(100, Math.round((goal.balance / (goal.savingsTarget as number)) * 100)) : 0
  const quick: [string, IconName, () => void, boolean?][] = [
    ['Send money', 'send', () => go('transact', 'send')], ['Receive', 'receive', () => go('transact', 'receive')], ['Pay bills', 'receipt', () => go('payments', 'bills'), savings], ['Cash code', 'scan', () => go('transact', 'code'), savings],
    ['Send cash', 'cash', () => go('transact', 'cash'), savings], ['Withdraw', 'wallet', () => go('transact', 'withdraw'), savings], ['Scheduled', 'calendar', () => go('transact', 'scheduled'), savings], ['Statements', 'statement', () => go('accounts')],
    ['Cards', 'cards', () => go('cards')], ['Exchange', 'globe', () => go('fx')],
  ]
  const items = data.transactions.slice(0, 5)
  return <div className="page home-page">
    <div className="mobile-welcome"><div className="avatar">{name.split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase()}</div><div><span>{greeting()}</span><h1>{name}</h1></div></div>
    <div className="desktop-greeting"><span>{greeting()}</span><h1>{name}</h1></div>
    {switcher}
    <section className="hero-carousel" aria-label="Highlights" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="hero-track" style={{ transform: `translateX(-${slide * 100}%)` }}>
        <article className="hero-slide slide-1" aria-hidden={slide !== 0}>
          <Image src="/assets/manshya-bank-hero.png" alt="" fill priority sizes="(max-width: 760px) 100vw, 1200px" unoptimized />
          <div className="hero-shade" />
          <div className="hero-copy">
            <span className="badge">{accountName(account).toUpperCase()} · ZMW</span>
            <h2 aria-live="polite">{hide ? 'K ••••' : money(account.balance)}</h2>
            <p>Account <b>{account.accountNumber}</b> · {account.status === 'active' ? 'Active' : account.status === 'approved' ? 'Approved. Awaiting first deposit' : account.status === 'pending-approval' ? 'Pending approval' : account.status}</p>
            <button tabIndex={slide === 0 ? 0 : -1} className="app-button primary" onClick={() => setHide(!hide)} aria-pressed={hide}><Icon name={hide ? 'eye' : 'eyeOff'} size={16} /> {hide ? 'Show balance' : 'Hide balance'}</button>
          </div></article>
        <article className="hero-slide slide-2" aria-hidden={slide !== 1}>
          <Image src="/assets/manshya-bank-hero.png" alt="" fill sizes="(max-width: 760px) 100vw, 1200px" unoptimized />
          <div className="hero-shade" />
          <div className="hero-copy">
            <span className="badge">SAVING</span>
            <h2>{goal ? `${accountName(goal)}: ${pct}% saved` : 'Save toward a goal.'}</h2>
            <p>{goal ? `${money(goal.balance)} of ${money(goal.savingsTarget as number)}` : 'Open a savings account and set a target amount.'}</p>
            <button tabIndex={slide === 1 ? 0 : -1} className="app-button primary" onClick={() => go('save')}>{goal ? 'View savings' : 'Open savings'} <Icon name="arrow" size={16} /></button>
          </div></article>
        <article className="hero-slide slide-3" aria-hidden={slide !== 2}>
          <Image src="/assets/manshya-bank-hero.png" alt="" fill sizes="(max-width: 760px) 100vw, 1200px" unoptimized />
          <div className="hero-shade" />
          <div className="hero-copy">
            <span className="badge">SECURITY</span>
            <h2>{lockable ? 'Your app locks itself.' : 'Lock your app.'}</h2>
            <p>{lockable ? 'It locks when you step away. Manage your PIN, fingerprint unlock and cards.' : 'Set a PIN or fingerprint unlock so it locks when you step away.'}</p>
            <button tabIndex={slide === 2 ? 0 : -1} className="app-button primary" onClick={() => go('profile')}>Security settings <Icon name="arrow" size={16} /></button>
          </div></article>
      </div>
      <div className="carousel-dots">
        {['Balance', 'Saving', 'Security'].map((l, i) => <button key={l} className={slide === i ? 'active' : ''} aria-label={`Show ${l}`} aria-current={slide === i} onClick={() => setSlide(i)} />)}
      </div>
    </section>
    {!lockable && <button className="one-nudge" onClick={() => go('profile')}><b>Protect your app.</b> Set a PIN or fingerprint unlock so it locks when you step away. <span>Set it up</span></button>}
    {!data.live && <Banner>Money services are not available on your account yet. You cannot make deposits, transfers, withdrawals or payments until they are switched on.</Banner>}
    {account.status === 'pending-approval' && <Banner>Your application is waiting for approval. We will email you when it is approved.</Banner>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call +260 955 548 500 for help.</Banner>}
    {data.commitment && (account.status === 'approved' || data.commitment.paidAt) && (data.live ? !!data.commitment.paidAt : true) && <CommitmentPanel c={data.commitment} accountNumber={account.accountNumber} onDone={refresh} />}
    <div className="summary-grid">
      <button className="summary-card balance-summary" onClick={() => go('accounts')}><span className="summary-icon"><Icon name="accounts" /></span><span><small>TOTAL BALANCE</small><strong>{hide ? 'K ••••' : money(total)}</strong><em>{data.accounts.length} account{data.accounts.length === 1 ? '' : 's'}</em></span><Icon name="arrow" /></button>
      <div className="summary-card"><span className="summary-icon green"><Icon name="receive" /></span><span><small>MONEY IN · THIS MONTH</small><strong>{money(thisMonth?.income ?? 0)}</strong><em className="positive">{lastMonth ? `Last month ${money(lastMonth.income)}` : 'Since the start of the month'}</em></span></div>
      <div className="summary-card"><span className="summary-icon orange"><Icon name="chart" /></span><span><small>MONEY OUT · THIS MONTH</small><strong>{money(thisMonth?.spending ?? 0)}</strong><em>{lastMonth ? `Last month ${money(lastMonth.spending)}` : 'Since the start of the month'}</em></span></div>
    </div>
    {opened && <section className="content-card quick-panel"><div className="section-head"><div><span>EVERYDAY BANKING</span><h2>Quick actions</h2></div><button onClick={() => go('transact')}>All services <Icon name="arrow" size={16} /></button></div>
      <div className="quick-grid">{quick.map(([label, icon, fn, off]) => <button key={label} onClick={fn} disabled={off}><span><Icon name={icon} /></span><small>{label}</small></button>)}</div></section>}
    {opened && <div className="dashboard-grid">
      <section className="content-card activity-card"><div className="section-head"><div><span>FINANCIAL ACTIVITY</span><h2>Money in and out</h2></div></div>
        <div className="chart-legend"><span><i className="income" />In</span><span><i className="spend" />Out</span></div>
        {flow.some(f => f.income || f.spending) ? <div className="bar-chart" role="img" aria-label={`Money in and out for the last ${flow.length} months`}>{flow.map(f => <div key={f.month}><span><i className="income" style={{ height: `${Math.max(2, (f.income / maxFlow) * 100)}%` }} /><i className="spend" style={{ height: `${Math.max(2, (f.spending / maxFlow) * 100)}%` }} /></span><small>{monthName(f.month)}</small></div>)}</div>
          : <p className="one-muted">Your chart appears here once money moves in or out of this account.</p>}
      </section>
      <section className="content-card goals-card"><div className="section-head"><div><span>SAVINGS</span><h2>Your goal</h2></div><button onClick={() => go('save')}>{goal ? 'View all' : 'Open savings'}</button></div>
        {goal ? <><div className="goal-ring" style={{ '--progress': `${pct}%` } as CSSProperties}><div><strong>{pct}%</strong><small>complete</small></div></div>
          <div className="goal-copy"><strong>{accountName(goal)}</strong><span>{money(goal.balance)} of {money(goal.savingsTarget as number)}</span>{goal.lockedUntil && new Date(goal.lockedUntil) > new Date() && <small>Locked until {new Date(goal.lockedUntil).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'short', year: 'numeric' })}</small>}</div></>
          : <p className="one-muted">Set a savings goal and track your progress here.</p>}
      </section></div>}
    {opened && <div className="dashboard-grid lower">
      <section className="content-card transactions-card"><div className="section-head"><div><span>ACTIVITY</span><h2>Recent transactions</h2></div><button onClick={() => go('accounts')}>See all <Icon name="arrow" size={15} /></button></div>
        <div className="transaction-wrap"><div className="transaction-list">{items.map(t => <button key={t.id} onClick={() => go('accounts')}><span className={`merchant ${t.direction === 'credit' ? 'green' : 'blue'}`}>{(labels[t.type] ?? t.type).slice(0, 2).toUpperCase()}</span><span><strong>{t.counterpartyName ?? t.narrative}</strong><small>{labels[t.type] ?? t.type} · {new Date(t.createdAt).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short' })}</small></span><b className={t.direction === 'credit' ? 'credit' : ''}>{t.direction === 'credit' ? '+' : '−'} {money(t.amount)}</b><Icon name="arrow" size={16} /></button>)}
          {!items.length && <div className="backend-empty compact"><span><Icon name="statement" /></span><h3>No transactions yet</h3><p>Completed activity will appear here.</p></div>}</div></div></section>
      <section className="content-card announcement"><div className="announcement-icon"><Icon name="bell" /></div><span className="badge">IMPORTANT</span><h2>Banking safely online</h2><p>Manshya Bank will never ask for your PIN, password or one-time code by phone or message.</p><button onClick={() => go('profile')}>Security settings <Icon name="arrow" size={15} /></button></section>
    </div>}
  </div>
}
