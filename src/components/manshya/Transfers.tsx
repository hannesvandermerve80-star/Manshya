'use client'
import { useMemo, useState, type FormEvent } from 'react'
import { api, ApiError, Banner, card, Field, PasswordField, primary, secondary } from './banking-ui'
import { formatMoney } from '@/lib/money'
import { banksIn, countries, countryName, type CountryCode } from '@/lib/banks'
import { useLoad } from './BankingExtras'

export type SavedBeneficiary = {
  id: number; name: string; nickname: string | null; kind: 'manshya' | 'bank-account' | 'mobile-money'
  accountNumber: string | null; holderName: string | null; details: string | null
  country: CountryCode | null; bankCode: string | null; bankName: string | null; bankAccountNumber: string | null; createdAt: string
}
type OwnAccount = { accountNumber: string; type: string; nickname: string | null; status: string; balance: number; held?: number }

const kindLabel: Record<SavedBeneficiary['kind'], string> = { manshya: 'Manshya account', 'bank-account': 'Bank account', 'mobile-money': 'Mobile money' }
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')
const errs = (e: unknown) => (e instanceof ApiError ? e.errors : {})
const display = (b: SavedBeneficiary) => (b.nickname ? `${b.nickname} (${b.name})` : b.name)
export function beneficiaryDetail(b: SavedBeneficiary) {
  if (b.kind === 'manshya') return `Manshya · ${b.accountNumber}${b.holderName ? ` · ${b.holderName}` : ''}`
  if (b.kind === 'mobile-money') return `Mobile money · ${b.details}`
  if (b.bankAccountNumber) return `${b.bankName} · ${countryName(b.country ?? '')} · ${b.bankAccountNumber}`
  return `Bank · ${b.details ?? ''}` // saved before structured bank details
}
const accountLabel = (a: OwnAccount) => `${a.nickname || `${a.type} account`} · ${a.accountNumber}`

/* ---------- beneficiaries ---------- */

export function BeneficiaryManager({ onChanged }: { onChanged?: () => void }) {
  const { data, error, reload } = useLoad<{ beneficiaries: SavedBeneficiary[] }>('beneficiaries')
  const [editing, setEditing] = useState<SavedBeneficiary | 'new' | null>(null), [removing, setRemoving] = useState<SavedBeneficiary | null>(null)
  const [done, setDone] = useState(''), [err, setErr] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false)
  async function remove(e: FormEvent) {
    e.preventDefault(); if (!removing) return
    setBusy(true); setErr('')
    try { const r = await api<{ cancelledSchedules?: number }>('beneficiary-delete', { id: removing.id, password }); const n = r.cancelledSchedules ?? 0; setDone(`${removing.name} was removed.${n ? ` ${n} scheduled payment${n === 1 ? ' was' : 's were'} cancelled.` : ''}`); setRemoving(null); setPassword(''); await reload(); onChanged?.() }
    catch (er) { setErr(msg(er)) } finally { setBusy(false) }
  }
  if (editing) return <BeneficiaryForm existing={editing === 'new' ? null : editing} onCancel={() => setEditing(null)} onSaved={async m => { setDone(m); setEditing(null); await reload(); onChanged?.() }} />
  return <div className="space-y-6">
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-2xl font-semibold">Beneficiaries</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Save a person or business before you pay them. Payments go only to saved beneficiaries, and you see their details before every payment.</p></div>
        <button type="button" className={primary} onClick={() => { setDone(''); setEditing('new') }}>Add a beneficiary</button></div>
      {done && <div className="mt-4"><Banner tone="ok">{done}</Banner></div>}
      {(error || (err && !removing)) && <div className="mt-4"><Banner tone="error">{error || err}</Banner></div>}
      {data && !data.beneficiaries.length && <p className="mt-5 text-sm text-[var(--muted)]">No beneficiaries yet. Add one to start paying people.</p>}
      {!!data?.beneficiaries.length && <ul className="mt-4 divide-y divide-[var(--line)]">{data.beneficiaries.map(b => <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0"><p className="font-medium break-words">{display(b)}</p><p className="text-xs break-words text-[var(--muted)]">{beneficiaryDetail(b)}</p></div>
        <div className="flex gap-2"><button type="button" className={secondary} onClick={() => { setDone(''); setEditing(b) }}>Edit</button><button type="button" className={secondary} onClick={() => { setDone(''); setErr(''); setPassword(''); setRemoving(b) }}>Remove</button></div>
      </li>)}</ul>}
    </div>
    {removing && <form onSubmit={remove} noValidate className={`${card} space-y-4`}>
      <h3 className="text-lg font-semibold">Remove {display(removing)}?</h3>
      <p className="text-sm text-[var(--muted)]">{beneficiaryDetail(removing)}. Any scheduled payments to them are cancelled too. Confirm with your password.</p>
      {err && <Banner tone="error">{err}</Banner>}
      <PasswordField id="bd-password" value={password} onChange={setPassword} />
      <div className="flex gap-3"><button className={primary} disabled={busy || !password}>{busy ? 'Removing…' : 'Remove beneficiary'}</button><button type="button" className={secondary} onClick={() => setRemoving(null)}>Keep</button></div>
    </form>}
  </div>
}

