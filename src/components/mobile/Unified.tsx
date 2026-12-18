'use client'

import { useMarket } from '../manshya/useMarket'
import { marketForCurrency } from '@/lib/market'
import { AtmApprove } from '../manshya/AtmApprove'
import { checkDirectors, MAX_OTHER_DIRECTORS, type Director } from '@/lib/directors'
import { PayQr } from '../manshya/ScanPay'
import Image from 'next/image'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { formatMoney } from '@/lib/money'
import { api, Banner, Field, PasswordField, primary, secondary, SelectField } from '../manshya/banking-ui'
import { accountName, accountTypeName, restrictionText, Locked, noFilters, Statements, Transactions, type Account, type Data, type Filters } from '../manshya/AccountDashboard'
import { Cards, ForgotPassword, Loans, Notifications, Savings, Scheduled, Settings } from '../manshya/BankingExtras'
import CashSend from '../manshya/CashSend'
import Payments from '../manshya/Payments'
import { BeneficiaryManager, OwnTransfer, PayBeneficiary } from '../manshya/Transfers'
import CommitmentPanel from '../manshya/CommitmentPanel'
import ConfirmationLetter from '../manshya/ConfirmationLetter'
import ProofOfPayment from '../manshya/ProofOfPayment'
import SupportForm from '../manshya/SupportForm'
import { Converter, QuoteForm, RateBoard } from '../manshya/FxExchange'
import { AppSecurity } from '../manshya/app-security'
import { Devices } from '../manshya/Devices'
import { Icon, type IconName } from './icons'
import { migrateFavourites } from './shortcuts'

// One place per job: Accounts (balances, history, statements, savings, loans, Cash Send), Transfers (saved
// beneficiaries and your own accounts), Payments (bills by category). No feature has two entries.
type ScreenId = 'home' | 'accounts' | 'transfers' | 'payments' | 'cards' | 'insurance' | 'fx' | 'more' | 'profile'
const nav: { id: ScreenId; label: string; group: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', group: 'Overview', icon: 'home' },
  { id: 'accounts', label: 'Accounts', group: 'Banking', icon: 'accounts' },
  { id: 'transfers', label: 'Transfers', group: 'Banking', icon: 'send' },
  { id: 'payments', label: 'Payments', group: 'Banking', icon: 'receipt' },
  { id: 'cards', label: 'Cards', group: 'Banking', icon: 'cards' },
  { id: 'insurance', label: 'Insurance', group: 'Services', icon: 'insurance' },
  { id: 'fx', label: 'Exchange rates', group: 'Services', icon: 'globe' },
  { id: 'more', label: 'More', group: 'Support', icon: 'more' },
  { id: 'profile', label: 'Profile and security', group: 'Support', icon: 'profile' },
]
const mobileNav: ScreenId[] = ['home', 'accounts', 'transfers', 'payments', 'more']
const isScreen = (v: string | null): v is ScreenId => !!v && nav.some(n => n.id === v)
// Older links keep working: they open where the feature lives now.
const legacyTabs: Record<string, [ScreenId, string | null]> = { pay: ['transfers', null], transact: ['transfers', null], activity: ['accounts', null], save: ['accounts', 'savings'], loans: ['accounts', 'loans'], cash: ['accounts', 'cash-send'], code: ['accounts', 'cash-send'] }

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
  return <div className="brand"><Image src={compact ? '/assets/manshya-bank-icon.png' : '/assets/manshya-bank-logo.png'} alt="Manshya Bank" width={compact ? 38 : 150} height={37} unoptimized priority /></div>
}

/* ---------- sign in ---------- */
export function SignIn({ notice, onDone }: { notice: string; onDone: () => void }) {
  const { info: m } = useMarket()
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
        <div className="auth-slide-copy"><span className="auth-kicker">YOUR MONEY, CLEARLY</span><h1>Bank from anywhere.<br /><em>Stay in control.</em></h1></div>
      </article></div>
      <div className="auth-trust"><span><b>Locks</b> when you step away</span><span><b>Alerts</b> for money in and out</span><span><b>Serving</b> South Africa and Zambia</span></div>
    </section>
    <section className="auth-panel">
      <div className="auth-mobile-brand"><Image src="/assets/manshya-bank-logo.png" alt="Manshya Bank" width={203} height={50} priority unoptimized /></div>
      <div className="auth-heading"><span>WELCOME BACK</span><h2>Sign in</h2></div>
      {notice && <div className="auth-error" role="status">{notice}</div>}
      {forgot ? <ForgotPassword onBack={() => setForgot(false)} /> : <form onSubmit={submit} noValidate className="auth-form">
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label><span className="sr-only">Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="Email" aria-invalid={!!errors.email} />{errors.email && <em>{errors.email}</em>}</label>
        <label><span className="sr-only">Password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" placeholder="Password" aria-invalid={!!errors.password} />{errors.password && <em>{errors.password}</em>}</label>
        <button className="auth-submit" disabled={busy || !email || !password}>{busy ? 'Signing in…' : 'Sign in to Manshya'}<span>→</span></button>
        <button type="button" className="auth-link" onClick={() => setForgot(true)}>Forgot your password?</button>
      </form>}
      <div className="auth-explore"><span>New to Manshya?</span><a href="/apply">Apply for an account</a></div>
      <div className="auth-disclaimer"><span>Run by VINK Group Pty Ltd</span><p>{m.regulator} · {m.phone}</p></div>
    </section>
  </main>
}

