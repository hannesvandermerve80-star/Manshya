'use client'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { formatMoney } from '@/lib/money'

type Account = { accountNumber: string; type: string; status: string; balance: number; currency: string; activatedAt: string | null }
type Tx = { id: number; createdAt: string; reference: string; type: string; direction: 'credit' | 'debit'; amount: number; balanceAfter: number; narrative: string; counterpartyAccount: string | null; counterpartyName: string | null }
type Withdrawal = { id: number; reference: string; amount: number; status: string; payoutMethod: string; createdAt: string; staffNote: string | null }
type Data = { live: boolean; limits: { perTransfer: number; perDay: number }; depositInstructions: string | null; account: Account | null; transactions: Tx[]; totalPages: number; page: number; withdrawals: Withdrawal[] }

const btn = 'inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60'
const primary = `${btn} bg-[#14C38E] text-[#0B1F3A] enabled:hover:bg-[#42d3a7]`
const secondary = `${btn} border border-[var(--line)] bg-[var(--surface)] enabled:hover:bg-[var(--soft)]`
const card = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8'
const when = (iso: string) => new Date(iso).toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const labels: Record<string, string> = { deposit: 'Deposit', withdrawal: 'Withdrawal', 'transfer-in': 'Received', 'transfer-out': 'Sent' }
const statusText: Record<string, string> = { 'pending-approval': 'Pending approval', approved: 'Approved. Awaiting first deposit', active: 'Active', frozen: 'Frozen', closed: 'Closed', declined: 'Declined' }

function Banner({ tone = 'info', children }: { tone?: 'info' | 'ok' | 'error'; children: ReactNode }) {
  const cls = tone === 'ok' ? 'border-[#59b494] bg-[var(--mint)] text-[var(--green)]' : tone === 'error' ? 'border-[#d67a80] bg-[var(--surface)] text-[var(--danger)]' : 'border-[var(--line)] bg-[var(--soft)] text-[var(--muted)]'
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-4 text-sm leading-6 ${cls}`}>{children}</div>
}
function Row({ label, children }: { label: string; children: ReactNode }) { return <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-2 text-sm"><dt className="text-[var(--muted)]">{label}</dt><dd className="font-medium break-words">{children}</dd></div> }

export default function AccountDashboard() {
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [view, setView] = useState('Transactions'), [filter, setFilter] = useState(''), [page, setPage] = useState(1)
  const load = useCallback(async () => {
    const response = await fetch(`/banking/accounts?page=${page}${filter ? `&type=${filter}` : ''}`, { cache: 'no-store', credentials: 'same-origin' })
    const body = await response.json()
    if (!response.ok || body.error) throw new Error(body.error || 'Unable to load your account.')
    setData(body)
  }, [page, filter])
  useEffect(() => { load().catch(e => setError(e.message)) }, [load])
  if (error) return <Banner tone="error">{error}</Banner>
  if (!data) return <div role="status" className={card}>Loading your account…</div>
  const { account } = data
  if (!account) return <div className={card}><h2 className="text-2xl font-semibold">Open your account</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">You do not have an account yet. Start your application and your account number is generated when you submit it.</p><Link href="/apply" className={`${primary} mt-5`}>Start your application</Link></div>
  const active = account.status === 'active'
  return <div className="space-y-6">
    {!data.live && <Banner>Our banking licence registration is in progress. Your account number is reserved, and deposits, transfers and withdrawals open once we are licensed.</Banner>}
    <div className="rounded-2xl bg-[#0B1F3A] p-7 text-white">
      <p className="text-xs font-semibold tracking-[2px] text-[#6ce0b9]">MANSHYA {account.type.toUpperCase()} ACCOUNT · {account.currency}</p>
      <p className="mt-4 text-sm text-[#c3d2de]">Available balance</p>
      <p className="mt-1 text-[40px] leading-tight font-semibold tracking-[-1px]" aria-live="polite">{active || account.balance ? formatMoney(account.balance) : 'K 0.00'}</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm"><span>Account number <b className="font-mono tracking-wide">{account.accountNumber}</b></span><span className="rounded-full border border-[#40566c] px-3 py-1 text-xs">{statusText[account.status] ?? account.status}</span>
        <button type="button" className="min-h-11 underline" onClick={() => void navigator.clipboard?.writeText(account.accountNumber)}>Copy number</button></div>
    </div>
    {account.status === 'pending-approval' && <Banner>Your account number has been generated and your application is waiting for approval. We will email you when it is approved.</Banner>}
    {account.status === 'approved' && <div className={card}><h2 className="text-2xl font-semibold">Make your first deposit to activate</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Your application is approved. Your account becomes active when we confirm your first deposit. Use your account number <b className="text-[var(--text)]">{account.accountNumber}</b> as the payment reference.</p>
      <p className="mt-3 text-sm leading-6">{data.depositInstructions ?? 'Call +260 955 548 500 for our deposit details and we will confirm them with you.'}</p></div>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call +260 955 548 500 for help.</Banner>}
    {active && <>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Account actions">{['Transactions', 'Send money', 'Receive money', 'Withdraw', 'Statements'].map(x => <button key={x} role="tab" aria-selected={view === x} onClick={() => setView(x)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${view === x ? 'bg-[#14C38E] text-[#0B1F3A]' : 'border border-[var(--line)] bg-[var(--surface)]'}`}>{x}</button>)}</div>
      {view === 'Transactions' && <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-semibold">Transactions</h2><label className="text-sm">Show <select className="field ml-2 inline-block !w-auto" value={filter} onChange={e => { setFilter(e.target.value); setPage(1) }}><option value="">All</option><option value="deposit">Deposits</option><option value="transfer-in">Money received</option><option value="transfer-out">Money sent</option><option value="withdrawal">Withdrawals</option></select></label></div>
        {!data.transactions.length ? <p className="mt-6 text-sm text-[var(--muted)]">No transactions yet.</p> : <ul className="mt-4 divide-y divide-[var(--line)]">{data.transactions.map(t => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="font-medium break-words">{t.narrative}</p><p className="text-xs text-[var(--muted)]">{labels[t.type] ?? t.type} · {when(t.createdAt)}{t.counterpartyName ? ` · ${t.counterpartyName}` : ''}</p></div><div className="text-end"><p className={`font-semibold ${t.direction === 'credit' ? 'text-[var(--green)]' : ''}`}>{t.direction === 'credit' ? '+' : '−'}{formatMoney(t.amount)}</p><p className="text-xs text-[var(--muted)]">Balance {formatMoney(t.balanceAfter)}</p></div></li>)}</ul>}
        {data.totalPages > 1 && <div className="mt-5 flex items-center justify-between"><button className={secondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>← Newer</button><span className="text-sm text-[var(--muted)]">Page {page} of {data.totalPages}</span><button className={secondary} disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Older →</button></div>}
      </div>}
      {view === 'Send money' && <SendMoney data={data} onDone={load} />}
      {view === 'Receive money' && <div className={card}><h2 className="text-2xl font-semibold">Receive money</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Give these details to anyone who wants to pay you. Transfers from other Manshya customers arrive instantly and show in your transactions.</p>
        <dl className="mt-5 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><Row label="Bank">Manshya Bank Ltd</Row><Row label="Account number"><span className="font-mono">{account.accountNumber}</span></Row><Row label="Account type">{account.type}</Row><Row label="Currency">Zambian kwacha (ZMW)</Row></dl>
        <p className="mt-4 text-sm leading-6 text-[var(--muted)]">To add money from another bank or mobile money, pay using your account number as the reference. {data.depositInstructions ?? 'Call +260 955 548 500 for our deposit details.'} Deposits show here once we confirm them.</p></div>}
      {view === 'Withdraw' && <Withdraw data={data} onDone={load} />}
      {view === 'Statements' && <Statements account={account} />}
    </>}
  </div>
}

