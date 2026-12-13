'use client'

import { AtmApprove } from '../manshya/AtmApprove'
import { PayQr } from '../manshya/ScanPay'
import Image from 'next/image'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { formatMoney } from '@/lib/money'
import { api, Banner, Field, PasswordField, primary, secondary } from '../manshya/banking-ui'
import { accountName, Locked, noFilters, Statements, Transactions, type Account, type Data, type Filters } from '../manshya/AccountDashboard'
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
/** The Commitment account shows once the application is approved (to pay) or after the fee is recorded (receipt). */
const showCommitment = (d: Data, a: Account) => !!d.commitment && (['approved', 'active'].includes(a.status) || !!d.commitment.paidAt)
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
  const everyday = (n: ReactNode) => savings ? <Banner>This is paid from your everyday account. Switch to it, or move money out of savings first from Send money.</Banner> : gate(n)

  function Switcher() {
    if (!data || data.accounts.length < 2) return null
    return <div className="one-switch" role="group" aria-label="Choose an account">{data.accounts.map(a => <button key={a.accountNumber} className={a.accountNumber === account?.accountNumber ? 'active' : ''} aria-pressed={a.accountNumber === account?.accountNumber} onClick={() => choose(a.accountNumber)}>{accountName(a)}<small>{a.accountNumber.slice(-4).padStart(8, '•')}</small></button>)}</div>
  }

  let body: ReactNode
  if (error) body = <div className="page"><Banner tone="error">{error}</Banner></div>
  else if (!data) body = <div className="page"><div role="status" className="content-card">Loading your account…</div></div>
  else if (!account) body = <div className="page"><div className="content-card"><h2>Open your account</h2><p className="one-muted">You do not have an account yet. Finish your application and your account number appears here as soon as it is approved.</p><a className="app-button primary" href="/apply">Continue your application</a></div></div>
  else if (screen === 'home') body = <HomeScreen name={name} lockable={lockable} data={data} account={account} unread={unread} go={go} refresh={refresh} />
  else if (!opened) body = <div className="page"><Banner>This area opens when your account is approved. You will get an email and a message here.</Banner></div>
  else if (screen === 'transfers') {
    const items: [string, string, string, IconName][] = [['pay', 'Pay a beneficiary', 'Manshya, bank or mobile money', 'send'], ['own', 'Between your accounts', 'Move money to savings and back', 'transact'], ['beneficiaries', 'Beneficiaries', 'Add, edit or remove who you pay', 'users'], ['scheduled', 'Scheduled payments', 'Once, weekly or monthly', 'calendar']]
    const available = account.balance - (account.held ?? 0)
    body = <div className="page">{sub ? <><Back label="Transfers" onClick={() => setSub(null)} /><div className="one-form">{
      sub === 'pay' ? (savings ? <Banner>Savings can only be moved to your own accounts. Use “Between your accounts”, or switch to your everyday account.</Banner> : gate(<><PayBeneficiary accountNumber={account.accountNumber} available={available} onDone={refresh} onAddBeneficiary={() => setSub('beneficiaries')} onProof={setProof} />{proof && <ProofOfPayment reference={proof} onClose={() => setProof(null)} />}</>))
      : sub === 'own' ? gate(<OwnTransfer accounts={data.accounts} from={account as Account} onDone={refresh} />)
      : sub === 'beneficiaries' ? <BeneficiaryManager />
      : everyday(<Scheduled account={account} ownAccounts={data.accounts} />)}</div></>
      : <><PageHead eyebrow="TRANSFERS" title="Transfers" text="Pay saved beneficiaries in Zambia and South Africa, or move money between your own accounts." action={<button className="app-button primary" onClick={() => setSub('pay')}><Icon name="send" size={17} /> Pay someone</button>} /><Switcher /><Tiles items={items} onPick={setSub} /></>}</div>
  } else if (screen === 'accounts') {
    const picked = sub ? data.accounts.find(x => x.accountNumber === sub) : null
    const accountActions: [string, string, string, IconName][] = [['cash-send', 'Cash Send', 'Send cash with a 10-digit code', 'cash'], ['receive', 'Receive money', 'Your account details', 'receive'], ['atm', 'Use an ATM', 'Scan the screen. No card needed', 'scan'], ['savings', 'Savings goals', 'Goals and fixed deposits', 'save'], ['loans', 'Loans', 'Apply and repay', 'loans']]
    // Sub-pages carry their own heading inside the form: no second page title.
    const subPage = (n: ReactNode) => <div className="page"><Back label="Accounts" onClick={() => setSub(null)} /><Switcher /><div className="one-form">{n}</div></div>
    const statusText = (st: string) => st === 'active' ? 'Active' : st === 'approved' ? 'Approved' : st === 'pending-approval' ? 'Pending approval' : st.charAt(0).toUpperCase() + st.slice(1)
    const flow = data.cashflow ?? [], maxFlow = Math.max(1, ...flow.flatMap(f => [f.income, f.spending]))
    const held = data.accounts.filter(x => !['closed', 'declined'].includes(x.status)), has = (t: string) => held.some(x => x.type === t)
    const canOpen = held.some(x => ['approved', 'active'].includes(x.status))
    const openers: { type: 'Everyday' | 'Savings' | 'Business'; title: string; text: string }[] = [{ type: 'Everyday', title: 'Everyday account', text: 'For daily spending and payments.' }, { type: 'Savings', title: 'Savings plan', text: 'Set a goal and save toward it.' }, { type: 'Business', title: 'Business account', text: 'For your business money.' }]
    const missing = openers.filter(o => !has(o.type))
    const commitShown = showCommitment(data, account), cm = data.commitment, cmState = cm?.paidAt ? 'received' : cm?.acceptedAt ? 'awaiting' : 'due'
    const cmLabel = cmState === 'received' ? 'Fee received' : cmState === 'awaiting' ? 'Awaiting payment' : 'Fee due'
    if (sub === 'cash-send') body = subPage(everyday(<CashSend accountNumber={account.accountNumber} onDone={refresh} />))
    else if (sub === 'receive') body = subPage(gate(<Receive data={data} account={account} />))
    else if (sub === 'atm') body = subPage(everyday(<AtmApprove accountNumber={account.accountNumber} accountLabel={accountName(account)} />))
    else if (sub === 'savings') body = subPage(gate(<Savings accounts={data.accounts} onDone={refresh} />))
    else if (sub === 'loans') body = subPage(savings ? <Banner>Apply from your everyday account. Switch accounts first.</Banner> : gate(<Loans account={account} />))
    else if (sub === 'commitment' && cm && commitShown) body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} />
      <div className="content-card one-balance commit-balance"><small>COMMITMENT ACCOUNT · ZMW</small><strong>{cm.paidAt ? money(cm.feeNgwee) : 'Not paid yet'}</strong><span>{cm.paidAt ? 'Founding commitment received' : `Founding commitment fee: ${money(cm.feeNgwee)}`} · linked to account <b>{account.accountNumber}</b></span></div>
      <CommitmentPanel c={cm} accountNumber={account.accountNumber} onDone={refresh} /></div>
    else if (sub?.startsWith('open-')) body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} /><OpenAccountForm type={sub === 'open-Business' ? 'Business' : 'Everyday'} onDone={refresh} /></div>
    else if (!picked) body = <div className="page"><PageHead eyebrow="ACCOUNTS" title="Your accounts" text="Balances, history and statements for your spending, savings and loan accounts, plus Cash Send." />
      <div className="account-list">{commitShown && cm && <button className="commit-row" onClick={() => { setSub('commitment'); window.scrollTo({ top: 0 }) }}><span className="account-icon"><Icon name="security" /></span><span className="account-meta"><strong>Commitment account</strong><small>{cm.paidAt ? `${money(cm.feeNgwee)} founding fee · non-refundable` : 'Founding fee · non-refundable'}</small></span><em className={`account-status ${cmState}`}>{cmLabel}</em><Icon name="arrow" /></button>}{data.accounts.map(x => <button key={x.accountNumber} onClick={() => { choose(x.accountNumber); setSub(x.accountNumber); window.scrollTo({ top: 0 }) }}>
        <span className="account-icon"><Icon name={x.type === 'Savings' ? 'save' : 'accounts'} /></span>
        <span className="account-meta"><strong>{accountName(x)}</strong><small>{x.type} · {x.accountNumber}</small></span>
        <em className={`account-status ${x.status}`}>{statusText(x.status)}</em><Icon name="arrow" /></button>)}</div>
      <Tiles items={accountActions} onPick={setSub} />
      <section className="content-card open-card"><div className="section-head"><div><span>{held.length} OF 3 ACCOUNTS</span><h2>Open another account</h2></div></div>
        {!missing.length ? <p className="one-muted">You have all three: Everyday, Savings plan and Business.</p> : !canOpen ? <p className="one-muted">You can open more accounts once your first account is approved. You can have up to three: Everyday, Savings plan and Business.</p>
          : <div className="account-list">{missing.map(o => <button key={o.type} onClick={() => o.type === 'Savings' ? setSub('savings') : setSub(`open-${o.type}`)}><span className="account-icon"><Icon name={o.type === 'Savings' ? 'save' : o.type === 'Business' ? 'loans' : 'accounts'} /></span><span className="account-meta"><strong>{o.title}</strong><small>{o.text}</small></span><Icon name="arrow" /></button>)}</div>}</section>
      {flow.some(f => f.income || f.spending) && <section className="content-card activity-card"><div className="section-head"><div><span>ALL YOUR ACCOUNTS</span><h2>Money in and out</h2></div></div>
        <div className="chart-legend"><span><i className="income" />In</span><span><i className="spend" />Out</span></div>
        <div className="bar-chart" role="img" aria-label={`Money in and out for the last ${flow.length} months`}>{flow.map(f => <div key={f.month}><span><i className="income" style={{ height: `${Math.max(2, (f.income / maxFlow) * 100)}%` }} /><i className="spend" style={{ height: `${Math.max(2, (f.spending / maxFlow) * 100)}%` }} /></span><small>{f.month}</small></div>)}</div></section>}
    </div>
    else if (account.accountNumber !== picked.accountNumber) body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} /><div role="status" className="content-card">Loading account…</div></div>
    else body = <div className="page"><Back label="Accounts" onClick={() => setSub(null)} />
      <div className="content-card one-balance"><small>{accountName(account).toUpperCase()} · ZMW · AVAILABLE</small><strong>{money(account.balance - (account.held ?? 0))}</strong>{(account.held ?? 0) > 0 && <span>{money(account.held ?? 0)} reserved for pending payments · Balance {money(account.balance)}</span>}<span>Account <b>{account.accountNumber}</b> · {statusText(account.status)}</span>
        <div className="one-balance-actions"><button className="app-button primary" onClick={() => go('transfers', 'pay')}><Icon name="send" size={16} /> Pay someone</button><button className="app-button secondary" onClick={() => go('accounts', 'cash-send')}><Icon name="cash" size={16} /> Cash Send</button><button className="app-button secondary" onClick={() => go('accounts', 'receive')}><Icon name="receive" size={16} /> Receive</button></div></div>
      <section className="content-card"><div className="section-head"><div><span>DOCUMENTS</span><h2>Get a document</h2></div></div>
        <div className="one-doc-buttons"><button className={`app-button ${doc === 'statement' ? 'primary' : 'secondary'}`} aria-pressed={doc === 'statement'} onClick={() => { setProof(null); setDoc(doc === 'statement' ? null : 'statement') }}>Bank statement</button><button className={`app-button ${doc === 'letter' ? 'primary' : 'secondary'}`} aria-pressed={doc === 'letter'} onClick={() => { setProof(null); setDoc(doc === 'letter' ? null : 'letter') }}>Proof of account</button></div>
        <p className="one-muted">For a proof of payment, choose “Proof of payment” on a payment in your transactions below.</p></section>
      <div className="one-form">{doc === 'statement' && <Statements account={account as Account} />}{doc === 'letter' && <ConfirmationLetter />}{proof && <ProofOfPayment reference={proof} onClose={() => setProof(null)} />}
        <SpendTracker data={data} />
        <Transactions data={data} filters={filters} setFilters={f => { setFilters(f); setPage(1) }} page={page} setPage={setPage} onProof={ref => { setDoc(null); setProof(ref); window.scrollTo({ top: 0, behavior: 'smooth' }) }} /></div></div>
  } else if (screen === 'cards') body = <div className="page"><PageHead eyebrow="CARDS" title="Cards" text="Request and manage your Visa or Mastercard debit card." /><div className="one-form">{gate(<Cards account={account} />)}</div></div>
  else if (screen === 'insurance') body = <div className="page"><PageHead eyebrow="INSURE" title="Insurance" text="Ask for a quote on life, health, home, vehicle, travel or business cover. Cover is provided by the insurer; Manshya acts as an intermediary." /><div className="one-form"><div className="content-card"><SupportForm topic="Insurance enquiry" /></div></div></div>
  else if (screen === 'payments') {
    body = <div className="page"><PageHead eyebrow="PAYMENTS" title="Payments" text="Electricity, water, airtime, data, TV, municipal and other bills, in one place." /><Switcher /><div className="one-form">{everyday(<Payments accountNumber={account.accountNumber} available={account.balance - (account.held ?? 0)} onDone={refresh} />)}</div></div>
  } else if (screen === 'fx') body = <div className="page"><PageHead eyebrow="EXCHANGE" title="Exchange rates" text="Reference rates against the kwacha. Our treasury team confirms every quote with you directly." /><div className="one-form"><Converter /><RateBoard /><QuoteForm /></div></div>
  else if (screen === 'more') {
    const items: [string, string, string, IconName][] = [['notifications', unread ? `Notifications (${unread} new)` : 'Notifications', 'Alerts about your money and account', 'bell'], ['cards', 'Cards', 'Request and manage your debit card', 'cards'], ['insurance', 'Insurance', 'Ask for a quote', 'insurance'], ['fx', 'Exchange rates', 'Rates and quotes', 'globe'], ['profile', 'Profile and security', 'App PIN, password and devices', 'profile']]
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
    <PayQr accountNumber={account.accountNumber} />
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

function OpenAccountForm({ type, onDone }: { type: 'Everyday' | 'Business'; onDone: () => Promise<void> }) {
  const [businessName, setBusinessName] = useState(''), [registrationNumber, setRegistrationNumber] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({})
    try { const r = await api<{ message: string }>('account-open', { type, businessName, registrationNumber, password }); setDone(r.message); setPassword(''); await onDone() }
    catch (x) { const y = x as Error & { errors?: Record<string, string> }; setErr(y.message); setFe(y.errors ?? {}) } finally { setBusy(false) }
  }
  if (done) return <Banner tone="ok">{done}</Banner>
  return <form onSubmit={submit} noValidate className="content-card one-form-stack">
    <h2>{type === 'Business' ? 'Open a Business account' : 'Open an Everyday account'}</h2>
    <p className="one-muted">{type === 'Business' ? 'For your business money. We check your business details before the account is approved, then you make a first deposit to activate it.' : 'For daily spending and payments. Our team approves it, then you make a first deposit to activate it.'}</p>
    {err && <Banner tone="error">{err}</Banner>}
    {type === 'Business' && <><Field id="oa-name" label="Business name" value={businessName} onChange={setBusinessName} error={fe.businessName} /><Field id="oa-reg" label="Registration number" hint="From your business registration certificate." value={registrationNumber} onChange={setRegistrationNumber} error={fe.registrationNumber} /></>}
    <PasswordField id="oa-pw" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !password || (type === 'Business' && (!businessName || !registrationNumber))}>{busy ? 'Sending…' : 'Request account'}</button>
  </form>
}

