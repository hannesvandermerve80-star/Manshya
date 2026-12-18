'use client'
import { marketForCurrency } from '@/lib/market'
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { formatMoney } from '@/lib/money'
import { api, Banner, card, Field, primary, Row, secondary, when } from './banking-ui'
import ConfirmationLetter from './ConfirmationLetter'
import CommitmentPanel, { type Commitment } from './CommitmentPanel'
import { Notifications, Settings, type AccountLite } from './BankingExtras'

export type Account = AccountLite & { currency: string; activatedAt: string | null; restrictions?: { noDebits: boolean; noCredits: boolean } }
type Tx = { id: number; createdAt: string; reference: string; type: string; direction: 'credit' | 'debit'; amount: number; balanceAfter: number; narrative: string; counterpartyAccount: string | null; counterpartyName: string | null }
type Withdrawal = { id: number; reference: string; amount: number; status: string; payoutMethod: string; createdAt: string; staffNote: string | null }
export type Pending = { reference: string; label: string; amount: number; createdAt: string; expiresAt: string }
export type Data = { allowedCurrencies?: string[]; pending?: Pending[]; spendTracker?: { month: string | null; previousTotal: number; categories: { name: string; amount: number }[] }; cashflow?: { month: string; income: number; spending: number }[]; live: boolean; limits: { perTransfer: number; perDay: number }; depositInstructions: string | null; commitment: Commitment | null; accounts: AccountLite[]; account: Account | null; transactions: Tx[]; totalPages: number; page: number; withdrawals: Withdrawal[] }
export type Filters = { type: string; q: string; min: string; max: string; from: string; to: string }
export const noFilters: Filters = { type: '', q: '', min: '', max: '', from: '', to: '' }

export const labels: Record<string, string> = { deposit: 'Deposit', withdrawal: 'Withdrawal', 'transfer-in': 'Received', 'transfer-out': 'Sent', 'own-transfer-in': 'Moved in', 'own-transfer-out': 'Moved out', payment: 'Bill payment', fee: 'Fee', refund: 'Refund', reversal: 'Reversal', interest: 'Interest', 'loan-disbursement': 'Loan paid out', 'loan-repayment': 'Loan repayment' , 'card-purchase': 'Card payment', 'card-refund': 'Card refund' }
const statusText: Record<string, string> = { 'pending-approval': 'Pending approval', approved: 'Approved. Awaiting first deposit', active: 'Active', frozen: 'Frozen', closed: 'Closed', declined: 'Declined' }
/** What a restriction means for the customer, in one sentence. */
export const restrictionText = (r: { noDebits: boolean; noCredits: boolean }) => r.noDebits && r.noCredits ? 'This account is on hold: no money can go in or out.' : r.noDebits ? 'Payments out of this account are on hold.' : 'This account cannot receive money right now.'
export const accountName = (a: { type: string; nickname?: string | null }) => a.nickname || accountTypeName(a)
/** The kind of account, never its nickname: Everyday account, Savings plan or Business account. */
export const accountTypeName = (a: { type: string }) => a.type === 'Savings' ? 'Savings plan' : `${a.type} account`
// The website shows your accounts; money is moved in the Manshya app (one place for every payment flow).
const tabs = ['Transactions', 'Receive money', 'Statements', 'Account letter', 'Notifications', 'Settings']