/* ---------- signed-in app ---------- */
const money = (n: number) => formatMoney(n)
/** The Commitment account shows once the application is approved (to pay) or after the fee is recorded (receipt). */
const showCommitment = (d: Data, a: Account) => !!d.commitment && (['approved', 'active'].includes(a.status) || !!d.commitment.paidAt)
const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })

function PageHead({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="page-title"><div><h1>{title}</h1></div>{action}</div>
}
function Back({ label, onClick }: { label: string; onClick: () => void }) { return <button type="button" className="one-back" onClick={onClick}><Icon name="arrow" size={16} />{label}</button> }

function Tiles({ items, onPick }: { items: [string, string, IconName][]; onPick: (id: string) => void }) {
  return <div className="service-grid">{items.map(([id, title, icon]) => <button key={id} onClick={() => onPick(id)}><span><Icon name={icon} /></span><strong>{title}</strong><Icon name="arrow" /></button>)}</div>
}

export function Signed({ userId, name, lockable, onLockChanged, onSignOut }: { userId: number | string; name: string; lockable: boolean; onLockChanged: () => void; onSignOut: () => void }) {
  const { info: m } = useMarket()
  const [screen, setScreen] = useState<ScreenId>('home'), [sub, setSub] = useState<string | null>(null)
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState('')
  const [filters, setFilters] = useState<Filters>(noFilters), [page, setPage] = useState(1), [proof, setProof] = useState<string | null>(null), [doc, setDoc] = useState<'statement' | 'letter' | null>(null), [current, setCurrent] = useState(''), [unread, setUnread] = useState(0)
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
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t && legacyTabs[t]) { setScreen(legacyTabs[t][0]); setSub(legacyTabs[t][1]) } else if (isScreen(t)) setScreen(t) }, [])
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setInstallEvent(e as unknown as { prompt: () => Promise<void> }) }
    window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h)
  }, [])
  useEffect(() => { setProof(null); setDoc(null) }, [screen, sub, current])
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
  const everyday = (n: ReactNode) => savings ? <Banner>Switch to your everyday account.</Banner> : gate(n)

  function Switcher() {
    if (!data || data.accounts.length < 2) return null
    return <div className="one-switch" role="group" aria-label="Choose an account">{data.accounts.map(a => <button key={a.accountNumber} className={a.accountNumber === account?.accountNumber ? 'active' : ''} aria-pressed={a.accountNumber === account?.accountNumber} onClick={() => choose(a.accountNumber)}>{accountTypeName(a)}<small>{a.accountNumber.slice(-4).padStart(8, '•')}{a.status !== 'active' ? ` · ${a.status === 'approved' ? 'Not yet funded' : a.status.charAt(0).toUpperCase() + a.status.slice(1).replace(/-/g, ' ')}` : ''}</small></button>)}</div>
  }

  let body: ReactNode
  if (error) body = <div className="page"><Banner tone="error">{error}</Banner></div>
  else if (!data) body = <div className="page"><div role="status" className="content-card">Loading your account…</div></div>
  else if (!account) body = <div className="page"><div className="content-card"><h2>Open your account</h2><a className="app-button primary" href="/apply">Continue your application</a></div></div>
  else if (screen === 'home') body = <HomeScreen name={name} lockable={lockable} data={data} account={account} unread={unread} go={go} refresh={refresh} />
  else if (!opened) body = <div className="page"><Banner>Available once your account is approved.</Banner><p className="one-muted">We never ask for your PIN, password or codes.</p></div>
  else if (screen === 'transfers') {
    const items: [string, string, IconName][] = [['pay', 'Pay a beneficiary', 'send'], ['own', 'Between your accounts', 'transact'], ['beneficiaries', 'Beneficiaries', 'users'], ['scheduled', 'Scheduled payments', 'calendar']]
    const available = account.balance - (account.held ?? 0)
    body = <div className="page">{sub ? <><Back label="Transfers" onClick={() => setSub(null)} /><div className="one-form">{
      sub === 'pay' ? (savings ? <Banner>Savings can only go to your own accounts.</Banner> : gate(<><PayBeneficiary accountNumber={account.accountNumber} currency={account.currency} available={available} onDone={refresh} onAddBeneficiary={() => setSub('beneficiaries')} onProof={setProof} />{proof && <ProofOfPayment reference={proof} onClose={() => setProof(null)} />}</>))
      : sub === 'own' ? gate(<OwnTransfer accounts={data.accounts} from={account as Account} onDone={refresh} />)
      : sub === 'beneficiaries' ? <BeneficiaryManager />
      : everyday(<Scheduled account={account} ownAccounts={data.accounts} />)}</div></>
      : <><PageHead title="Transfers" action={<button className="app-button primary" onClick={() => setSub('pay')}><Icon name="send" size={17} /> Pay someone</button>} /><Switcher /><Tiles items={items} onPick={setSub} /></>}</div>
  } else if (screen === 'accounts') {
    const picked = sub ? data.accounts.find(x => x.accountNumber === sub) : null
    const accountActions: [string, string, IconName][] = [['cash-send', 'Cash Send', 'cash'], ['receive', 'Receive money', 'receive'], ['atm', 'Use an ATM', 'scan'], ['savings', 'Savings goals', 'save'], ['loans', 'Loans', 'loans']]
    // Sub-pages carry their own heading inside the form: no second page title.
    const subPage = (n: ReactNode) => <div className="page"><Back label="Accounts" onClick={() => setSub(null)} /><Switcher /><div className="one-form">{n}</div></div>
    const statusText = (st: string) => st === 'active' ? 'Active' : st === 'approved' ? 'Approved' : st === 'pending-approval' ? 'Pending approval' : st.charAt(0).toUpperCase() + st.slice(1)
    const flow = data.cashflow ?? [], maxFlow = Math.max(1, ...flow.flatMap(f => [f.income, f.spending]))
    // Per currency a customer may hold one of each type; with more than one currency allowed, the server decides what is still open.
    const currencies = data.allowedCurrencies?.length ? data.allowedCurrencies : ['ZMW']
    const held = data.accounts.filter(x => !['closed', 'declined'].includes(x.status)), has = (t: string) => currencies.length === 1 && held.some(x => x.type === t)
    const canOpen = held.some(x => ['approved', 'active'].includes(x.status))
    const openers: { type: 'Everyday' | 'Savings' | 'Business'; title: string }[] = [{ type: 'Everyday', title: 'Everyday account' }, { type: 'Savings', title: 'Savings plan' }, { type: 'Business', title: 'Business account' }]
    const missing = openers.filter(o => !has(o.type))
    const commitShown = showCommitment(data, account), cm = data.commitment, cmState = cm?.paidAt ? 'received' : cm?.acceptedAt ? 'awaiting' : 'due'
    const cmLabel = cmState === 'received' ? 'Fee received' : cmState === 'awaiting' ? 'Awaiting payment' : 'Fee due'
    if (sub === 'cash-send') body = subPage(everyday(<CashSend accountNumber={account.accountNumber} accountLabel={accountTypeName(account)} onDone={refresh} />))
    else if (sub === 'receive') body = subPage(gate(<Receive data={data} account={account} />))
    else if (sub === 'atm') body = subPage(everyday(<AtmApprove accountNumber={account.accountNumber} accountLabel={accountName(account)} />))
    else if (sub === 'savings') body = subPage(gate(<Savings accounts={data.accounts} onDone={refresh} />))
    else if (sub === 'loans') body = subPage(savings ? <Banner>Switch to your everyday account.</Banner> : gate(<Loans account={account} />))
    else if (sub === 'commitment' && cm && commitShown) body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} />
      <div className="content-card one-balance commit-balance"><small>COMMITMENT ACCOUNT · ZMW</small><strong>{cm.paidAt ? money(cm.feeNgwee) : 'Not paid yet'}</strong><span>{cm.paidAt ? 'Received' : `Fee ${money(cm.feeNgwee)}`} · ••••{account.accountNumber.slice(-4)}</span></div>
      <CommitmentPanel c={cm} accountNumber={account.accountNumber} onDone={refresh} /></div>
    else if (sub?.startsWith('open-')) body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} /><OpenAccountForm type={sub === 'open-Business' ? 'Business' : 'Everyday'} customerId={userId} currencies={data.allowedCurrencies ?? ['ZMW']} onDone={refresh} /></div>
    else if (!picked) body = <div className="page"><PageHead title="Your accounts" />
      <div className="account-list">{commitShown && cm && <button className="commit-row" onClick={() => { setSub('commitment'); window.scrollTo({ top: 0 }) }}><span className="account-icon"><Icon name="security" /></span><span className="account-meta"><strong>Commitment account</strong><small>{cm.paidAt ? `${money(cm.feeNgwee)} founding fee · non-refundable` : 'Founding fee · non-refundable'}</small></span><em className={`account-status ${cmState}`}>{cmLabel}</em><Icon name="arrow" /></button>}{data.accounts.map(x => <button key={x.accountNumber} onClick={() => { choose(x.accountNumber); setSub(x.accountNumber); window.scrollTo({ top: 0 }) }}>
        <span className="account-icon"><Icon name={x.type === 'Savings' ? 'save' : 'accounts'} /></span>
        <span className="account-meta"><strong>{accountTypeName(x)}</strong><small>{x.accountNumber}{x.currency && x.currency !== 'ZMW' ? ` · ${x.currency}` : ''}</small></span>
        <em className={`account-status ${x.status}`}>{statusText(x.status)}</em><Icon name="arrow" /></button>)}</div>
      <Tiles items={accountActions} onPick={setSub} />
      <section className="content-card open-card"><div className="section-head"><div><span>{held.length} OF 3 ACCOUNTS</span><h2>Open another account</h2></div></div>
        {!missing.length ? <p className="one-muted">All accounts open.</p> : !canOpen ? <p className="one-muted">Available once your first account is approved.</p>
          : <div className="account-list">{missing.map(o => <button key={o.type} onClick={() => o.type === 'Savings' ? setSub('savings') : setSub(`open-${o.type}`)}><span className="account-icon"><Icon name={o.type === 'Savings' ? 'save' : o.type === 'Business' ? 'loans' : 'accounts'} /></span><span className="account-meta"><strong>{o.title}</strong></span><Icon name="arrow" /></button>)}</div>}</section>
      {flow.some(f => f.income || f.spending) && <section className="content-card activity-card"><div className="section-head"><div><span>ALL YOUR ACCOUNTS</span><h2>Money in and out</h2></div></div>
        <div className="chart-legend"><span><i className="income" />In</span><span><i className="spend" />Out</span></div>
        <div className="bar-chart" role="img" aria-label={`Money in and out for the last ${flow.length} months`}>{flow.map(f => <div key={f.month}><span><i className="income" style={{ height: `${Math.max(2, (f.income / maxFlow) * 100)}%` }} /><i className="spend" style={{ height: `${Math.max(2, (f.spending / maxFlow) * 100)}%` }} /></span><small>{f.month}</small></div>)}</div></section>}
    </div>
    else if (account.accountNumber !== picked.accountNumber) body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} /><div role="status" className="content-card">Loading account…</div></div>
    else body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} />
      <div className="content-card one-balance"><small>{accountTypeName(account).toUpperCase()} · {account.currency || 'ZMW'} · AVAILABLE</small><strong>{formatMoney(account.balance - (account.held ?? 0), account.currency)}</strong>{(account.held ?? 0) > 0 && <span>{formatMoney(account.held ?? 0, account.currency)} reserved for pending payments · Balance {formatMoney(account.balance, account.currency)}</span>}<span>Account <b>{account.accountNumber}</b> · {statusText(account.status)}</span>
        <div className="one-balance-actions"><button className="app-button primary" onClick={() => go('transfers', 'pay')}><Icon name="send" size={16} /> Pay someone</button>{(account.currency ?? 'ZMW') === 'ZMW' && <button className="app-button secondary" onClick={() => go('accounts', 'cash-send')}><Icon name="cash" size={16} /> Cash Send</button>}<button className="app-button secondary" onClick={() => go('accounts', 'receive')}><Icon name="receive" size={16} /> Receive</button></div></div>
      <section className="content-card"><div className="section-head"><div><span>DOCUMENTS</span><h2>Get a document</h2></div></div>
        <div className="one-doc-buttons"><button className={`app-button ${doc === 'statement' ? 'primary' : 'secondary'}`} aria-pressed={doc === 'statement'} onClick={() => { setProof(null); setDoc(doc === 'statement' ? null : 'statement') }}>Bank statement</button><button className={`app-button ${doc === 'letter' ? 'primary' : 'secondary'}`} aria-pressed={doc === 'letter'} onClick={() => { setProof(null); setDoc(doc === 'letter' ? null : 'letter') }}>Proof of account</button></div></section>
      <div className="one-form">{doc === 'statement' && <Statements account={account as Account} />}{doc === 'letter' && <ConfirmationLetter />}{proof && <ProofOfPayment reference={proof} onClose={() => setProof(null)} />}
        <SpendTracker data={data} currency={account.currency} />
        <Transactions data={data} filters={filters} setFilters={f => { setFilters(f); setPage(1) }} page={page} setPage={setPage} onProof={ref => { setDoc(null); setProof(ref); window.scrollTo({ top: 0, behavior: 'smooth' }) }} /></div></div>
  } else if (screen === 'cards') body = <div className="page"><PageHead title="Cards" /><div className="one-form">{gate(<Cards account={account} />)}</div></div>
  else if (screen === 'insurance') body = <div className="page"><PageHead title="Insurance" /><div className="one-form"><div className="content-card"><p className="one-muted">Cover is provided by the insurer.</p><SupportForm topic="Insurance enquiry" signedIn customerId={userId} /></div></div></div>
  else if (screen === 'payments') {
    body = <div className="page"><PageHead title="Payments" /><Switcher /><div className="one-form">{everyday(<Payments accountNumber={account.accountNumber} available={account.balance - (account.held ?? 0)} onDone={refresh} />)}</div></div>
  } else if (screen === 'fx') body = <div className="page"><PageHead title="Exchange rates" /><div className="one-form"><Converter /><RateBoard /><QuoteForm signedIn customerId={userId} /></div></div>
  else if (screen === 'more') {
    const items: [string, string, IconName][] = [['notifications', unread ? `Notifications (${unread} new)` : 'Notifications', 'bell'], ['cards', 'Cards', 'cards'], ['insurance', 'Insurance', 'insurance'], ['fx', 'Exchange rates', 'globe'], ['profile', 'Profile and security', 'profile']]
    body = <div className="page">{sub === 'notifications' ? <><Back label="More" onClick={() => setSub(null)} /><div className="one-form"><Notifications onRead={loadUnread} /></div></>
      : <><PageHead title="More services" /><Tiles items={items} onPick={id => id === 'notifications' ? setSub('notifications') : go(id as ScreenId)} />
        <Footer installEvent={installEvent} onSignOut={onSignOut} /></>}</div>
  } else body = <div className="page"><PageHead title="Profile and security" />
    <div className="one-form"><div className="content-card one-profile"><span className="large-avatar">{initials}</span><div><strong>{name}</strong><small>Account {account.accountNumber}</small><small>We never ask for your PIN, password or codes.</small></div>
      <button className="app-button secondary" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} /> {theme === 'dark' ? 'Light' : 'Dark'} mode</button></div>
      <AppSecurity onChanged={onLockChanged} /><Devices /><Settings /><Footer installEvent={installEvent} onSignOut={onSignOut} /></div></div>

  return <>
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-head"><Brand compact={collapsed} /><button aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} onClick={() => setCollapsed(!collapsed)}><Icon name="menu" /></button></div>
      <nav aria-label="Main">{groups.map(g => <div key={g}><span>{g}</span>{nav.filter(n => n.group === g).map(n => <button key={n.id} className={screen === n.id ? 'active' : ''} aria-current={screen === n.id ? 'page' : undefined} onClick={() => go(n.id)}><Icon name={n.icon} /><strong>{n.label}</strong></button>)}</div>)}</nav>
      <a className="sidebar-support" href={`tel:${m.tel}`}><Icon name="support" /><span><strong>Need help?</strong><small>{m.phone}</small></span></a>
    </aside>
    <div className="app-frame">
      <header className="app-header">
        <div className="mobile-brand"><Brand compact /></div>
        <div className="desktop-page-name"><span>{currentNav.group}</span><strong>{currentNav.label}</strong></div>
        <div className="header-actions">
          <button className="icon-button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
          <button className="icon-button notification-button" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => go('more', 'notifications')}><Icon name="bell" />{unread > 0 && <i>{unread}</i>}</button>
          <button className="header-profile" aria-label="Profile and settings" onClick={() => go('profile')}><span>{initials}</span></button>
        </div>
      </header>
      <main id="app-main" className="main-content">{data && !live && screen !== 'home' && <div className="page" style={{ paddingBottom: 0 }}><Banner>Money services are not on yet.</Banner></div>}{body}</main>
    </div>
    <nav className="mobile-nav" aria-label="App">{mobileNav.map(id => { const n = nav.find(x => x.id === id)!; return <button key={id} className={screen === id ? 'active' : ''} aria-current={screen === id ? 'page' : undefined} onClick={() => go(id)}><Icon name={n.icon} /><span>{id === 'more' ? 'More' : n.label}</span></button> })}</nav>
    <span className="sr-only">Signed in as {name}</span>
  </>
}

