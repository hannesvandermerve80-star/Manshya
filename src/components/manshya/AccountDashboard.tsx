'use client'
import { QrScanner } from './ScanPay'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { formatMoney } from '@/lib/money'
import { api, Banner, card, Field, PasswordField, primary, Row, secondary, when } from './banking-ui'
import CashCode from './CashCode'
import ConfirmationLetter from './ConfirmationLetter'
import CommitmentPanel, { type Commitment } from './CommitmentPanel'
import { Beneficiaries, Bills, Cards, Notifications, Loans, Savings, Scheduled, Settings, type AccountLite, type Beneficiary } from './BankingExtras'

export type Account = AccountLite & { currency: string; activatedAt: string | null }
type Tx = { id: number; createdAt: string; reference: string; type: string; direction: 'credit' | 'debit'; amount: number; balanceAfter: number; narrative: string; counterpartyAccount: string | null; counterpartyName: string | null }
type Withdrawal = { id: number; reference: string; amount: number; status: string; payoutMethod: string; createdAt: string; staffNote: string | null }
export type Data = { spendTracker?: { month: string | null; previousTotal: number; categories: { name: string; amount: number }[] }; cashflow?: { month: string; income: number; spending: number }[]; live: boolean; limits: { perTransfer: number; perDay: number }; depositInstructions: string | null; commitment: Commitment | null; accounts: AccountLite[]; account: Account | null; transactions: Tx[]; totalPages: number; page: number; withdrawals: Withdrawal[] }
export type Filters = { type: string; q: string; min: string; max: string; from: string; to: string }
export const noFilters: Filters = { type: '', q: '', min: '', max: '', from: '', to: '' }

export const labels: Record<string, string> = { deposit: 'Deposit', withdrawal: 'Withdrawal', 'transfer-in': 'Received', 'transfer-out': 'Sent', 'own-transfer-in': 'Moved in', 'own-transfer-out': 'Moved out', payment: 'Bill payment', fee: 'Fee', refund: 'Refund', reversal: 'Reversal', interest: 'Interest', 'loan-disbursement': 'Loan paid out', 'loan-repayment': 'Loan repayment' , 'card-purchase': 'Card payment', 'card-refund': 'Card refund' }
const statusText: Record<string, string> = { 'pending-approval': 'Pending approval', approved: 'Approved. Awaiting first deposit', active: 'Active', frozen: 'Frozen', closed: 'Closed', declined: 'Declined' }
export const accountName = (a: { type: string; nickname?: string | null }) => a.nickname || (a.type === 'Savings' ? 'Savings plan' : `${a.type} account`)
const tabs = ['Transactions', 'Send money', 'Send cash', 'Cash code', 'Receive money', 'Withdraw', 'Scheduled', 'Pay bills', 'Loans', 'Savings', 'Card', 'Beneficiaries', 'Statements', 'Account letter', 'Notifications', 'Settings']

/** Before we are licensed every money service is shown in full but cannot be used. The server refuses these requests as well. */
export function Locked({ locked, children }: { locked: boolean; children: ReactNode }) {
  if (!locked) return <>{children}</>
  return <div className="space-y-4"><Banner>This service is not switched on for your account yet. You can see how it works now, but it cannot be used until we switch it on.</Banner><fieldset disabled className="min-w-0 space-y-6 border-0 p-0 opacity-70">{children}</fieldset></div>
}