/** Before we are licensed every money service is shown in full but cannot be used. The server refuses these requests as well. */
export function Locked({ locked, children }: { locked: boolean; children: ReactNode }) {
  if (!locked) return <>{children}</>
  return <div className="space-y-4"><Banner>Not on yet.</Banner><fieldset disabled className="min-w-0 space-y-6 border-0 p-0 opacity-70">{children}</fieldset></div>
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
  const cm = marketForCurrency(account?.currency)
  if (!account) return <div className={card}><h2 className="text-2xl font-semibold">Open your account</h2><Link href="/apply" className={`${primary} mt-5`}>Start your application</Link></div>
  const active = account.status === 'active', opened = active || account.status === 'approved'
  const pick = async (number: string) => { setCurrent(number); setPage(1); setFilters(noFilters); setView('Transactions') }
  const refresh = async (open?: string) => { if (open) await pick(open); else await load(); void loadUnread() }
  return <div className="space-y-6">
    {!data.live && <Banner>Money services are not on yet.</Banner>}
    {data.accounts.length > 1 && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choose an account">{data.accounts.map(a => <button key={a.accountNumber} aria-pressed={a.accountNumber === account.accountNumber} onClick={() => void pick(a.accountNumber)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${a.accountNumber === account.accountNumber ? 'bg-[#0B1F3A] text-white' : 'border border-[var(--line)] bg-[var(--surface)]'}`}>{accountName(a)} · {formatMoney(a.balance, a.currency)}</button>)}</div>}
    <div className="rounded-2xl bg-[#0B1F3A] p-7 text-white">
      <p className="text-xs font-semibold tracking-[2px] text-[#6ce0b9]">MANSHYA {account.type.toUpperCase()} ACCOUNT · {account.currency}{account.nickname ? ` · ${account.nickname.toUpperCase()}` : ''}</p>
      <p className="mt-4 text-sm text-[#c3d2de]">Available balance</p>
      <p className="mt-1 text-[40px] leading-tight font-semibold tracking-[-1px]" aria-live="polite">{formatMoney(active || account.balance ? account.balance - (account.held ?? 0) : 0, account.currency)}</p>
      {(account.held ?? 0) > 0 && <p className="mt-1 text-sm text-[#c3d2de]">{formatMoney(account.held ?? 0, account.currency)} reserved · Balance {formatMoney(account.balance, account.currency)}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm"><span>Account number <b className="font-mono tracking-wide">{account.accountNumber}</b></span><span className="rounded-full border border-[#40566c] px-3 py-1 text-xs">{statusText[account.status] ?? account.status}</span>
        <button type="button" className="min-h-11 underline" onClick={() => void navigator.clipboard?.writeText(account.accountNumber)}>Copy number</button></div>
    </div>
    {account.status === 'pending-approval' && <Banner>Awaiting approval.</Banner>}
    {data.commitment && (account.status === 'approved' || data.commitment.paidAt) && (data.live ? !!data.commitment.paidAt : true) && <CommitmentPanel c={data.commitment} accountNumber={account.accountNumber} onDone={refresh} />}
    {account.status === 'approved' && data.live && <div className={card}><h2 className="text-2xl font-semibold">First deposit</h2>
      <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Payment reference: <b className="text-[var(--text)]">{account.accountNumber}</b></p>
      <p className="mt-3 text-sm leading-6">{data.depositInstructions ?? `Call ${cm.phone} for deposit details.`}</p></div>}
    {(account.restrictions?.noDebits || account.restrictions?.noCredits) && <Banner tone="error">{restrictionText(account.restrictions)} Call {cm.phone} for help.</Banner>}
    {['frozen', 'closed', 'declined'].includes(account.status) && <Banner tone="error">This account is {account.status}. Call {cm.phone} for help.</Banner>}
    {opened && <>
      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}><div><h2 className="text-xl font-semibold">Manshya app</h2></div><Link href="/app" className={primary} aria-label="Open the Manshya app">Open</Link></div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Account actions">{tabs.map(x => <button key={x} role="tab" aria-selected={view === x} onClick={() => setView(x)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${view === x ? 'bg-[#14C38E] text-[#0B1F3A]' : 'border border-[var(--line)] bg-[var(--surface)]'}`}>{x}{x === 'Notifications' && unread > 0 ? <span className="ml-2 rounded-full bg-[#0B1F3A] px-2 py-0.5 text-xs text-white" aria-label={`${unread} unread`}>{unread}</span> : null}</button>)}</div>
      {view === 'Transactions' && <Transactions data={data} filters={filters} setFilters={f => { setFilters(f); setPage(1) }} page={page} setPage={setPage} />}
      {view === 'Receive money' && <Locked locked={!data.live}><div className={card}><h2 className="text-2xl font-semibold">Receive money</h2>
        <dl className="mt-5 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><Row label="Bank">Manshya Bank Ltd</Row><Row label="Account number"><span className="font-mono">{account.accountNumber}</span></Row><Row label="Account type">{account.type}</Row><Row label="Currency">{account.currency === 'ZAR' ? 'South African rand (ZAR)' : 'Zambian kwacha (ZMW)'}</Row></dl>
        <p className="mt-4 text-sm leading-6 text-[var(--muted)]">To add money from another bank or mobile money, pay using your account number as the reference. {data.depositInstructions ?? `Call ${cm.phone} for our deposit details.`} Deposits show here once we confirm them.</p></div></Locked>}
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
      <div><label htmlFor="f-type" className="sr-only">Type</label><select id="f-type" className="field" value={draft.type} onChange={e => set('type')(e.target.value)}><option value="">All types</option>{Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <Field id="f-q" label="Search" value={draft.q} onChange={set('q')} maxLength={60} />
      <Field id="f-from" type="date" label="From" value={draft.from} onChange={set('from')} />
      <Field id="f-to" type="date" label="To" value={draft.to} onChange={set('to')} />
      <Field id="f-min" label="Min in K" value={draft.min} onChange={set('min')} inputMode="decimal" />
      <Field id="f-max" label="Max in K" value={draft.max} onChange={set('max')} inputMode="decimal" />
      <div className="flex gap-2 sm:col-span-3 lg:col-span-6"><button className={secondary}>Apply filters</button>{filtered && <button type="button" className={secondary} onClick={() => { setDraft(noFilters); setFilters(noFilters) }}>Clear</button>}</div>
    </form>
    {!filtered && page === 1 && !!data.pending?.length && <div className="mt-5"><h3 className="text-xs font-semibold tracking-[2px] text-[#8a6512]">PENDING · RESERVED FROM YOUR BALANCE</h3>
      <ul className="mt-2 divide-y divide-[var(--line)] rounded-xl border border-dashed border-[#c99a2e] px-4">{data.pending.map(p => <li key={p.reference} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><p className="font-medium">{p.label}</p><p className="text-xs text-[var(--muted)]">{p.reference} · {when(p.createdAt)} · pending</p></div><p className="font-semibold">−{formatMoney(p.amount, data.account?.currency)}</p></li>)}</ul></div>}
    {!data.transactions.length ? <p className="mt-6 text-sm text-[var(--muted)]">{filtered ? 'No transactions match these filters.' : 'No transactions yet.'}</p> : <ul className="mt-4 divide-y divide-[var(--line)]">{data.transactions.map(t => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="font-medium break-words">{t.narrative}</p><p className="text-xs text-[var(--muted)]">{labels[t.type] ?? t.type} · {t.reference} · {when(t.createdAt)}{t.counterpartyName ? ` · ${t.counterpartyName}` : ''}</p></div><div className="text-end"><p className={`font-semibold ${t.direction === 'credit' ? 'text-[var(--green)]' : ''}`}>{t.direction === 'credit' ? '+' : '−'}{formatMoney(t.amount, data.account?.currency)}</p><p className="text-xs text-[var(--muted)]">Balance {formatMoney(t.balanceAfter, data.account?.currency)}</p>{onProof && t.direction === 'debit' && ['transfer-out', 'own-transfer-out', 'payment', 'withdrawal', 'loan-repayment'].includes(t.type) && <button type="button" className="mt-1 text-xs font-semibold text-[var(--accent-ink,#0B1F3A)] underline" onClick={() => onProof(t.reference)}>Proof of payment</button>}</div></li>)}</ul>}
    {data.totalPages > 1 && <div className="mt-5 flex items-center justify-between"><button className={secondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>← Newer</button><span className="text-sm text-[var(--muted)]">Page {page} of {data.totalPages}</span><button className={secondary} disabled={page >= data.totalPages} onClick={() => setPage(page + 1)}>Older →</button></div>}
  </div>
}

export function Statements({ account }: { account: Account }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const href = `/banking/statement?${new URLSearchParams({ account: account.accountNumber, ...(from ? { from } : {}), ...(to ? { to } : {}) })}`
  return <div className={`${card} space-y-4`}><h2 className="text-2xl font-semibold">Statements</h2><p className="text-sm leading-6 text-[var(--muted)]">Download your transactions for account {account.accountNumber} as a spreadsheet (CSV), or open a printable statement with opening and closing balances and save it as a PDF. Leave the dates empty for everything.</p>
    <div className="flex flex-wrap items-end gap-4"><Field id="s-from" type="date" label="From" value={from} onChange={setFrom} /><Field id="s-to" type="date" label="To" value={to} onChange={setTo} /><a href={href} download className={primary}>Download CSV</a><a href={`${href}&format=print`} target="_blank" rel="noopener" className={secondary}>Printable statement (PDF)</a></div></div>
}
