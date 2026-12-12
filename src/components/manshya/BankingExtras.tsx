'use client'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { formatMoney } from '@/lib/money'
import { api, ApiError, Banner, card, Field, PasswordField, primary, secondary, when, Row } from './banking-ui'

export type AccountLite = { accountNumber: string; type: string; nickname: string | null; status: string; balance: number; held?: number; savingsTarget: number | null; targetDate: string | null; lockedUntil?: string | null }
export type Beneficiary = { id: number; name: string; kind: 'manshya' | 'bank-account' | 'mobile-money'; accountNumber: string | null; holderName: string | null; details: string | null }
const kindLabel = { manshya: 'Manshya account', 'bank-account': 'Bank account', 'mobile-money': 'Mobile money' }
const msg = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.'
const errs = (e: unknown) => e instanceof ApiError ? e.errors : {}
const accountName = (a: AccountLite) => a.nickname || (a.type === 'Savings' ? 'Savings plan' : `${a.type} account`)

export function useLoad<T>(operation: string) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState('')
  const reload = useCallback(async () => { try { setData(await api<T>(operation)); setError('') } catch (e) { setError(msg(e)) } }, [operation])
  useEffect(() => { void reload() }, [reload])
  return { data, error, reload }
}

export function Savings({ accounts, onDone }: { accounts: AccountLite[]; onDone: (open?: string) => Promise<void> }) {
  const [nickname, setNickname] = useState(''), [target, setTarget] = useState(''), [date, setDate] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  const savings = accounts.filter(a => a.type === 'Savings')
  async function open(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setFe({}); setDone('')
    try { const r = await api<{ accountNumber: string }>('open-savings', { nickname, target, targetDate: date }); setDone(`Savings account ${r.accountNumber} is open.`); setNickname(''); setTarget(''); setDate(''); await onDone() } catch (er) { setError(msg(er)); setFe(errs(er)) } finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <div className={card}><h2 className="text-2xl font-semibold">Savings accounts</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Set money aside in named pots with an optional goal. Move money in and out of savings from Send money, between your own accounts, instantly and free.</p>
      {!savings.length ? <p className="mt-5 text-sm text-[var(--muted)]">You have no savings accounts yet.</p> : <ul className="mt-5 grid gap-4 sm:grid-cols-2">{savings.map(a => <SavingsCard key={a.accountNumber} account={a} onDone={onDone} />)}</ul>}</div>
    <form onSubmit={open} noValidate className={`${card} space-y-5`}><h3 className="text-lg font-semibold">Open a savings account</h3>
      {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
      <div className="grid gap-5 sm:grid-cols-3"><Field id="sv-name" label="Name" value={nickname} onChange={setNickname} error={fe.nickname} maxLength={60} placeholder="For example, School fees" /><Field id="sv-target" label={<>Goal (K) <span className="text-[var(--muted)]">(optional)</span></>} value={target} onChange={setTarget} error={fe.target} inputMode="decimal" /><Field id="sv-date" type="date" label={<>Target date <span className="text-[var(--muted)]">(optional)</span></>} value={date} onChange={setDate} /></div>
      <button className={primary} disabled={busy || nickname.trim().length < 2}>{busy ? 'Opening…' : 'Open savings account'}</button></form></div>
}
function SavingsCard({ account, onDone }: { account: AccountLite; onDone: (open?: string) => Promise<void> }) {
  const [edit, setEdit] = useState(false), [nickname, setNickname] = useState(account.nickname ?? ''), [target, setTarget] = useState(account.savingsTarget ? String(account.savingsTarget / 100) : ''), [date, setDate] = useState(account.targetDate?.slice(0, 10) ?? ''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const pct = account.savingsTarget ? Math.min(100, Math.round(account.balance / account.savingsTarget * 100)) : null
  async function save(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await api('savings-update', { accountNumber: account.accountNumber, nickname, target, targetDate: date }); setEdit(false); await onDone() } catch (er) { setError(msg(er)) } finally { setBusy(false) } }
  return <li className="rounded-xl border border-[var(--line)] p-5"><p className="font-semibold">{accountName(account)}</p><p className="font-mono text-xs text-[var(--muted)]">{account.accountNumber}</p><p className="mt-3 text-2xl font-semibold">{formatMoney(account.balance)}</p>
    {pct !== null && <><div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--soft)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to goal"><div className="h-full bg-[#14C38E]" style={{ width: `${pct}%` }} /></div><p className="mt-1 text-xs text-[var(--muted)]">{pct}% of {formatMoney(account.savingsTarget!)}{account.targetDate ? ` by ${new Date(account.targetDate).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric' })}` : ''}</p></>}
    <div className="mt-4 flex gap-2"><button type="button" className={secondary} onClick={() => void onDone(account.accountNumber)}>View</button><button type="button" className={secondary} onClick={() => setEdit(!edit)}>{edit ? 'Cancel' : 'Edit goal'}</button></div>
    <LockForm account={account} onDone={onDone} />
    {edit && <form onSubmit={save} noValidate className="mt-4 space-y-3">{error && <Banner tone="error">{error}</Banner>}<Field id={`n-${account.accountNumber}`} label="Name" value={nickname} onChange={setNickname} maxLength={60} /><Field id={`t-${account.accountNumber}`} label="Goal (K)" value={target} onChange={setTarget} inputMode="decimal" /><Field id={`d-${account.accountNumber}`} type="date" label="Target date" value={date} onChange={setDate} /><button className={primary} disabled={busy}>Save</button></form>}</li>
}

export function Beneficiaries({ onChanged }: { onChanged?: () => void }) {
  const { data, error, reload } = useLoad<{ beneficiaries: Beneficiary[] }>('beneficiaries')
  const [editing, setEditing] = useState<Beneficiary | null>(null), [kind, setKind] = useState<Beneficiary['kind']>('manshya'), [name, setName] = useState(''), [value, setValue] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  function start(b: Beneficiary | null) { setEditing(b); setKind(b?.kind ?? 'manshya'); setName(b?.name ?? ''); setValue(b ? (b.accountNumber ?? b.details ?? '') : ''); setErr(''); setFe({}); setDone('') }
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({}); setDone('')
    try { await api('beneficiary-save', { id: editing?.id, kind, name, ...(kind === 'manshya' ? { accountNumber: value } : { details: value }) }); setDone('Beneficiary saved.'); start(null); await reload(); onChanged?.() } catch (er) { setErr(msg(er)); setFe(errs(er)) } finally { setBusy(false) }
  }
  async function remove(b: Beneficiary) { if (!window.confirm(`Remove ${b.name}?`)) return; try { await api('beneficiary-delete', { id: b.id }); await reload(); onChanged?.() } catch (er) { setErr(msg(er)) } }
  return <div className="space-y-6">
    <div className={card}><h2 className="text-2xl font-semibold">Beneficiaries</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Save the people and businesses you pay often. Manshya accounts are paid instantly. Other banks and mobile money numbers are paid out by our staff as a withdrawal request.</p>
      {error && <div className="mt-4"><Banner tone="error">{error}</Banner></div>}
      {data && !data.beneficiaries.length && <p className="mt-5 text-sm text-[var(--muted)]">No beneficiaries saved yet.</p>}
      {!!data?.beneficiaries.length && <ul className="mt-4 divide-y divide-[var(--line)]">{data.beneficiaries.map(b => <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="font-medium break-words">{b.name}</p><p className="text-xs text-[var(--muted)]">{kindLabel[b.kind]} · <span className="font-mono">{b.accountNumber ?? b.details}</span>{b.holderName ? ` · ${b.holderName}` : ''}</p></div><div className="flex gap-2"><button className={secondary} onClick={() => start(b)}>Edit</button><button className={secondary} onClick={() => void remove(b)}>Remove</button></div></li>)}</ul>}</div>
    <form onSubmit={save} noValidate className={`${card} space-y-5`}><h3 className="text-lg font-semibold">{editing ? `Edit ${editing.name}` : 'Add a beneficiary'}</h3>
      {done && <Banner tone="ok">{done}</Banner>}{err && <Banner tone="error">{err}</Banner>}
      <div className="grid gap-5 sm:grid-cols-2"><div><label htmlFor="b-kind" className="text-sm font-medium">Pay to</label><select id="b-kind" className="field mt-2" value={kind} onChange={e => { setKind(e.target.value as Beneficiary['kind']); setValue('') }}><option value="manshya">Manshya account</option><option value="bank-account">Account at another bank</option><option value="mobile-money">Mobile money number</option></select></div>
        <Field id="b-name" label="Name" value={name} onChange={setName} error={fe.name} maxLength={80} /></div>
      <Field id="b-value" label={kind === 'manshya' ? 'Account number' : kind === 'mobile-money' ? 'Mobile money number' : 'Bank name, account name and account number'} value={value} onChange={v => setValue(kind === 'manshya' ? v.replace(/\D/g, '') : v)} error={fe.accountNumber || fe.details} inputMode={kind === 'manshya' ? 'numeric' : 'text'} maxLength={kind === 'manshya' ? 12 : 200} />
      <div className="flex gap-3"><button className={primary} disabled={busy || !name || !value}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add beneficiary'}</button>{editing && <button type="button" className={secondary} onClick={() => start(null)}>Cancel</button>}</div></form></div>
}

const categories: Record<string, string> = { electricity: 'Electricity', water: 'Water and municipal', internet: 'Internet, airtime and subscriptions', 'school-fees': 'School fees', retail: 'Retail payment', other: 'Other' }
const suggestions: Record<string, string> = { electricity: 'ZESCO', water: 'Lusaka Water', internet: 'MTN Zambia', 'school-fees': '', retail: '', other: '' }
const billStatus: Record<string, string> = { pending: 'Waiting for us to pay', paid: 'Paid', rejected: 'Rejected', refunded: 'Refunded' }
export function Bills({ account, onDone }: { account: AccountLite; onDone: () => Promise<void> }) {
  const { data, reload } = useLoad<{ payments: { id: number; reference: string; category: string; biller: string; customerReference: string; amount: number; status: string; staffNote: string | null; createdAt: string }[] }>('bills')
  const [category, setCategory] = useState('electricity'), [biller, setBiller] = useState('ZESCO'), [customerReference, setRef] = useState(''), [amount, setAmount] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function pay(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setFe({}); setDone('')
    try { const r = await api<{ message: string }>('bill-pay', { category, biller, customerReference, amount, password, accountNumber: account.accountNumber }); setDone(r.message); setRef(''); setAmount(''); setPassword(''); await reload(); await onDone() } catch (er) { setError(msg(er)); setFe(errs(er)) } finally { setBusy(false) }
  }
  return <div className="space-y-6"><form onSubmit={pay} noValidate className={`${card} space-y-5`}><h2 className="text-2xl font-semibold">Pay a bill</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">Tell us who to pay. Our team pays the biller and your balance is reduced when the payment is made. If we cannot pay it, nothing is taken.</p>
    {done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2"><div><label htmlFor="bp-cat" className="text-sm font-medium">Category</label><select id="bp-cat" className="field mt-2" value={category} onChange={e => { setCategory(e.target.value); setBiller(suggestions[e.target.value] ?? '') }}>{Object.entries(categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <Field id="bp-biller" label="Who are you paying?" value={biller} onChange={setBiller} error={fe.biller} maxLength={100} /></div>
    <div className="grid gap-5 sm:grid-cols-2"><Field id="bp-ref" label="Meter, account or student number" value={customerReference} onChange={setRef} error={fe.customerReference} maxLength={80} /><Field id="bp-amount" label="Amount (K)" value={amount} onChange={setAmount} error={fe.amount} inputMode="decimal" /></div>
    <PasswordField id="bp-password" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !biller || !customerReference || !amount || !password}>{busy ? 'Sending…' : 'Pay bill'}</button></form>
    {!!data?.payments.length && <div className={card}><h3 className="text-lg font-semibold">Your bill payments</h3><ul className="mt-3 divide-y divide-[var(--line)]">{data.payments.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{p.reference} · {p.biller} ({p.customerReference}) · {formatMoney(p.amount)} · {when(p.createdAt)}</span><span className="font-medium">{billStatus[p.status] ?? p.status}{p.staffNote ? ` — ${p.staffNote}` : ''}</span></li>)}</ul></div>}</div>
}

type Card = { network?: string; id: number; reference: string; status: string; last4: string | null; expiry: string | null; onlineEnabled: boolean; internationalEnabled: boolean; contactlessEnabled: boolean; dailyLimit: number | null; deliveryNote: string | null; accountNumber: string | null }
const cardStatus: Record<string, string> = { requested: 'Requested. We are preparing it', issued: 'Ready. Activate it below', active: 'Active', blocked: 'Blocked', lost: 'Reported lost or stolen', cancelled: 'Cancelled' }
export function Cards({ account }: { account: AccountLite }) {
  const { data, error, reload } = useLoad<{ cards: Card[]; programmeConnected: boolean }>('cards')
  const [network, setNetwork] = useState<'visa' | 'mastercard'>('visa')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(''), [last4, setLast4] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [password, setPassword] = useState(''), [limit, setLimit] = useState('')
  async function run(body: object, ok: string) { setBusy(true); setErr(''); setFe({}); setDone(''); try { await api('card-action', body); setDone(ok); await reload() } catch (e) { setErr(msg(e)); setFe(errs(e)) } finally { setBusy(false) } }
  async function request() { setBusy(true); setErr(''); setDone(''); try { await api('card-request', { accountNumber: account.accountNumber, network }); setDone('Card requested. We will tell you here and by email when it is ready.'); await reload() } catch (e) { setErr(msg(e)) } finally { setBusy(false) } }
  const hasOpen = data?.cards.some(c => ['requested', 'issued', 'active', 'blocked'].includes(c.status))
  return <div className="space-y-6"><div className={card}><h2 className="text-2xl font-semibold">Debit card</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Request a debit card for your everyday account, block it at once if you lose it, and control online and international use. Cards are prepared and issued by our team.</p>
    {(error || err) && <div className="mt-4"><Banner tone="error">{error || err}</Banner></div>}{done && <div className="mt-4"><Banner tone="ok">{done}</Banner></div>}
    {account.type === 'Savings' && <p className="mt-4 text-sm text-[var(--muted)]">Switch to your everyday account to request a card.</p>}
    {account.type !== 'Savings' && data && !hasOpen && <div className="mt-5 space-y-4"><fieldset><legend className="text-sm font-medium">Card network</legend><div className="mt-2 flex flex-wrap gap-3">{(['visa', 'mastercard'] as const).map(n => <label key={n} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-semibold ${network === n ? 'border-[#14C38E] bg-[var(--mint)]' : 'border-[var(--line)]'}`}><input type="radio" name="network" value={n} checked={network === n} onChange={() => setNetwork(n)} />{n === 'visa' ? 'Visa' : 'Mastercard'}</label>)}</div></fieldset>
      <button className={primary} disabled={busy} onClick={request}>{busy ? 'Requesting…' : `Request a ${network === 'visa' ? 'Visa' : 'Mastercard'} debit card`}</button>
      {!data.programmeConnected && <p className="text-xs leading-5 text-[var(--muted)]">Cards are produced by our card partner. Your request is recorded, and our team arranges your card with our card partner. We will tell you when it is ready.</p>}</div>}</div>
    {data?.cards.map(c => <div key={c.id} className={`${card} space-y-4`}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-lg">{c.last4 ? `•••• •••• •••• ${c.last4}` : c.reference}</p><p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{c.network === 'mastercard' ? 'Mastercard' : 'Visa'} debit</p><p className="text-sm text-[var(--muted)]">{cardStatus[c.status] ?? c.status}{c.expiry ? ` · expires ${c.expiry}` : ''}</p></div><span className="rounded-full border border-[var(--line)] px-3 py-1 text-xs">{c.reference}</span></div>
      {c.deliveryNote && <Banner>{c.deliveryNote}</Banner>}
      {c.status === 'issued' && <div className="flex flex-wrap items-end gap-3"><Field id={`l4-${c.id}`} label="Last 4 digits of the card" value={last4} onChange={v => setLast4(v.replace(/\D/g, ''))} error={fe.last4} inputMode="numeric" maxLength={4} /><button className={primary} disabled={busy || last4.length !== 4} onClick={() => void run({ id: c.id, action: 'activate', last4 }, 'Card activated.')}>Activate card</button></div>}
      {c.status === 'active' && <><div className="flex flex-wrap gap-6 text-sm">{([['contactlessEnabled', 'Tap to pay'], ['onlineEnabled', 'Online payments'], ['internationalEnabled', 'International use']] as const).map(([k, label]) => <label key={k} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={c[k]} onChange={e => void run({ id: c.id, action: 'settings', [k]: e.target.checked }, 'Settings saved.')} /> {label}</label>)}</div>
        <div className="flex flex-wrap items-end gap-3"><Field id={`lim-${c.id}`} label={c.dailyLimit ? `Daily card limit (now ${formatMoney(c.dailyLimit)})` : 'Daily card limit (K)'} value={limit} onChange={setLimit} error={fe.dailyLimit} inputMode="decimal" placeholder="For example 500" /><button className={secondary} disabled={busy || !limit} onClick={() => void run({ id: c.id, action: 'settings', dailyLimit: limit }, 'Card limit saved.').then(() => setLimit(''))}>Set limit</button>{!!c.dailyLimit && <button className={secondary} disabled={busy} onClick={() => void run({ id: c.id, action: 'settings', dailyLimit: '' }, 'Card limit removed.')}>Remove limit</button>}</div>
        <p className="text-xs leading-5 text-[var(--muted)]">Tap to pay, online, international and limit settings are saved to your card and applied by our card partner once your card programme is live.</p>
        <div className="flex flex-wrap gap-3"><button className={secondary} disabled={busy} onClick={() => void run({ id: c.id, action: 'block' }, 'Card blocked.')}>Block card</button><button className={secondary} disabled={busy} onClick={() => { if (window.confirm('Report this card lost or stolen? It will be blocked permanently.')) void run({ id: c.id, action: 'lost' }, 'Card blocked permanently. You can request a new one.') }}>Lost or stolen</button></div></>}
      {c.status === 'blocked' && <div className="space-y-3"><PasswordField id={`cp-${c.id}`} value={password} onChange={setPassword} error={fe.password} /><div className="flex flex-wrap gap-3"><button className={primary} disabled={busy || !password} onClick={() => void run({ id: c.id, action: 'unblock', password }, 'Card unblocked.')}>Unblock card</button><button className={secondary} disabled={busy} onClick={() => { if (window.confirm('Report this card lost or stolen? It will be blocked permanently.')) void run({ id: c.id, action: 'lost' }, 'Card blocked permanently.') }}>Lost or stolen</button></div></div>}</div>)}</div>
}

type Note = { id: number; title: string; body: string; kind: string; createdAt: string; read: boolean }
export function Notifications({ onRead }: { onRead: () => void }) {
  const { data, error, reload } = useLoad<{ unread: number; notifications: Note[] }>('notifications')
  async function markRead(ids?: number[]) { try { await api('notifications-read', ids ? { ids } : {}); await reload(); onRead() } catch { /* shown on next refresh */ } }
  return <div className={card}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-semibold">Notifications</h2>{!!data?.unread && <button className={secondary} onClick={() => void markRead()}>Mark all as read</button>}</div>
    {error && <div className="mt-4"><Banner tone="error">{error}</Banner></div>}{data && !data.notifications.length && <p className="mt-5 text-sm text-[var(--muted)]">Nothing here yet. Alerts about your money, card and security appear here.</p>}
    {!!data?.notifications.length && <ul className="mt-4 divide-y divide-[var(--line)]">{data.notifications.map(n => <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 py-4"><div className="min-w-0"><p className={`break-words ${n.read ? '' : 'font-semibold'}`}>{!n.read && <span aria-label="Unread" className="mr-2 inline-block h-2 w-2 rounded-full bg-[#14C38E]" />}{n.title}</p><p className="mt-1 text-sm leading-6 text-[var(--muted)] break-words">{n.body}</p><p className="mt-1 text-xs text-[var(--muted)]">{when(n.createdAt)}</p></div>{!n.read && <button className="min-h-11 text-sm underline" onClick={() => void markRead([n.id])}>Mark read</button>}</li>)}</ul>}</div>
}

type Profile = { name: string; email: string; phone: string | null; address: string; city: string; province: string; emailAlerts: boolean; marketingConsent: boolean; lowBalanceThreshold: number }
export function Settings() {
  const { data, error, reload } = useLoad<{ profile: Profile }>('profile-info')
  if (error) return <Banner tone="error">{error}</Banner>
  if (!data) return <div role="status" className={card}>Loading your settings…</div>
  return <div className="space-y-6"><Address p={data.profile} onSaved={reload} /><ContactChange kind="email" current={data.profile.email} onSaved={reload} /><ContactChange kind="phone" current={data.profile.phone ?? 'Not set'} onSaved={reload} /><Alerts p={data.profile} onSaved={reload} /></div>
}
function Address({ p, onSaved }: { p: Profile; onSaved: () => Promise<void> }) {
  const [address, setAddress] = useState(p.address), [city, setCity] = useState(p.city), [province, setProvince] = useState(p.province), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function save(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); setFe({}); setDone(''); try { await api('address-save', { address, city, province, password }); setDone('Address updated.'); setPassword(''); await onSaved() } catch (er) { setError(msg(er)); setFe(errs(er)) } finally { setBusy(false) } }
  return <form onSubmit={save} noValidate className={`${card} space-y-5`}><h2 className="text-2xl font-semibold">Contact address</h2>{done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <Field id="ad-address" label="Residential address" value={address} onChange={setAddress} error={fe.address} maxLength={200} autoComplete="street-address" /><div className="grid gap-5 sm:grid-cols-2"><Field id="ad-city" label="Town or city" value={city} onChange={setCity} error={fe.city} maxLength={100} /><Field id="ad-province" label="Province" value={province} onChange={setProvince} error={fe.province} maxLength={100} /></div>
    <PasswordField id="ad-password" value={password} onChange={setPassword} error={fe.password} /><button className={primary} disabled={busy || !password}>{busy ? 'Saving…' : 'Save address'}</button></form>
}
function ContactChange({ kind, current, onSaved }: { kind: 'email' | 'phone'; current: string; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('')
  const label = kind === 'email' ? 'email address' : 'mobile number'
  async function send(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); setDone(''); try { const r = await api('contact-change-send', { kind, value, password }); if (r.applied) { setDone(`Your ${label} was changed.`); setValue(''); setPassword(''); await onSaved() } else setSent(true) } catch (er) { setError(msg(er)) } finally { setBusy(false) } }
  async function verify(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await api('contact-change-verify', { kind, value, code }); setDone(`Your ${label} was changed.`); setSent(false); setValue(''); setCode(''); setPassword(''); await onSaved() } catch (er) { setError(msg(er)) } finally { setBusy(false) } }
  return <div className={`${card} space-y-5`}><h2 className="text-2xl font-semibold">Change {label}</h2><p className="text-sm text-[var(--muted)]">Current: <b className="text-[var(--text)]">{current}</b>. We send a 6-digit code to the new {label} to confirm it.</p>{done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    {!sent ? <form onSubmit={send} noValidate className="space-y-4"><Field id={`cc-${kind}`} label={`New ${label}`} type={kind === 'email' ? 'email' : 'tel'} value={value} onChange={setValue} placeholder={kind === 'phone' ? '+260 97 123 4567' : undefined} autoComplete={kind === 'email' ? 'email' : 'tel'} /><PasswordField id={`cc-pw-${kind}`} value={password} onChange={setPassword} /><button className={primary} disabled={busy || !value || !password}>{busy ? 'Sending…' : 'Send code'}</button></form>
      : <form onSubmit={verify} noValidate className="space-y-4"><Field id={`cc-code-${kind}`} label={`Code sent to ${value}`} value={code} onChange={v => setCode(v.replace(/\D/g, ''))} inputMode="numeric" maxLength={6} autoComplete="one-time-code" /><div className="flex gap-3"><button className={primary} disabled={busy || code.length !== 6}>{busy ? 'Checking…' : `Confirm new ${label}`}</button><button type="button" className={secondary} onClick={() => { setSent(false); setError('') }}>Back</button></div></form>}</div>
}
function Alerts({ p, onSaved }: { p: Profile; onSaved: () => Promise<void> }) {
  const [emailAlerts, setEmailAlerts] = useState(p.emailAlerts), [marketing, setMarketing] = useState(p.marketingConsent), [threshold, setThreshold] = useState(p.lowBalanceThreshold ? String(p.lowBalanceThreshold / 100) : ''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('')
  async function save(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); setDone(''); try { await api('prefs-save', { emailAlerts, marketingConsent: marketing, lowBalanceThreshold: threshold }); setDone('Preferences saved.'); await onSaved() } catch (er) { setError(msg(er)) } finally { setBusy(false) } }
  return <form onSubmit={save} noValidate className={`${card} space-y-5`}><h2 className="text-2xl font-semibold">Alerts</h2><p className="text-sm leading-6 text-[var(--muted)]">Every alert appears in Notifications. Security alerts, such as password, card and contact changes, are always emailed.</p>{done && <Banner tone="ok">{done}</Banner>}{error && <Banner tone="error">{error}</Banner>}
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={emailAlerts} onChange={e => setEmailAlerts(e.target.checked)} /> Email me about money in, money out and low balance</label>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={marketing} onChange={e => setMarketing(e.target.checked)} /> Email me about new Manshya products</label>
    <Field id="al-threshold" label="Low balance alert below (K)" value={threshold} onChange={setThreshold} inputMode="decimal" hint="Leave empty for no low balance alert." /><button className={primary} disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button><Row label="Mobile text alerts">Not available yet</Row></form>
}

export function ForgotPassword({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [next, setNext] = useState(''), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('')
  async function send(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await api('reset-request', { email }); setSent(true) } catch (er) { setError(msg(er)) } finally { setBusy(false) } }
  async function reset(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); try { await api('reset-confirm', { email, code, newPassword: next }); setDone('Your password was changed. You can log in now.') } catch (er) { setError(msg(er)) } finally { setBusy(false) } }
  if (done) return <div className="mt-7 space-y-4"><Banner tone="ok">{done}</Banner><button className={primary} onClick={onBack}>Back to log in</button></div>
  return <div className="mt-7 space-y-4"><h2 className="text-2xl font-semibold">Reset your password</h2>{error && <Banner tone="error">{error}</Banner>}
    {!sent ? <form onSubmit={send} noValidate className="space-y-4"><p className="text-sm leading-6 text-[var(--muted)]">Enter your login email and we will send you a 6-digit code.</p><Field id="fp-email" type="email" label="Email address" value={email} onChange={setEmail} autoComplete="email" /><div className="flex gap-3"><button className={primary} disabled={busy || !email}>{busy ? 'Sending…' : 'Send code'}</button><button type="button" className={secondary} onClick={onBack}>Back</button></div></form>
      : <form onSubmit={reset} noValidate className="space-y-4"><Banner>If an account exists for that email, a code is on its way. It is valid for a few minutes.</Banner><Field id="fp-code" label="6-digit code" value={code} onChange={v => setCode(v.replace(/\D/g, ''))} inputMode="numeric" maxLength={6} autoComplete="one-time-code" /><Field id="fp-new" type="password" label="New password" hint="Use 12–128 characters." value={next} onChange={setNext} autoComplete="new-password" /><div className="flex gap-3"><button className={primary} disabled={busy || code.length !== 6 || next.length < 12}>{busy ? 'Saving…' : 'Set new password'}</button><button type="button" className={secondary} onClick={() => setSent(false)}>Back</button></div></form>}</div>
}

type Schedule = { id: number; toAccountNumber: string; amount: number; narrative: string | null; frequency: string; nextRunAt: string; endsAt: string | null; status: string; lastRunAt: string | null; lastResult: string | null; fromAccountNumber: string | null }
const freq: Record<string, string> = { once: 'One time', weekly: 'Every week', monthly: 'Every month' }
export function Scheduled({ account }: { account: AccountLite }) {
  const { data, error, reload } = useLoad<{ schedules: Schedule[] }>('schedules')
  const [to, setTo] = useState(''), [amount, setAmount] = useState(''), [frequency, setFrequency] = useState('monthly'), [startDate, setStart] = useState(''), [endDate, setEnd] = useState(''), [narrative, setNarr] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({}); setDone('')
    try {
      const r = await api<{ message: string }>('schedule-create', { fromAccountNumber: account.accountNumber, toAccountNumber: to, amount, frequency, startDate: new Date(startDate).toISOString(), endDate: endDate ? new Date(endDate).toISOString() : '', narrative, password })
      setDone(r.message); setTo(''); setAmount(''); setNarr(''); setPassword(''); await reload()
    } catch (er) { setErr(msg(er)); setFe(errs(er)) } finally { setBusy(false) }
  }
  async function cancel(id: number) { setErr(''); try { await api('schedule-cancel', { id }); await reload() } catch (er) { setErr(msg(er)) } }
  return <div className="space-y-6"><form onSubmit={create} noValidate className={`${card} space-y-5`}><h2 className="text-2xl font-semibold">Schedule a transfer</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">Send money from {accountName(account)} on a date you choose, once or on repeat. It goes through the same checks and limits as a normal transfer. If it cannot be sent, we tell you and stop after 3 tries.</p>
    {done && <Banner tone="ok">{done}</Banner>}{(err || error) && <Banner tone="error">{err || error}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2"><Field id="sc-to" label="To account number" value={to} onChange={setTo} error={fe.toAccountNumber} inputMode="numeric" maxLength={14} /><Field id="sc-amount" label="Amount (K)" value={amount} onChange={setAmount} error={fe.amount} inputMode="decimal" /></div>
    <div className="grid gap-5 sm:grid-cols-3"><div><label htmlFor="sc-freq" className="text-sm font-medium">How often</label><select id="sc-freq" className="field mt-2" value={frequency} onChange={e => setFrequency(e.target.value)}>{Object.entries(freq).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <Field id="sc-start" type="datetime-local" label="First payment" value={startDate} onChange={setStart} error={fe.startDate} /><Field id="sc-end" type="datetime-local" label="Stop after (optional)" value={endDate} onChange={setEnd} error={fe.endDate} /></div>
    <Field id="sc-narr" label="Reference (optional)" value={narrative} onChange={setNarr} maxLength={80} />
    <PasswordField id="sc-password" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !to || !amount || !startDate || !password}>{busy ? 'Saving…' : 'Schedule transfer'}</button></form>
    {!!data?.schedules.length && <div className={card}><h3 className="text-lg font-semibold">Your scheduled transfers</h3><ul className="mt-3 divide-y divide-[var(--line)]">{data.schedules.map(s => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span>{formatMoney(s.amount)} to {s.toAccountNumber} · {freq[s.frequency]}{s.status === 'active' ? ` · next ${when(s.nextRunAt)}` : ''}{s.lastResult && s.lastResult !== 'Sent' ? ` · last attempt: ${s.lastResult}` : ''}</span><span className="flex items-center gap-3"><span className="font-medium capitalize">{s.status}</span>{s.status === 'active' && <button type="button" className={secondary} onClick={() => cancel(s.id)}>Cancel</button>}</span></li>)}</ul></div>}</div>
}

function LockForm({ account, onDone }: { account: AccountLite; onDone: (open?: string) => Promise<void> }) {
  const [open, setOpen] = useState(false), [until, setUntil] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [fe, setFe] = useState<Record<string, string>>({})
  const locked = account.lockedUntil && new Date(account.lockedUntil) > new Date()
  async function lock(e: FormEvent) { e.preventDefault(); setBusy(true); setError(''); setFe({}); try { await api('savings-lock', { accountNumber: account.accountNumber, until, password }); setOpen(false); setPassword(''); await onDone() } catch (er) { setError(msg(er)); setFe(errs(er)) } finally { setBusy(false) } }
  return <div className="mt-4 border-t border-[var(--line)] pt-4 text-sm">
    {locked ? <p>Fixed deposit: locked until <strong>{new Date(account.lockedUntil!).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'long', year: 'numeric' })}</strong>.</p> : <p className="text-[var(--muted)]">Not locked. Money can be moved at any time.</p>}
    <button type="button" className={`${secondary} mt-3`} onClick={() => setOpen(!open)}>{open ? 'Cancel' : locked ? 'Extend the lock' : 'Lock as a fixed deposit'}</button>
    {open && <form onSubmit={lock} noValidate className="mt-4 space-y-3"><Banner tone="info">Money in this account cannot be moved out before the date you choose, not even by you. You can extend the date later but never shorten it. Ask Manshya for the interest terms before you lock; none is added automatically.</Banner>{error && <Banner tone="error">{error}</Banner>}
      <Field id={`l-${account.accountNumber}`} type="date" label="Locked until" value={until} onChange={setUntil} error={fe.until} /><PasswordField id={`lp-${account.accountNumber}`} value={password} onChange={setPassword} error={fe.password} /><button className={primary} disabled={busy || !until || !password}>{busy ? 'Locking…' : 'Lock now'}</button></form>}</div>
}

type Loan = { id: number; reference: string; amount: number; termMonths: number; purpose: string; status: string; staffNote: string | null; createdAt: string; interestRatePct?: number | null; monthlyInstalment?: number | null; totalRepayable?: number | null; outstanding?: number | null; disbursedAt?: string | null }
const loanStatus: Record<string, string> = { disbursed: 'Paid out', repaid: 'Fully repaid', submitted: 'Received', 'in-review': 'In review', approved: 'Approved', declined: 'Not approved' }
function RepayLoan({ loan, onDone }: { loan: Loan; onDone: () => Promise<void> }) {
  const [amount, setAmount] = useState(loan.monthlyInstalment ? String(Math.min(loan.monthlyInstalment, loan.outstanding ?? loan.monthlyInstalment) / 100) : ''), [password, setPassword] = useState('')
  const [key, setKey] = useState(() => crypto.randomUUID()), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function pay(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({}); setDone('')
    try { const r = await api<{ message: string }>('loan-repay', { reference: loan.reference, amount, password, idempotencyKey: key }); setDone(r.message); setPassword(''); setKey(crypto.randomUUID()); await onDone() }
    catch (e) { const x = e as Error & { errors?: Record<string, string> }; setErr(x.message); setFe(x.errors ?? {}) } finally { setBusy(false) }
  }
  return <div className={`${card} space-y-4`}><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">Loan {loan.reference}</h3><p className="text-sm text-[var(--muted)]">{formatMoney(loan.amount)} over {loan.termMonths} months at {loan.interestRatePct}% a year</p></div><div className="text-right"><div className="text-sm text-[var(--muted)]">You owe</div><div className="text-2xl font-semibold">{formatMoney(loan.outstanding ?? 0)}</div></div></div>
    <dl className="grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-[var(--muted)]">Monthly instalment</dt><dd className="font-medium">{formatMoney(loan.monthlyInstalment ?? 0)}</dd></div><div><dt className="text-[var(--muted)]">Total to repay</dt><dd className="font-medium">{formatMoney(loan.totalRepayable ?? 0)}</dd></div><div><dt className="text-[var(--muted)]">Paid out</dt><dd className="font-medium">{loan.disbursedAt ? when(loan.disbursedAt) : '—'}</dd></div></dl>
    {done && <Banner tone="ok">{done}</Banner>}{err && <Banner tone="error">{err}</Banner>}
    {!!loan.outstanding && <form onSubmit={pay} noValidate className="space-y-4 border-t border-[var(--line)] pt-4"><p className="text-sm text-[var(--muted)]">Repayments come out of your everyday account. You can pay more than the instalment.</p><Field id={`rp-${loan.id}`} label="Amount (K)" value={amount} onChange={setAmount} error={fe.amount} inputMode="decimal" /><PasswordField id={`rp-pw-${loan.id}`} value={password} onChange={setPassword} error={fe.password} /><button className={primary} disabled={busy || !amount || !password}>{busy ? 'Paying…' : 'Repay now'}</button></form>}
  </div>
}
export function Loans({ account }: { account: AccountLite }) {
  const { data, error, reload } = useLoad<{ loans: Loan[] }>('loans')
  const [f, setF] = useState({ amount: '', termMonths: '12', purpose: 'business', employment: '', monthlyIncome: '', details: '', password: '' }), set = (k: keyof typeof f) => (v: string) => setF(p => ({ ...p, [k]: v }))
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  async function apply(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({}); setDone('')
    try { const r = await api<{ message: string }>('loan-apply', { ...f, accountNumber: account.accountNumber }); setDone(r.message); setF(p => ({ ...p, amount: '', employment: '', monthlyIncome: '', details: '', password: '' })); await reload() } catch (er) { setErr(msg(er)); setFe(errs(er)) } finally { setBusy(false) }
  }
  const purposes = ['business', 'education', 'home', 'vehicle', 'emergency', 'other']
  return <div className="space-y-6">
    {data?.loans.filter(l => l.status === 'disbursed').map(l => <RepayLoan key={l.id} loan={l} onDone={reload} />)}<form onSubmit={apply} noValidate className={`${card} space-y-5`}><h2 className="text-2xl font-semibold">Apply for a loan</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">Tell us what you need. Our team reviews every application and may ask for documents. Applying does not guarantee approval. If we offer a loan, the interest, fees and repayments are shown in writing before you accept anything.</p>
    {done && <Banner tone="ok">{done}</Banner>}{(err || error) && <Banner tone="error">{err || error}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2"><Field id="ln-amount" label="Amount (K)" value={f.amount} onChange={set('amount')} error={fe.amount} inputMode="decimal" hint="K500 to K500,000" /><Field id="ln-term" label="Repay over (months)" value={f.termMonths} onChange={set('termMonths')} error={fe.termMonths} inputMode="numeric" hint="3 to 60" /></div>
    <div className="grid gap-5 sm:grid-cols-2"><div><label htmlFor="ln-purpose" className="text-sm font-medium">What is it for?</label><select id="ln-purpose" className="field mt-2" value={f.purpose} onChange={e => set('purpose')(e.target.value)}>{purposes.map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}</select></div><Field id="ln-income" label="Monthly income (K)" value={f.monthlyIncome} onChange={set('monthlyIncome')} error={fe.monthlyIncome} inputMode="decimal" /></div>
    <Field id="ln-emp" label="Employer or business, and your role" value={f.employment} onChange={set('employment')} error={fe.employment} maxLength={120} />
    <div><label htmlFor="ln-details" className="text-sm font-medium">Anything else we should know (optional)</label><textarea id="ln-details" className="field mt-2 min-h-24" maxLength={1000} value={f.details} onChange={e => set('details')(e.target.value)} /></div>
    <PasswordField id="ln-password" value={f.password} onChange={set('password')} error={fe.password} />
    <button className={primary} disabled={busy || !f.amount || !f.employment || !f.monthlyIncome || !f.password}>{busy ? 'Sending…' : 'Send application'}</button></form>
    {!!data?.loans.length && <div className={card}><h3 className="text-lg font-semibold">Your applications</h3><ul className="mt-3 divide-y divide-[var(--line)]">{data.loans.map(l => <li key={l.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{l.reference} · {formatMoney(l.amount)} over {l.termMonths} months · {when(l.createdAt)}</span><span className="font-medium">{loanStatus[l.status] ?? l.status}{l.staffNote ? ` — ${l.staffNote}` : ''}</span></li>)}</ul></div>}</div>
}