function BeneficiaryForm({ existing, onCancel, onSaved }: { existing: SavedBeneficiary | null; onCancel: () => void; onSaved: (message: string) => Promise<void> }) {
  const [kind, setKind] = useState<SavedBeneficiary['kind']>(existing?.kind ?? 'bank-account')
  const [name, setName] = useState(existing?.name ?? ''), [nickname, setNickname] = useState(existing?.nickname ?? '')
  const [country, setCountry] = useState<CountryCode | ''>(existing?.country ?? '')
  const [bankCode, setBankCode] = useState(existing?.bankCode ?? ''), [bankAccountNumber, setBankAccountNumber] = useState(existing?.bankAccountNumber ?? '')
  const [accountNumber, setAccountNumber] = useState(existing?.accountNumber ?? ''), [phone, setPhone] = useState(existing?.kind === 'mobile-money' ? existing.details ?? '' : '')
  const [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({})
  // The bank list follows the chosen country: a bank from another country cannot be picked.
  const bankOptions = useMemo(() => (country ? banksIn(country) : []), [country])
  const bank = bankOptions.find(b => b.code === bankCode)
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({})
    try {
      await api('beneficiary-save', { id: existing?.id, kind, name, nickname, password, ...(kind === 'bank-account' ? { country, bankCode, bankAccountNumber } : kind === 'manshya' ? { accountNumber } : { details: phone }) })
      await onSaved(existing ? `${name} was updated.` : `${name} was saved. You can now pay them.`)
    } catch (er) { setErr(msg(er)); setFe(errs(er)); setPassword('') } finally { setBusy(false) }
  }
  const ready = name.trim().length >= 2 && !!password && (kind === 'bank-account' ? !!country && !!bankCode && !!bankAccountNumber : kind === 'manshya' ? accountNumber.length >= 6 : phone.length >= 10)
  return <form onSubmit={save} noValidate className={`${card} space-y-5`}>
    <h2 className="text-2xl font-semibold">{existing ? `Edit ${existing.name}` : 'Add a beneficiary'}</h2>
    {existing && <Banner>Changing the account details saves a new beneficiary in its place. The first larger payment to new details waits for the usual cooling-off period.</Banner>}
    {err && <Banner tone="error">{err}</Banner>}
    <fieldset><legend className="text-sm font-medium">Pay to</legend>
      <div className="mt-2 flex flex-wrap gap-2" role="radiogroup">{(['bank-account', 'manshya', 'mobile-money'] as const).map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => { setKind(k); setFe({}) }} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${kind === k ? 'bg-[#14C38E] text-[#0B1F3A]' : 'border border-[var(--line)]'}`}>{kindLabel[k]}</button>)}</div></fieldset>
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="bf-name" label="Beneficiary full name" value={name} onChange={setName} error={fe.name} maxLength={80} autoComplete="off" />
      <Field id="bf-nick" label={<>Nickname <span className="text-[var(--muted)]">(optional)</span></>} value={nickname} onChange={setNickname} error={fe.nickname} maxLength={40} />
    </div>
    {kind === 'bank-account' && <div className="grid gap-5 sm:grid-cols-2">
      <div><label htmlFor="bf-country" className="text-sm font-medium">Country</label>
        <select id="bf-country" className="field mt-2" value={country} aria-invalid={!!fe.country} onChange={e => { setCountry(e.target.value as CountryCode | ''); setBankCode('') }}>
          <option value="">Choose a country</option>{countries.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
        {fe.country && <p className="mt-1 text-sm text-[var(--danger)]">{fe.country}</p>}</div>
      <div><label htmlFor="bf-bank" className="text-sm font-medium">Bank</label>
        <select id="bf-bank" className="field mt-2" value={bankCode} disabled={!country} aria-invalid={!!fe.bankCode} onChange={e => setBankCode(e.target.value)}>
          <option value="">{country ? `Choose a bank in ${countryName(country)}` : 'Choose a country first'}</option>{bankOptions.map(b => <option key={b.code} value={b.code}>{b.name}</option>)}</select>
        {fe.bankCode && <p className="mt-1 text-sm text-[var(--danger)]">{fe.bankCode}</p>}</div>
      <div className="sm:col-span-2"><Field id="bf-acc" label="Account number" value={bankAccountNumber} onChange={v => setBankAccountNumber(v.replace(/\D/g, '').slice(0, 20))} error={fe.bankAccountNumber || fe.accountNumber} inputMode="numeric" hint={bank ? (bank.digits[0] === bank.digits[1] ? `${bank.name} account numbers have ${bank.digits[0]} digits.` : `${bank.name} account numbers have ${bank.digits[0]} to ${bank.digits[1]} digits.`) : undefined} /></div>
    </div>}
    {kind === 'manshya' && <Field id="bf-manshya" label="Manshya account number" value={accountNumber} onChange={v => setAccountNumber(v.replace(/\D/g, '').slice(0, 12))} error={fe.accountNumber} inputMode="numeric" hint="We show the account holder's name for you to check before you pay." />}
    {kind === 'mobile-money' && <Field id="bf-phone" label="Mobile money number" value={phone} onChange={setPhone} error={fe.details} placeholder="+260…" maxLength={16} />}
    <PasswordField id="bf-password" value={password} onChange={setPassword} error={fe.password} />
    <div className="flex flex-wrap gap-3"><button className={primary} disabled={busy || !ready}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Save beneficiary'}</button><button type="button" className={secondary} onClick={onCancel}>Cancel</button></div>
  </form>
}

/* ---------- pay a saved beneficiary ---------- */

type Result = { reference: string; message: string; pending: boolean }

export function PayBeneficiary({ accountNumber, available, onDone, onAddBeneficiary, onProof }: { accountNumber: string; available: number; onDone: () => Promise<void>; onAddBeneficiary: () => void; onProof?: (reference: string) => void }) {
  const { data, error } = useLoad<{ beneficiaries: SavedBeneficiary[] }>('beneficiaries')
  const [chosen, setChosen] = useState<SavedBeneficiary | null>(null), [step, setStep] = useState<'choose' | 'amount' | 'confirm' | 'done'>('choose')
  const [amount, setAmount] = useState(''), [narrative, setNarrative] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [result, setResult] = useState<Result | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const ngwee = Math.round(Number(amount) * 100)
  function next(e: FormEvent) {
    e.preventDefault(); setErr('')
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || ngwee < 100) { setFe({ amount: 'Enter a valid amount.' }); return }
    if (ngwee > available) { setFe({ amount: `More than your available balance (${formatMoney(available)}).` }); return }
    setFe({}); setStep('confirm')
  }
  async function pay(e: FormEvent) {
    e.preventDefault(); if (!chosen) return
    setBusy(true); setErr(''); setFe({})
    try {
      const r = chosen.kind === 'manshya'
        ? await api<{ reference: string; message: string }>('transfer', { fromAccountNumber: accountNumber, beneficiaryId: chosen.id, amount, narrative, password, idempotencyKey: key })
        : await api<{ reference: string; message: string }>('withdraw', { fromAccountNumber: accountNumber, beneficiaryId: chosen.id, amount, password })
      setResult({ reference: r.reference, message: r.message, pending: chosen.kind !== 'manshya' }); setStep('done'); setPassword(''); setKey(crypto.randomUUID())
      await onDone()
    } catch (er) { setErr(msg(er)); setFe(errs(er)); setPassword('') } finally { setBusy(false) }
  }
  function reset() { setChosen(null); setAmount(''); setNarrative(''); setPassword(''); setResult(null); setErr(''); setFe({}); setStep('choose') }

  if (step === 'done' && result && chosen) return <div className={`${card} space-y-4`} role="status">
    <p className={`text-sm font-semibold tracking-[2px] ${result.pending ? 'text-[#8a6512]' : 'text-[var(--green)]'}`}>{result.pending ? 'PAYMENT PENDING' : 'PAYMENT SUCCESSFUL'}</p>
    <h2 className="text-2xl font-semibold">{formatMoney(ngwee)} to {display(chosen)}</h2>
    <p className="text-sm text-[var(--muted)]">{result.message}</p>
    <dl className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">Reference</dt><dd className="font-mono">{result.reference}</dd></div><div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">Status</dt><dd>{result.pending ? 'Reserved; our team pays it out and your history updates' : 'Paid'}</dd></div></dl>
    <div className="flex flex-wrap gap-3">{!result.pending && onProof && <button type="button" className={secondary} onClick={() => onProof(result.reference)}>Proof of payment</button>}<button type="button" className={primary} onClick={reset}>Make another payment</button></div>
  </div>

  return <div className="space-y-6">
    {step === 'choose' && <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-2xl font-semibold">Pay a beneficiary</h2><p className="mt-2 text-sm text-[var(--muted)]">Choose who to pay. Only saved beneficiaries can be paid.</p></div>
        <button type="button" className={secondary} onClick={onAddBeneficiary}>Add a beneficiary</button></div>
      {error && <div className="mt-4"><Banner tone="error">{error}</Banner></div>}
      {data && !data.beneficiaries.length && <div className="mt-4"><Banner>You have no saved beneficiaries yet. Add one first, then come back to pay them.</Banner></div>}
      {!!data?.beneficiaries.length && <ul className="mt-4 divide-y divide-[var(--line)]">{data.beneficiaries.map(b => <li key={b.id}><button type="button" className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => { setChosen(b); setStep('amount') }}>
        <span className="min-w-0"><span className="block font-medium break-words">{display(b)}</span><span className="block text-xs break-words text-[var(--muted)]">{beneficiaryDetail(b)}</span></span><span aria-hidden>→</span></button></li>)}</ul>}
    </div>}
    {step === 'amount' && chosen && <form onSubmit={next} noValidate className={`${card} space-y-5`}>
      <h2 className="text-2xl font-semibold">Pay {display(chosen)}</h2>
      <p className="text-sm text-[var(--muted)]">{beneficiaryDetail(chosen)}</p>
      {err && <Banner tone="error">{err}</Banner>}
      <Field id="pb-amount" label="Amount (K)" value={amount} onChange={v => setAmount(v.replace(/[^\d.]/g, ''))} error={fe.amount} inputMode="decimal" placeholder="0.00" hint={`Available: ${formatMoney(available)}`} />
      {chosen.kind === 'manshya' && <Field id="pb-ref" label={<>Reference <span className="text-[var(--muted)]">(optional)</span></>} value={narrative} onChange={setNarrative} maxLength={80} />}
      <div className="flex flex-wrap gap-3"><button className={primary} disabled={!amount}>Review payment</button><button type="button" className={secondary} onClick={reset}>Choose someone else</button></div>
    </form>}
    {step === 'confirm' && chosen && <form onSubmit={pay} noValidate className={`${card} space-y-5`}>
      <h2 className="text-2xl font-semibold">Check before you pay</h2>
      <p className="text-sm text-[var(--muted)]">Make sure these are the right details. Payments to the wrong account may not be recoverable.</p>
      {err && <Banner tone="error">{err}</Banner>}
      <dl className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5">{([
        ['Pay', display(chosen)], ['Amount', formatMoney(ngwee)],
        ...(chosen.kind === 'bank-account' && chosen.bankAccountNumber ? [['Bank', `${chosen.bankName} (${countryName(chosen.country ?? '')})`], ['Account number', chosen.bankAccountNumber]] : chosen.kind === 'manshya' ? [['Manshya account', chosen.accountNumber ?? ''], ['Account holder', chosen.holderName ?? '']] : [['Details', beneficiaryDetail(chosen)]]),
        ['From', accountNumber], ['Arrives', chosen.kind === 'manshya' ? 'Instantly' : 'After our team pays it out (usually the same working day)'],
        ...(narrative ? [['Reference', narrative]] : []),
      ] as [string, string][]).map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3 text-sm"><dt className="text-[var(--muted)]">{k}</dt><dd className="font-medium break-words">{v}</dd></div>)}</dl>
      <PasswordField id="pb-password" value={password} onChange={setPassword} error={fe.password} />
      <div className="flex flex-wrap gap-3"><button className={primary} disabled={busy || !password}>{busy ? 'Paying…' : `Pay ${formatMoney(ngwee)}`}</button><button type="button" className={secondary} onClick={() => setStep('amount')} disabled={busy}>Back</button></div>
    </form>}
  </div>
}

/* ---------- between your own accounts ---------- */

export function OwnTransfer({ accounts, from, onDone }: { accounts: OwnAccount[]; from: OwnAccount; onDone: () => Promise<void> }) {
  const targets = accounts.filter(a => a.accountNumber !== from.accountNumber && a.status === 'active')
  const [to, setTo] = useState(targets[0]?.accountNumber ?? ''), [amount, setAmount] = useState(''), [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  const [key, setKey] = useState(() => crypto.randomUUID())
  async function move(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({}); setDone('')
    try { const r = await api<{ message: string; reference: string }>('transfer', { fromAccountNumber: from.accountNumber, toAccountNumber: to, amount, password, idempotencyKey: key }); setDone(`${r.message} Reference ${r.reference}.`); setAmount(''); setPassword(''); setKey(crypto.randomUUID()); await onDone() }
    catch (er) { setErr(msg(er)); setFe(errs(er)); setPassword('') } finally { setBusy(false) }
  }
  if (!targets.length) return <div className={card}><h2 className="text-2xl font-semibold">Between your accounts</h2><p className="mt-2 text-sm text-[var(--muted)]">You need a second active account, such as a Savings plan, to move money between your own accounts.</p></div>
  return <form onSubmit={move} noValidate className={`${card} space-y-5`}>
    <h2 className="text-2xl font-semibold">Between your accounts</h2>
    {done && <Banner tone="ok">{done}</Banner>}{err && <Banner tone="error">{err}</Banner>}
    <div className="grid gap-5 sm:grid-cols-2">
      <div><p className="text-sm font-medium">From</p><p className="field mt-2 flex items-center">{accountLabel(from)}</p></div>
      <div><label htmlFor="ot-to" className="text-sm font-medium">To</label><select id="ot-to" className="field mt-2" value={to} onChange={e => setTo(e.target.value)}>{targets.map(a => <option key={a.accountNumber} value={a.accountNumber}>{accountLabel(a)}</option>)}</select></div>
    </div>
    <Field id="ot-amount" label="Amount (K)" value={amount} onChange={v => setAmount(v.replace(/[^\d.]/g, ''))} error={fe.amount} inputMode="decimal" placeholder="0.00" hint={`Available: ${formatMoney(from.balance - (from.held ?? 0))}`} />
    <PasswordField id="ot-password" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !amount || !password || !to}>{busy ? 'Moving…' : 'Move money'}</button>
  </form>
}