function Receive({ data, account }: { data: Data; account: Account }) {
  const m = marketForCurrency(account?.currency)
  return <div className="content-card"><h2>Receive money</h2>
    <PayQr accountNumber={account.accountNumber} />
    <dl className="one-dl">{([['Bank', 'Manshya Bank'], ['Account number', account.accountNumber], ['Account type', account.type]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p className="one-muted">To add money from another bank or mobile money, pay using your account number as the reference. {data.depositInstructions ?? `Call ${m.phone} for deposit details.`}</p>
    <button className={secondary} onClick={() => void navigator.clipboard?.writeText(account.accountNumber)}>Copy account number</button></div>
}

function Footer({ installEvent, onSignOut }: { installEvent: { prompt: () => Promise<void> } | null; onSignOut: () => void }) {
  const { info: m } = useMarket()
  const [standalone, setStandalone] = useState(true), [ios, setIos] = useState(false)
  useEffect(() => { setStandalone(window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true); setIos(/iphone|ipad|ipod/i.test(navigator.userAgent)) }, [])
  return <div className="one-footer">
    {!standalone && (installEvent ? <button className="app-button secondary" onClick={() => void installEvent.prompt()}>Add Manshya to your home screen</button> : ios ? <Banner>Safari: Share → Add to Home Screen</Banner> : null)}
    <a href={`tel:${m.tel}`} className="app-button secondary">Call us: {m.phone}</a>
    <button className="app-button secondary" onClick={onSignOut}>Sign out</button>
    <p>VINK Group Pty Ltd · {m.regulator.replace(/\.$/, '')}</p>
  </div>
}

/**
 * Opening another account uses the customer's existing, verified details: nothing is asked again except the password.
 * A Business account also needs the business name and registration number, and can list the company's other
 * directors (the customer is the first director).
 */
function OpenAccountForm({ type, customerId, currencies, onDone }: { type: 'Everyday' | 'Business'; customerId: number | string; currencies: string[]; onDone: () => Promise<void> }) {
  const { info: m } = useMarket()
  const [currency, setCurrency] = useState(currencies[0] ?? 'ZMW')
  const [businessName, setBusinessName] = useState(''), [registrationNumber, setRegistrationNumber] = useState(''), [password, setPassword] = useState('')
  const [directors, setDirectors] = useState<Director[]>([])
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  const setDirector = (i: number, k: keyof Director, v: string) => { setDirectors(list => list.map((d, j) => j === i ? { ...d, [k]: v } : d)); setFe(f => ({ ...f, [`directors.${i}.${k}`]: '' })) }
  const removeDirector = (i: number) => { setDirectors(list => list.filter((_, j) => j !== i)); setFe({}) }
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('')
    if (type === 'Business') { const { errors } = checkDirectors(directors); if (Object.keys(errors).length) { setFe(errors); return } }
    setBusy(true); setFe({})
    try {
      const r = await api<{ message: string; directors?: number }>('account-open', { type, currency, businessName, registrationNumber, password, customerId, ...(type === 'Business' ? { directors } : {}) })
      // Only a server that saved every director may confirm the request; otherwise staff must be told.
      if (type === 'Business' && directors.length && r.directors !== directors.length) { setPassword(''); await onDone(); setErr(`Your account was requested, but the other directors were not saved. Call ${m.phone} so we can add them.`); return }
      setDone(r.message); setPassword(''); await onDone()
    }
    catch (x) { const y = x as Error & { errors?: Record<string, string> }; setErr(y.message); setFe(y.errors ?? {}) } finally { setBusy(false) }
  }
  if (done) return <Banner tone="ok">{done}</Banner>
  return <form onSubmit={submit} noValidate className="content-card one-form-stack">
    <h2>{type === 'Business' ? 'Open a Business account' : 'Open an Everyday account'}</h2>
    {err && <Banner tone="error">{err}</Banner>}
    {currencies.length > 1 && <SelectField id="oa-currency" label="Currency" value={currency} onChange={setCurrency} error={fe.currency}>{currencies.map(c => <option key={c} value={c}>{c === 'ZAR' ? 'South African rand (ZAR)' : 'Zambian kwacha (ZMW)'}</option>)}</SelectField>}
    {type === 'Business' && <>
      <Field id="oa-name" label="Business name" value={businessName} onChange={setBusinessName} error={fe.businessName} />
      <Field id="oa-reg" label="Registration number" value={registrationNumber} onChange={setRegistrationNumber} error={fe.registrationNumber} />
      <fieldset className="space-y-3"><legend className="text-sm font-semibold">Other directors</legend>
        {directors.map((d, i) => <div key={i} className="space-y-3 rounded-2xl border border-[var(--line)] p-4">
          <div className="flex items-center justify-between"><strong className="text-sm">Director {i + 1}</strong><button type="button" className="text-sm font-semibold text-[var(--danger)]" onClick={() => removeDirector(i)}>Remove</button></div>
          <Field id={`dir-name-${i}`} label="Full name" value={d.fullName} onChange={v => setDirector(i, 'fullName', v)} error={fe[`directors.${i}.fullName`]} maxLength={100} autoComplete="off" />
          <Field id={`dir-id-${i}`} label="NRC or passport number" value={d.idNumber} onChange={v => setDirector(i, 'idNumber', v)} error={fe[`directors.${i}.idNumber`]} maxLength={30} autoComplete="off" />
          <Field id={`dir-phone-${i}`} type="tel" label="Phone (optional)" value={d.phone} onChange={v => setDirector(i, 'phone', v)} error={fe[`directors.${i}.phone`]} inputMode="tel" maxLength={20} autoComplete="off" />
        </div>)}
        {fe.directors && <p className="text-sm text-[var(--danger)]">{fe.directors}</p>}
        {directors.length < MAX_OTHER_DIRECTORS && <button type="button" className="app-button secondary" onClick={() => setDirectors(list => [...list, { fullName: '', idNumber: '', phone: '' }])}>+ Add director</button>}
      </fieldset>
    </>}
    <PasswordField id="oa-pw" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !password || (type === 'Business' && (!businessName || !registrationNumber))}>{busy ? 'Sending…' : 'Request account'}</button>
  </form>
}

/** Money out this month, grouped by what it was for (like Capitec's Track). */
function SpendTracker({ data, currency }: { data: Data; currency?: string | null }) {
  const t = data.spendTracker
  if (!t) return null
  const total = t.categories.reduce((n, c) => n + c.amount, 0), top = Math.max(1, ...t.categories.map(c => c.amount))
  const month = t.month ? new Date(`${t.month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'This month'
  const diff = t.previousTotal ? Math.round(((total - t.previousTotal) / t.previousTotal) * 100) : null
  return <section className="content-card spend-card"><div className="section-head"><div><span>SPENDING TRACKER</span><h2>Where your money went</h2></div></div>
    {!t.categories.length ? <p className="one-muted">Nothing has gone out of this account in {month} yet. Payments, transfers and withdrawals will be grouped here.</p> : <>
      <p className="spend-total"><strong>{formatMoney(total, currency)}</strong><span>out in {month}{diff === null ? '' : diff === 0 ? ', the same as last month' : `, ${Math.abs(diff)}% ${diff > 0 ? 'more' : 'less'} than last month`}</span></p>
      <ul className="spend-list">{t.categories.map((c, i) => <li key={c.name}><div><span>{c.name}</span><b>{formatMoney(c.amount, currency)}</b></div><i style={{ width: `${Math.max(4, (c.amount / top) * 100)}%` }} className={`cat-${i % 5}`} /></li>)}</ul></>}
  </section>
}

function HomeScreen({ name, lockable, data, account, unread, go, refresh }: { name: string; lockable: boolean; data: Data; account: Account; unread: number; go: (s: ScreenId, sub?: string | null) => void; refresh: (open?: string) => Promise<void> }) {
  const m = marketForCurrency(account?.currency)
  const commitShown = showCommitment(data, account)
  const favKey = 'manshya.favourites'
  const [favs, setFavs] = useState<string[]>([]), [editing, setEditing] = useState(false)
  useEffect(() => { try { const raw = JSON.parse(window.localStorage.getItem(favKey) ?? '[]'); const v = migrateFavourites(raw); setFavs(v); if (JSON.stringify(v) !== JSON.stringify(raw)) window.localStorage.setItem(favKey, JSON.stringify(v)) } catch { /* storage unavailable */ } }, [])
  const togglePin = (label: string) => setFavs(cur => { const next = cur.includes(label) ? cur.filter(x => x !== label) : cur.length >= 4 ? cur : [...cur, label]; try { window.localStorage.setItem(favKey, JSON.stringify(next)) } catch { /* storage unavailable */ } return next })
  const [slide, setSlide] = useState(0), [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return
    const t = window.setInterval(() => setSlide(v => (v + 1) % 3), 5000)
    return () => window.clearInterval(t)
  }, [paused])
  const goal = data.accounts.find(a => a.type === 'Savings' && a.savingsTarget)
  const pct = goal ? Math.min(100, Math.round((goal.balance / (goal.savingsTarget as number)) * 100)) : 0
  type Feature = [string, IconName, () => void, string?]
  // Each feature appears once, and opens where it lives.
  const banking: Feature[] = [
    ['Accounts', 'accounts', () => go('accounts')], ['Cash Send', 'cash', () => go('accounts', 'cash-send')], ['Transfers', 'send', () => go('transfers')],
    ['Payments', 'receipt', () => go('payments')], ['Cards', 'cards', () => go('cards')], ['Receive', 'receive', () => go('accounts', 'receive')],
    ['Use an ATM', 'scan', () => go('accounts', 'atm')], ['Beneficiaries', 'users', () => go('transfers', 'beneficiaries')], ['Scheduled', 'calendar', () => go('transfers', 'scheduled')],
  ]
  const grow: Feature[] = [
    ['Savings', 'save', () => go('accounts', 'savings')], ['Loans', 'loans', () => go('accounts', 'loans')], ['Insurance', 'insurance', () => go('insurance')],
    ['Exchange', 'globe', () => go('fx')], ['Notifications', 'bell', () => go('more', 'notifications'), unread ? `${unread} new` : undefined], ['Security', 'profile', () => go('profile')],
    ['Call us', 'support', () => { window.location.href = `tel:${m.tel}` }],
  ]
  const grid = (items: Feature[]) => <div className="feature-grid">{items.map(([label, icon, fn, badge]) => <button key={label} className={`${editing ? 'editing' : ''} ${favs.includes(label) ? 'pinned' : ''}`} aria-pressed={editing ? favs.includes(label) : undefined} onClick={editing ? () => togglePin(label) : fn}><span><Icon name={icon} size={22} /></span><strong>{label}</strong>{badge && <small>{badge}</small>}</button>)}</div>
  const slides: { badge: string; title: string; cta: string; fn: () => void }[] = [
    { badge: 'WELCOME', title: 'Everything in one app.', cta: 'View accounts', fn: () => go('accounts') },
    { badge: 'SAVING', title: goal ? `${accountName(goal)}: ${pct}% saved` : 'Save toward a goal.', cta: goal ? 'View savings' : 'Open savings', fn: () => go('accounts', 'savings') },
    { badge: 'SECURITY', title: lockable ? 'Your app locks itself.' : 'Lock your app.', cta: 'Security settings', fn: () => go('profile') },
  ]
  return <div className="page home-page">
    <h1 className="sr-only">Home</h1>
    <section className="hero-carousel" aria-label="Highlights" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="hero-track" style={{ transform: `translateX(-${slide * 100}%)` }}>
        {slides.map((sl, i) => <article key={sl.badge} className={`hero-slide slide-${i + 1}`} aria-hidden={slide !== i}>
          <Image src="/assets/manshya-bank-hero.png" alt="" fill priority={i === 0} sizes="(max-width: 760px) 100vw, 1200px" unoptimized />
          <div className="hero-shade" />
          <div className="hero-copy"><span className="badge">{sl.badge}</span><h2>{sl.title}</h2>
            <button tabIndex={slide === i ? 0 : -1} className="app-button primary" onClick={sl.fn}>{sl.cta} <Icon name="arrow" size={16} /></button></div></article>)}
      </div>
      <div className="carousel-dots">{['Welcome', 'Saving', 'Security'].map((l, i) => <button key={l} className={slide === i ? 'active' : ''} aria-label={`Show ${l}`} aria-current={slide === i} onClick={() => setSlide(i)} />)}</div>
    </section>
    {!data.live && <Banner>Money services are not on yet.</Banner>}
    {account.status === 'pending-approval' && <Banner>Awaiting approval. We never ask for your PIN, password or codes.</Banner>}
    {(account.restrictions?.noDebits || account.restrictions?.noCredits) && <Banner tone="error">{restrictionText(account.restrictions)} Call {m.phone} for help.</Banner>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call {m.phone} for help.</Banner>}
    {commitShown && !data.commitment!.paidAt && <button className="one-nudge" onClick={() => go('accounts', 'commitment')}><b>Founding commitment fee:</b> {money(data.commitment!.feeNgwee)} <span>Open</span></button>}
    <section className="content-card feature-panel favourites"><div className="section-head"><div><span>FAVOURITES</span><h2>Your shortcuts</h2></div><button className="app-button secondary small" onClick={() => setEditing(e => !e)}>{editing ? 'Done' : 'Edit'}</button></div>
      {editing && <p className="one-muted">Tap to pin (up to 4).</p>}
      {favs.length ? grid([...banking, ...grow].filter(f => favs.includes(f[0])).sort((a, b) => favs.indexOf(a[0]) - favs.indexOf(b[0]))) : !editing && <p className="one-muted">No favourites yet.</p>}</section>
    <section className="content-card feature-panel"><div className="section-head"><div><span>BANKING</span><h2>What do you need?</h2></div></div>{grid(banking)}</section>
    <section className="content-card feature-panel"><div className="section-head"><div><span>GROW AND GET HELP</span><h2>More from Manshya</h2></div></div>{grid(grow)}</section>
    {!lockable && <button className="one-nudge" onClick={() => go('profile')}><b>Protect your app.</b> <span>Set it up</span></button>}

  </div>
}