export function SendCash({ account, onDone }: { account: Account; onDone: () => Promise<void> }) {
  const [phone, setPhone] = useState(''), [amount, setAmount] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({}); setDone('')
    try { const r = await api<{ message: string }>('withdraw', { fromAccountNumber: account.accountNumber, amount, payoutMethod: 'mobile-money', payoutDetails: `Cash send to ${phone.replace(/[ ()-]/g, '')}`, password }); setDone(r.message); setPhone(''); setAmount(''); setPassword(''); await onDone() }
    catch (er) { setError(er instanceof Error ? er.message : 'Request failed.'); setErrors((er as { errors?: Record<string, string> }).errors ?? {}) } finally { setBusy(false) }
  }
  return <form onSubmit={submit} className={`${card} space-y-5`} noValidate>
    <h2 className="text-2xl font-semibold">Send cash</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">Send cash to anyone with a mobile number, even if they do not bank with us. They collect it in cash and we confirm the payout to you here. Your balance is reduced when we pay it out.</p>
    {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2"><Field id="sc-phone" label="Recipient mobile number" value={phone} onChange={setPhone} error={errors.payoutDetails} placeholder="+260…" inputMode="text" maxLength={16} /><Field id="sc-amount" label="Amount (K)" value={amount} onChange={setAmount} error={errors.amount} inputMode="decimal" placeholder="0.00" /></div>
    <PasswordField id="sc-password" value={password} onChange={setPassword} error={errors.password} />
    <button type="submit" className={primary} disabled={busy || !/^\+260[0-9]{9}$/.test(phone.replace(/[ ()-]/g, '')) || !amount || !password}>{busy ? 'Sending request…' : `Send ${amount ? `K ${amount}` : 'cash'}`}</button>
  </form>
}