/** Money out this month, grouped by what it was for (like Capitec's Track). */
function SpendTracker({ data }: { data: Data }) {
  const t = data.spendTracker
  if (!t) return null
  const total = t.categories.reduce((n, c) => n + c.amount, 0), top = Math.max(1, ...t.categories.map(c => c.amount))
  const month = t.month ? new Date(`${t.month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'This month'
  const diff = t.previousTotal ? Math.round(((total - t.previousTotal) / t.previousTotal) * 100) : null
  return <section className="content-card spend-card"><div className="section-head"><div><span>SPENDING TRACKER</span><h2>Where your money went</h2></div></div>
    {!t.categories.length ? <p className="one-muted">Nothing has gone out of this account in {month} yet. Payments, transfers and withdrawals will be grouped here.</p> : <>
      <p className="spend-total"><strong>{money(total)}</strong><span>out in {month}{diff === null ? '' : diff === 0 ? ', the same as last month' : `, ${Math.abs(diff)}% ${diff > 0 ? 'more' : 'less'} than last month`}</span></p>
      <ul className="spend-list">{t.categories.map((c, i) => <li key={c.name}><div><span>{c.name}</span><b>{money(c.amount)}</b></div><i style={{ width: `${Math.max(4, (c.amount / top) * 100)}%` }} className={`cat-${i % 5}`} /></li>)}</ul></>}
  </section>
}

function HomeScreen({ name, lockable, data, account, unread, go, refresh }: { name: string; lockable: boolean; data: Data; account: Account; unread: number; go: (s: ScreenId, sub?: string | null) => void; refresh: (open?: string) => Promise<void> }) {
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
  type Feature = [string, string, IconName, () => void]
  // Each feature appears once, and opens where it lives.
  const banking: Feature[] = [
    ['Accounts', 'Balances and statements', 'accounts', () => go('accounts')], ['Cash Send', 'Cash with a 10-digit code', 'cash', () => go('accounts', 'cash-send')], ['Transfers', 'Pay a beneficiary', 'send', () => go('transfers')],
    ['Payments', 'Electricity, airtime, TV and more', 'receipt', () => go('payments')], ['Cards', 'Debit cards', 'cards', () => go('cards')], ['Receive', 'Get paid', 'receive', () => go('accounts', 'receive')],
    ['Use an ATM', 'No card needed', 'scan', () => go('accounts', 'atm')], ['Beneficiaries', 'People you pay', 'users', () => go('transfers', 'beneficiaries')], ['Scheduled', 'Repeat payments', 'calendar', () => go('transfers', 'scheduled')],
  ]
  const grow: Feature[] = [
    ['Savings', 'Goals and fixed deposits', 'save', () => go('accounts', 'savings')], ['Loans', 'Apply and repay', 'loans', () => go('accounts', 'loans')], ['Insurance', 'Ask for a quote', 'insurance', () => go('insurance')],
    ['Exchange', 'Rates against the kwacha', 'globe', () => go('fx')], ['Notifications', unread ? `${unread} new` : 'Money alerts', 'bell', () => go('more', 'notifications')], ['Security', 'App PIN and settings', 'profile', () => go('profile')],
    ['Call us', 'Speak to our team', 'support', () => { window.location.href = 'tel:+260955548500' }],
  ]
  const grid = (items: Feature[]) => <div className="feature-grid">{items.map(([label, hint, icon, fn]) => <button key={label} className={`${editing ? 'editing' : ''} ${favs.includes(label) ? 'pinned' : ''}`} aria-pressed={editing ? favs.includes(label) : undefined} onClick={editing ? () => togglePin(label) : fn}><span><Icon name={icon} size={22} /></span><strong>{label}</strong><small>{hint}</small></button>)}</div>
  const slides: { badge: string; title: string; text: string; cta: string; fn: () => void }[] = [
    { badge: 'WELCOME', title: 'Everything in one app.', text: 'Accounts, payments, cards, savings and loans. Pick a service below.', cta: 'View accounts', fn: () => go('accounts') },
    { badge: 'SAVING', title: goal ? `${accountName(goal)}: ${pct}% saved` : 'Save toward a goal.', text: goal ? 'Open your savings to see how close you are.' : 'Open a savings account and set a target amount.', cta: goal ? 'View savings' : 'Open savings', fn: () => go('accounts', 'savings') },
    { badge: 'SECURITY', title: lockable ? 'Your app locks itself.' : 'Lock your app.', text: lockable ? 'It locks when you step away. Manage your PIN and fingerprint unlock.' : 'Set a PIN or fingerprint unlock so it locks when you step away.', cta: 'Security settings', fn: () => go('profile') },
  ]
  return <div className="page home-page">
    <div className="mobile-welcome"><div className="avatar">{name.split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase()}</div><div><span>{greeting()}</span><h1>{name}</h1></div></div>
    <div className="desktop-greeting"><span>{greeting()}</span><h1>{name}</h1></div>
    <section className="hero-carousel" aria-label="Highlights" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="hero-track" style={{ transform: `translateX(-${slide * 100}%)` }}>
        {slides.map((sl, i) => <article key={sl.badge} className={`hero-slide slide-${i + 1}`} aria-hidden={slide !== i}>
          <Image src="/assets/manshya-bank-hero.png" alt="" fill priority={i === 0} sizes="(max-width: 760px) 100vw, 1200px" unoptimized />
          <div className="hero-shade" />
          <div className="hero-copy"><span className="badge">{sl.badge}</span><h2>{sl.title}</h2><p>{sl.text}</p>
            <button tabIndex={slide === i ? 0 : -1} className="app-button primary" onClick={sl.fn}>{sl.cta} <Icon name="arrow" size={16} /></button></div></article>)}
      </div>
      <div className="carousel-dots">{['Welcome', 'Saving', 'Security'].map((l, i) => <button key={l} className={slide === i ? 'active' : ''} aria-label={`Show ${l}`} aria-current={slide === i} onClick={() => setSlide(i)} />)}</div>
    </section>
    {!data.live && <Banner>Money services are not available on your account yet. You cannot make deposits, transfers, withdrawals or payments until they are switched on.</Banner>}
    {account.status === 'pending-approval' && <Banner>Your application is waiting for approval. We will email you when it is approved.</Banner>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call +260 955 548 500 for help.</Banner>}
    {commitShown && !data.commitment!.paidAt && <button className="one-nudge" onClick={() => go('accounts', 'commitment')}><b>Founding commitment fee.</b> Read the terms and pay {money(data.commitment!.feeNgwee)} from your Commitment account. <span>Open it</span></button>}
    <section className="content-card feature-panel favourites"><div className="section-head"><div><span>FAVOURITES</span><h2>Your shortcuts</h2></div><button className="app-button secondary small" onClick={() => setEditing(e => !e)}>{editing ? 'Done' : 'Edit'}</button></div>
      {editing && <p className="one-muted">Tap a feature below to pin it here. You can pin up to four. They are saved on this device.</p>}
      {favs.length ? grid([...banking, ...grow].filter(f => favs.includes(f[0])).sort((a, b) => favs.indexOf(a[0]) - favs.indexOf(b[0]))) : !editing && <p className="one-muted">Pin the features you use most for one tap access. Choose Edit to start.</p>}</section>
    <section className="content-card feature-panel"><div className="section-head"><div><span>BANKING</span><h2>What do you need?</h2></div></div>{grid(banking)}</section>
    <section className="content-card feature-panel"><div className="section-head"><div><span>GROW AND GET HELP</span><h2>More from Manshya</h2></div></div>{grid(grow)}</section>
    {!lockable && <button className="one-nudge" onClick={() => go('profile')}><b>Protect your app.</b> Set a PIN or fingerprint unlock so it locks when you step away. <span>Set it up</span></button>}
    <section className="content-card announcement"><div className="announcement-icon"><Icon name="bell" /></div><span className="badge">IMPORTANT</span><h2>Banking safely online</h2><p>Manshya Bank will never ask for your PIN, password or one-time code by phone or message.</p><button onClick={() => go('profile')}>Security settings <Icon name="arrow" size={15} /></button></section>
  </div>
}