function PasswordField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return <div><label htmlFor="confirm-password" className="text-sm font-medium">Your password <span className="text-[var(--muted)]">(to confirm)</span></label><input id="confirm-password" type="password" autoComplete="current-password" value={value} onChange={e => onChange(e.target.value)} className="field mt-2" aria-invalid={!!error} />{error && <p className="mt-1 text-sm text-[var(--danger)]">{error}</p>}</div>
}

function SendMoney({ data, onDone }: { data: Data; onDone: () => Promise<void> }) {
  const [to, setTo] = useState(''), [name, setName] = useState(''), [amount, setAmount] = useState(''), [narrative, setNarrative] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [done, setDone] = useState(''), [key, setKey] = useState(() => crypto.randomUUID())
  async function post(operation: string, body: object) {
    const response = await fetch(`/banking/${operation}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json()
    if (!response.ok || result.error) { setErrors(result.errors ?? {}); throw new Error(result.error || 'Please try again.') }
    return result
  }
  async function lookup() { setBusy(true); setError(''); setName(''); setDone(''); try { setName((await post('lookup', { accountNumber: to })).name) } catch (e) { setError(e instanceof Error ? e.message : 'Lookup failed.') } finally { setBusy(false) } }
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({})
    try { const r = await post('transfer', { toAccountNumber: to, amount, narrative, password, idempotencyKey: key }); setDone(r.message); setTo(''); setName(''); setAmount(''); setNarrative(''); setPassword(''); setKey(crypto.randomUUID()); await onDone() }
    catch (er) { setError(er instanceof Error ? er.message : 'Transfer failed.') } finally { setBusy(false) }
  }
  return <form onSubmit={send} className={`${card} space-y-5`} noValidate>
    <h2 className="text-2xl font-semibold">Send money</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">Instant transfers to other Manshya accounts. Limits: {formatMoney(data.limits.perTransfer)} per transfer and {formatMoney(data.limits.perDay)} per day.</p>
    {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <div><label htmlFor="to-account" className="text-sm font-medium">Recipient account number</label><div className="mt-2 flex flex-wrap gap-3"><input id="to-account" inputMode="numeric" maxLength={12} value={to} onChange={e => { setTo(e.target.value.replace(/\D/g, '')); setName('') }} className="field !w-60 font-mono" /><button type="button" className={secondary} disabled={busy || to.length !== 12} onClick={lookup}>Check account</button></div>{name && <p className="mt-2 text-sm font-medium text-[var(--green)]" role="status">✓ Account holder: {name}</p>}</div>
    <div className="grid gap-5 sm:grid-cols-2"><div><label htmlFor="amount" className="text-sm font-medium">Amount (K)</label><input id="amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="field mt-2" placeholder="0.00" aria-invalid={!!errors.amount} />{errors.amount && <p className="mt-1 text-sm text-[var(--danger)]">{errors.amount}</p>}</div>
      <div><label htmlFor="narrative" className="text-sm font-medium">Reference <span className="text-[var(--muted)]">(optional)</span></label><input id="narrative" maxLength={80} value={narrative} onChange={e => setNarrative(e.target.value)} className="field mt-2" /></div></div>
    <PasswordField value={password} onChange={setPassword} error={errors.password} />
    <button type="submit" className={primary} disabled={busy || !name || !amount || !password}>{busy ? 'Sending…' : `Send ${amount ? `K ${amount}` : 'money'}`}</button>
  </form>
}

function Withdraw({ data, onDone }: { data: Data; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState(''), [method, setMethod] = useState('mobile-money'), [details, setDetails] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({}); setDone('')
    try {
      const response = await fetch('/banking/withdraw', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, payoutMethod: method, payoutDetails: details, password }) })
      const result = await response.json()
      if (!response.ok || result.error) { setErrors(result.errors ?? {}); throw new Error(result.error || 'Please try again.') }
      setDone(result.message); setAmount(''); setDetails(''); setPassword(''); await onDone()
    } catch (er) { setError(er instanceof Error ? er.message : 'Request failed.') } finally { setBusy(false) }
  }
  return <div className="space-y-6"><form onSubmit={submit} className={`${card} space-y-5`} noValidate>
    <h2 className="text-2xl font-semibold">Withdraw</h2><p className="text-sm leading-6 text-[var(--muted)]">Ask us to pay money out to a bank account or mobile money number. Your balance is reduced when we pay the request.</p>
    {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2"><div><label htmlFor="w-amount" className="text-sm font-medium">Amount (K)</label><input id="w-amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="field mt-2" aria-invalid={!!errors.amount} />{errors.amount && <p className="mt-1 text-sm text-[var(--danger)]">{errors.amount}</p>}</div>
      <div><label htmlFor="w-method" className="text-sm font-medium">Pay out to</label><select id="w-method" value={method} onChange={e => setMethod(e.target.value)} className="field mt-2"><option value="mobile-money">Mobile money number</option><option value="bank-account">Bank account</option></select></div></div>
    <div><label htmlFor="w-details" className="text-sm font-medium">{method === 'mobile-money' ? 'Mobile money number' : 'Bank name, account name and account number'}</label><input id="w-details" value={details} onChange={e => setDetails(e.target.value)} className="field mt-2" maxLength={200} aria-invalid={!!errors.payoutDetails} />{errors.payoutDetails && <p className="mt-1 text-sm text-[var(--danger)]">{errors.payoutDetails}</p>}</div>
    <PasswordField value={password} onChange={setPassword} error={errors.password} />
    <button type="submit" className={primary} disabled={busy || !amount || !details || !password}>{busy ? 'Sending request…' : 'Request withdrawal'}</button>
  </form>
  {data.withdrawals.length > 0 && <div className={card}><h3 className="text-lg font-semibold">Your withdrawal requests</h3><ul className="mt-3 divide-y divide-[var(--line)]">{data.withdrawals.map(w => <li key={w.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{w.reference} · {formatMoney(w.amount)} · {when(w.createdAt)}</span><span className="font-medium">{w.status === 'pending' ? 'Waiting' : w.status === 'paid' ? 'Paid' : 'Rejected'}{w.staffNote ? ` — ${w.staffNote}` : ''}</span></li>)}</ul></div>}</div>
}

function Statements({ account }: { account: Account }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const href = `/banking/statement?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}`
  return <div className={`${card} space-y-4`}><h2 className="text-2xl font-semibold">Statements</h2><p className="text-sm leading-6 text-[var(--muted)]">Download your transactions for account {account.accountNumber} as a spreadsheet (CSV). Leave the dates empty for everything.</p>
    <div className="flex flex-wrap items-end gap-4"><div><label htmlFor="s-from" className="text-sm font-medium">From</label><input id="s-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className="field mt-2" /></div><div><label htmlFor="s-to" className="text-sm font-medium">To</label><input id="s-to" type="date" value={to} onChange={e => setTo(e.target.value)} className="field mt-2" /></div><a href={href} download className={primary}>Download CSV</a></div></div>
}