export default function AccountDashboard() {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [view, setView] = useState('Transactions'), [filters, setFilters] = useState<Filters>(noFilters), [page, setPage] = useState(1), [current, setCurrent] = useState(''), [unread, setUnread] = useState(0)
  const load = useCallback(async () => {
    const qs = new URLSearchParams({ page: String(page) }); if (current) qs.set('account', current)
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v)
    setData(await api<Data>(`accounts?${qs}`))
  }, [page, filters, current])
  const loadUnread = useCallback(async () => { try { setUnread((await api<{ unread: number }>('notifications')).unread) } catch { /* the bell is optional */ } }, [])
  useEffect(() => { load().catch(e => setError(e.message)) }, [load])
  useEffect(() => { void loadUnread() }, [loadUnread, data?.transactions.length])
  if (error) return <Banner tone="error">{error}</Banner>
  if (!data) return <div role="status" className={card}>Loading your account…</div>
  const { account } = data
  if (!account) return <div className={card}><h2 className="text-2xl font-semibold">Open your account</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">You do not have an account yet. Start your application and your account number is generated when you submit it.</p><Link href="/apply" className={`${primary} mt-5`}>Start your application</Link></div>
  const active = account.status === 'active', opened = active || account.status === 'approved', isSavings = account.type === 'Savings'
  const pick = async (number: string) => { setCurrent(number); setPage(1); setFilters(noFilters); setView('Transactions') }
  const refresh = async (open?: string) => { if (open) await pick(open); else await load(); void loadUnread() }
  return <div className="space-y-6">
    {!data.live && <Banner>Money services are not switched on for your account yet. You cannot make deposits, transfers, withdrawals or payments until they are.</Banner>}
    {data.accounts.length > 1 && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choose an account">{data.accounts.map(a => <button key={a.accountNumber} aria-pressed={a.accountNumber === account.accountNumber} onClick={() => void pick(a.accountNumber)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${a.accountNumber === account.accountNumber ? 'bg-[#0B1F3A] text-white' : 'border border-[var(--line)] bg-[var(--surface)]'}`}>{accountName(a)} · {formatMoney(a.balance)}</button>)}</div>}
    <div className="rounded-2xl bg-[#0B1F3A] p-7 text-white">
      <p className="text-xs font-semibold tracking-[2px] text-[#6ce0b9]">MANSHYA {account.type.toUpperCase()} ACCOUNT · {account.currency}{account.nickname ? ` · ${account.nickname.toUpperCase()}` : ''}</p>
      <p className="mt-4 text-sm text-[#c3d2de]">Available balance</p>
      <p className="mt-1 text-[40px] leading-tight font-semibold tracking-[-1px]" aria-live="polite">{active || account.balance ? formatMoney(account.balance - (account.held ?? 0)) : 'K 0.00'}</p>
      {(account.held ?? 0) > 0 && <p className="mt-1 text-sm text-[#c3d2de]">{formatMoney(account.held ?? 0)} reserved for pending card payments. Balance {formatMoney(account.balance)}.</p>}
      <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm"><span>Account number <b className="font-mono tracking-wide">{account.accountNumber}</b></span><span className="rounded-full border border-[#40566c] px-3 py-1 text-xs">{statusText[account.status] ?? account.status}</span>
        <button type="button" className="min-h-11 underline" onClick={() => void navigator.clipboard?.writeText(account.accountNumber)}>Copy number</button></div>
    </div>
    {account.status === 'pending-approval' && <Banner>Your account number has been generated and your application is waiting for approval. We will email you when it is approved.</Banner>}
    {data.commitment && (account.status === 'approved' || data.commitment.paidAt) && (data.live ? !!data.commitment.paidAt : true) && <CommitmentPanel c={data.commitment} accountNumber={account.accountNumber} onDone={refresh} />}
    {account.status === 'approved' && data.live && <div className={card}><h2 className="text-2xl font-semibold">Make your first deposit to activate</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Your application is approved. Your account becomes active when we confirm your first deposit. Use your account number <b className="text-[var(--text)]">{account.accountNumber}</b> as the payment reference.</p>
      <p className="mt-3 text-sm leading-6">{data.depositInstructions ?? 'Call +260 955 548 500 for our deposit details and we will confirm them with you.'}</p></div>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call +260 955 548 500 for help.</Banner>}
    {opened && <>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Account actions">{tabs.map(x => <button key={x} role="tab" aria-selected={view === x} onClick={() => setView(x)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${view === x ? 'bg-[#14C38E] text-[#0B1F3A]' : 'border border-[var(--line)] bg-[var(--surface)]'}`}>{x}{x === 'Notifications' && unread > 0 ? <span className="ml-2 rounded-full bg-[#0B1F3A] px-2 py-0.5 text-xs text-white" aria-label={`${unread} unread`}>{unread}</span> : null}</button>)}</div>
      {view === 'Transactions' && <Transactions data={data} filters={filters} setFilters={f => { setFilters(f); setPage(1) }} page={page} setPage={setPage} />}
      {view === 'Send money' && <Locked locked={!data.live}><SendMoney data={data} account={account} onDone={refresh} /></Locked>}
      {view === 'Send cash' && (isSavings ? <Banner>Cash is sent from your everyday account. Move money out of savings first.</Banner> : <Locked locked={!data.live}><SendCash account={account} onDone={refresh} /></Locked>)}
      {view === 'Cash code' && (isSavings ? <Banner>Cash codes use your everyday account. Move money out of savings first.</Banner> : <Locked locked={!data.live}><CashCode accountNumber={account.accountNumber} onDone={refresh} /></Locked>)}
      {view === 'Receive money' && <Locked locked={!data.live}><div className={card}><h2 className="text-2xl font-semibold">Receive money</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Give these details to anyone who wants to pay you. Transfers from other Manshya customers arrive instantly and show in your transactions.</p>
        <dl className="mt-5 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><Row label="Bank">Manshya Bank Ltd</Row><Row label="Account number"><span className="font-mono">{account.accountNumber}</span></Row><Row label="Account type">{account.type}</Row><Row label="Currency">Zambian kwacha (ZMW)</Row></dl>
        <p className="mt-4 text-sm leading-6 text-[var(--muted)]">To add money from another bank or mobile money, pay using your account number as the reference. {data.depositInstructions ?? 'Call +260 955 548 500 for our deposit details.'} Deposits show here once we confirm them.</p></div></Locked>}
      {view === 'Withdraw' && (isSavings ? <Banner>Withdrawals are paid from your everyday account. Move money out of savings first, from Send money.</Banner> : <Locked locked={!data.live}><Withdraw data={data} account={account} onDone={refresh} /></Locked>)}
      {view === 'Loans' && (isSavings ? <Banner>Apply from your everyday account. Switch accounts first.</Banner> : <Locked locked={!data.live}><Loans account={account} /></Locked>)}
      {view === 'Scheduled' && <Locked locked={!data.live}><Scheduled account={account} /></Locked>}
      {view === 'Pay bills' && (isSavings ? <Banner>Bills are paid from your everyday account. Move money out of savings first, from Send money.</Banner> : <Locked locked={!data.live}><Bills account={account} onDone={refresh} /></Locked>)}
      {view === 'Savings' && <Locked locked={!data.live}><Savings accounts={data.accounts} onDone={refresh} /></Locked>}
      {view === 'Card' && <Locked locked={!data.live}><Cards account={account} /></Locked>}
      {view === 'Beneficiaries' && <Beneficiaries />}
      {view === 'Statements' && <Statements account={account} />}
      {view === 'Account letter' && <ConfirmationLetter />}
      {view === 'Notifications' && <Notifications onRead={loadUnread} />}
      {view === 'Settings' && <Settings />}
    </>}
  </div>
}

export function Transactions({ data, filters, setFilters, page, setPage, onProof }: { data: Data; filters: Filters; setFilters: (f: Filters) => void; page: number; setPage: (n: number) => void; onProof?: (reference: string) => void }) {
  const [draft, setDraft] = useState(filters), set = (k: keyof Filters) => (v: string) => setDraft({ ...draft, [k]: v })
  const apply = (e: FormEvent) => { e.preventDefault(); setFilters(draft) }
  const filtered = Object.values(filters).some(Boolean)
  return <div className={card}>
    <h2 className="text-2xl font-semibold">Transactions</h2>
    <form onSubmit={apply} className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Filter transactions">
      <div><label htmlFor="f-type" className="text-xs font-medium">Type</label><select id="f-type" className="field mt-1" value={draft.type} onChange={e => set('type')(e.target.value)}><option value="">All</option>{Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <Field id="f-q" label={<span className="text-xs">Search</span>} value={draft.q} onChange={set('q')} maxLength={60} />
      <Field id="f-from" type="date" label={<span className="text-xs">From</span>} value={draft.from} onChange={set('from')} />
      <Field id="f-to" type="date" label={<span className="text-xs">To</span>} value={draft.to} onChange={set('to')} />
      <Field id="f-min" label={<span className="text-xs">Min (K)</span>} value={draft.min} onChange={set('min')} inputMode="decimal" />
      <Field id="f-max" label={<span className="text-xs">Max (K)</span>} value={draft.max} onChange={set('max')} inputMode="decimal" />
      <div className="flex gap-2 sm:col-span-3 lg:col-span-6"><button className={secondary}>Apply filters</button>{filtered && <button type="button" className={secondary} onClick={() => { setDraft(noFilters); setFilters(noFilters) }}>Clear</button>}</div>
    </form>
    {!data.transactions.length ? <p className="mt-6 text-sm text-[var(--muted)]">{filtered ? 'No transactions match these filters.' : 'No transactions yet.'}</p> : <ul className="mt-4 divide-y divide-[var(--line)]">{data.transactions.map(t => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="font-medium break-words">{t.narrative}</p><p className="text-xs text-[var(--muted)]">{labels[t.type] ?? t.type} · {t.reference} · {when(t.createdAt)}{t.counterpartyName ? ` · ${t.counterpartyName}` : ''}</p></div><div className="text-end"><p className={`font-semibold ${t.direction === 'credit' ? 'text-[var(--green)]' : ''}`}>{t.direction === 'credit' ? '+' : '−'}{formatMoney(t.amount)}</p><p className="text-xs text-[var(--muted)]">Balance {formatMoney(t.balanceAfter)}</p>{onProof && t.direction === 'debit' && ['transfer-out', 'own-transfer-out', 'payment', 'withdrawal', 'loan-repayment'].includes(t.type) && <button type="button" className="mt-1 text-xs font-semibold text-[var(--accent-ink,#0B1F3A)] underline" onClick={() => onProof(t.reference)}>Proof of payment</button>}</div></li>)}</ul>}
    {data.totalPages > 1 && <div className="mt-5 flex items-center justify-between"><button className={secondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>← Newer</button><span className="text-sm text-[var(--muted)]">Page {page} of {data.totalPages}</span><button className={secondary} disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Older →</button></div>}
  </div>
}

type Target = { key: string; label: string; number?: string; name?: string; external?: Beneficiary }
export function SendMoney({ data, account, onDone, onPaid }: { data: Data; account: Account; onDone: () => Promise<void>; onPaid?: (reference: string) => void }) {
  const [bens, setBens] = useState<Beneficiary[]>([]), [choice, setChoice] = useState('number'), [to, setTo] = useState(''), [name, setName] = useState(''), [amount, setAmount] = useState(''), [narrative, setNarrative] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [done, setDone] = useState(''), [key, setKey] = useState(() => crypto.randomUUID()), [scanning, setScanning] = useState(false)
  useEffect(() => { api<{ beneficiaries: Beneficiary[] }>('beneficiaries').then(r => setBens(r.beneficiaries)).catch(() => setBens([])) }, [])
  const isSavings = account.type === 'Savings'
  const targets: Target[] = [
    ...data.accounts.filter(a => a.accountNumber !== account.accountNumber && a.status === 'active').map(a => ({ key: `own:${a.accountNumber}`, label: `My ${accountName(a)} (${a.accountNumber})`, number: a.accountNumber, name: `Your ${accountName(a)}` })),
    ...(isSavings ? [] : bens.map(b => b.kind === 'manshya' ? { key: `ben:${b.id}`, label: `${b.name} · Manshya ${b.accountNumber}`, number: b.accountNumber!, name: b.holderName ?? b.name } : { key: `ben:${b.id}`, label: `${b.name} · ${b.kind === 'bank-account' ? 'other bank' : 'mobile money'}`, external: b })),
  ]
  const target = targets.find(t => t.key === choice)
  const external = target?.external
  const dest = target?.number ?? to
  const verifiedName = target ? target.name : name
  function select(value: string) { setChoice(value); setError(''); setDone(''); setName(''); setTo('') }
  async function lookup(number = to) { setBusy(true); setError(''); setName(''); setDone(''); try { setName((await api<{ name: string }>('lookup', { accountNumber: number, fromAccountNumber: account.accountNumber })).name) } catch (e) { setError(e instanceof Error ? e.message : 'Lookup failed.') } finally { setBusy(false) } }
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({})
    try {
      if (external) { const r = await api<{ message: string }>('withdraw', { fromAccountNumber: account.accountNumber, amount, payoutMethod: external.kind, payoutDetails: external.details, password }); setDone(r.message) }
      else { const r = await api<{ message: string; reference?: string }>('transfer', { fromAccountNumber: account.accountNumber, toAccountNumber: dest, amount, narrative, password, idempotencyKey: key }); setDone(r.message); if (r.reference) onPaid?.(r.reference) }
      setTo(''); setName(''); setAmount(''); setNarrative(''); setPassword(''); setKey(crypto.randomUUID()); await onDone()
    } catch (er) { setError(er instanceof Error ? er.message : 'Transfer failed.'); setErrors((er as { errors?: Record<string, string> }).errors ?? {}) } finally { setBusy(false) }
  }
  return <form onSubmit={send} className={`${card} space-y-5`} noValidate>
    <h2 className="text-2xl font-semibold">Send money</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">From {accountName(account)} ({formatMoney(account.balance)}). Instant and free between your own accounts and to other Manshya customers. Limits: {formatMoney(data.limits.perTransfer)} per transfer and {formatMoney(data.limits.perDay)} per day.</p>
    {scanning && <QrScanner onClose={() => setScanning(false)} onResult={n => { setScanning(false); setChoice('number'); setTo(n); void lookup(n) }} />}
    {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <div><label htmlFor="to-choice" className="text-sm font-medium">Send to</label><select id="to-choice" className="field mt-2" value={choice} onChange={e => select(e.target.value)}>{!isSavings && <option value="number">Another Manshya account number</option>}{targets.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}</select></div>
    {external && <Banner>{external.kind === 'bank-account' ? 'Other banks' : 'Mobile money'} payments are sent to {external.details} by our team as a withdrawal request. Your balance is reduced when it is paid.</Banner>}
    {!target && !isSavings && <div><label htmlFor="to-account" className="text-sm font-medium">Recipient account number</label><div className="mt-2 flex flex-wrap gap-3"><input id="to-account" inputMode="numeric" maxLength={12} value={to} onChange={e => { setTo(e.target.value.replace(/\D/g, '')); setName('') }} className="field !w-60 font-mono" /><button type="button" className={secondary} disabled={busy || to.length !== 12} onClick={() => void lookup()}>Check account</button><button type="button" className={secondary} onClick={() => setScanning(true)}>Scan QR code</button></div></div>}
    {verifiedName && !external && <p className="text-sm font-medium text-[var(--green)]" role="status">✓ Account holder: {verifiedName}</p>}
    <div className="grid gap-5 sm:grid-cols-2"><Field id="amount" label="Amount (K)" value={amount} onChange={setAmount} error={errors.amount} inputMode="decimal" placeholder="0.00" />
      {!external && <Field id="narrative" label={<>Reference <span className="text-[var(--muted)]">(optional)</span></>} value={narrative} onChange={setNarrative} maxLength={80} />}</div>
    <PasswordField value={password} onChange={setPassword} error={errors.password} />
    <button type="submit" className={primary} disabled={busy || (!external && !verifiedName) || !amount || !password}>{busy ? 'Sending…' : external ? `Request ${amount ? `K ${amount}` : 'payment'}` : `Send ${amount ? `K ${amount}` : 'money'}`}</button>
  </form>
}

export function Withdraw({ data, account, onDone }: { data: Data; account: Account; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState(''), [method, setMethod] = useState('mobile-money'), [details, setDetails] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({}); setDone('')
    try { const result = await api<{ message: string }>('withdraw', { fromAccountNumber: account.accountNumber, amount, payoutMethod: method, payoutDetails: details, password }); setDone(result.message); setAmount(''); setDetails(''); setPassword(''); await onDone() }
    catch (er) { setError(er instanceof Error ? er.message : 'Request failed.'); setErrors((er as { errors?: Record<string, string> }).errors ?? {}) } finally { setBusy(false) }
  }
  return <div className="space-y-6"><form onSubmit={submit} className={`${card} space-y-5`} noValidate>
    <h2 className="text-2xl font-semibold">Withdraw</h2><p className="text-sm leading-6 text-[var(--muted)]">Ask us to pay money out to a bank account or mobile money number. Your balance is reduced when we pay the request.</p>
    {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2"><Field id="w-amount" label="Amount (K)" value={amount} onChange={setAmount} error={errors.amount} inputMode="decimal" />
      <div><label htmlFor="w-method" className="text-sm font-medium">Pay out to</label><select id="w-method" value={method} onChange={e => setMethod(e.target.value)} className="field mt-2"><option value="mobile-money">Mobile money number</option><option value="bank-account">Bank account</option></select></div></div>
    <Field id="w-details" label={method === 'mobile-money' ? 'Mobile money number' : 'Bank name, account name and account number'} value={details} onChange={setDetails} error={errors.payoutDetails} maxLength={200} />
    <PasswordField value={password} onChange={setPassword} error={errors.password} />
    <button type="submit" className={primary} disabled={busy || !amount || !details || !password}>{busy ? 'Sending request…' : 'Request withdrawal'}</button>
  </form>
  {data.withdrawals.length > 0 && <div className={card}><h3 className="text-lg font-semibold">Your withdrawal requests</h3><ul className="mt-3 divide-y divide-[var(--line)]">{data.withdrawals.map(w => <li key={w.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{w.reference} · {formatMoney(w.amount)} · {when(w.createdAt)}</span><span className="font-medium">{w.status === 'pending' || w.status === 'approved' ? 'Waiting' : w.status === 'paid' ? 'Paid' : 'Rejected'}{w.staffNote ? ` — ${w.staffNote}` : ''}</span></li>)}</ul></div>}</div>
}

export function Statements({ account }: { account: Account }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const href = `/banking/statement?${new URLSearchParams({ account: account.accountNumber, ...(from ? { from } : {}), ...(to ? { to } : {}) })}`
  return <div className={`${card} space-y-4`}><h2 className="text-2xl font-semibold">Statements</h2><p className="text-sm leading-6 text-[var(--muted)]">Download your transactions for account {account.accountNumber} as a spreadsheet (CSV), or open a printable statement with opening and closing balances and save it as a PDF. Leave the dates empty for everything.</p>
    <div className="flex flex-wrap items-end gap-4"><Field id="s-from" type="date" label="From" value={from} onChange={setFrom} /><Field id="s-to" type="date" label="To" value={to} onChange={setTo} /><a href={href} download className={primary}>Download CSV</a><a href={`${href}&format=print`} target="_blank" rel="noopener" className={secondary}>Printable statement (PDF)</a></div></div>
}
