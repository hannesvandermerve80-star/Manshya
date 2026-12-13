'use client'
import { useState, type FormEvent } from 'react'
import { api, ApiError, Banner, card, Field, PasswordField, primary, secondary, when } from './banking-ui'
import { formatMoney } from '@/lib/money'
import { categoryLabels, paymentCatalogue, type PaymentCategory } from '@/lib/billers'
import { useLoad } from './BankingExtras'

type Payment = { id: number; reference: string; category: string; biller: string; customerReference: string; amount: number; status: string; staffNote: string | null; createdAt: string }
const status: Record<string, [string, string]> = {
  pending: ['Pending: waiting for us to pay', 'text-[#8a6512]'], approved: ['Pending: approved, being paid', 'text-[#8a6512]'],
  paid: ['Paid', 'text-[var(--green)]'], rejected: ['Failed: not paid, money returned', 'text-[var(--danger)]'], refunded: ['Refunded', 'text-[var(--muted)]'],
}
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/**
 * Payments: choose what you are paying (electricity, water, airtime, data, TV, municipal or another bill), then the
 * biller and your reference. The amount is reserved straight away; our team pays the biller and the status updates.
 */
export default function Payments({ accountNumber, available, onDone }: { accountNumber: string; available: number; onDone: () => Promise<void> }) {
  const { data, reload } = useLoad<{ payments: Payment[] }>('bills')
  const [category, setCategory] = useState<PaymentCategory | null>(null)
  return <div className="space-y-6">
    {!category ? <div className={card}>
      <h2 className="text-2xl font-semibold">What are you paying?</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">Choose a category. The amount is reserved from your account straight away and our team pays the biller.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{paymentCatalogue.map(c => <button key={c.id} type="button" onClick={() => setCategory(c)} className="flex min-h-16 flex-col items-start justify-center rounded-xl border border-[var(--line)] px-4 py-3 text-left hover:border-[#14C38E] focus-visible:border-[#14C38E]">
        <span className="font-semibold">{c.label}</span><span className="text-xs text-[var(--muted)]">{c.hint}</span></button>)}</div>
    </div> : <PayForm key={category.id} category={category} accountNumber={accountNumber} available={available} onBack={() => setCategory(null)} onPaid={async () => { await reload(); await onDone() }} />}
    {!!data?.payments.length && <div className={card}><h3 className="text-lg font-semibold">Your payments</h3>
      <ul className="mt-3 divide-y divide-[var(--line)]">{data.payments.map(p => { const [label, tone] = status[p.status] ?? [p.status, ''];
        return <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><p className="font-medium">{p.biller} · {categoryLabels[p.category] ?? p.category}</p><p className="text-xs text-[var(--muted)]">{p.reference} · {p.customerReference} · {when(p.createdAt)}</p>{p.staffNote && <p className="text-xs text-[var(--muted)]">{p.staffNote}</p>}</div>
          <div className="text-right"><p className="font-semibold">{formatMoney(p.amount)}</p><p className={`text-xs ${tone}`}>{label}</p></div></li> })}</ul></div>}
  </div>
}

function PayForm({ category, accountNumber, available, onBack, onPaid }: { category: PaymentCategory; accountNumber: string; available: number; onBack: () => void; onPaid: () => Promise<void> }) {
  const [biller, setBiller] = useState(category.billers[0] ?? ''), [customerReference, setRef] = useState(''), [amount, setAmount] = useState(''), [password, setPassword] = useState('')
  const [step, setStep] = useState<'details' | 'confirm'>('details'), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState<{ reference: string; message: string } | null>(null)
  const ngwee = Math.round(Number(amount) * 100)
  function review(e: FormEvent) {
    e.preventDefault(); setErr('')
    const p: Record<string, string> = {}
    if (biller.trim().length < 2) p.biller = 'Choose or enter the biller.'
    if (customerReference.trim().length < 2) p.customerReference = `Enter the ${category.referenceLabel.toLowerCase()}.`
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || ngwee < 100) p.amount = 'Enter a valid amount.'
    else if (ngwee > available) p.amount = `More than your available balance (${formatMoney(available)}).`
    setFe(p); if (!Object.keys(p).length) setStep('confirm')
  }
  async function pay(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({})
    try { const r = await api<{ reference: string; message: string }>('bill-pay', { category: category.id, biller, customerReference, amount, password, accountNumber }); setDone(r); setPassword(''); await onPaid() }
    catch (er) { setErr(msg(er)); const f = er instanceof ApiError ? er.errors : {}; setFe(f); setPassword(''); if (f.category || f.biller || f.customerReference || f.amount) setStep('details') } finally { setBusy(false) }
  }
  if (done) return <div className={`${card} space-y-4`} role="status">
    <p className="text-sm font-semibold tracking-[2px] text-[#8a6512]">PAYMENT PENDING</p>
    <h2 className="text-2xl font-semibold">{formatMoney(ngwee)} to {biller}</h2>
    <p className="text-sm text-[var(--muted)]">{done.message} Reference <b className="font-mono">{done.reference}</b>. The amount is reserved now; you will see “Paid” here once it is paid.</p>
    <div className="flex flex-wrap gap-3"><button type="button" className={primary} onClick={onBack}>Pay another bill</button></div>
  </div>
  return step === 'details' ? <form onSubmit={review} noValidate className={`${card} space-y-5`}>
    <button type="button" className="text-sm font-semibold text-[var(--green)]" onClick={onBack}>← All payment categories</button>
    <h2 className="text-2xl font-semibold">{category.label}</h2>
    {err && <Banner tone="error">{err}</Banner>}
    {category.billers.length > 0 && <fieldset><legend className="text-sm font-medium">Biller</legend><div className="mt-2 flex flex-wrap gap-2">{category.billers.map(b => <button key={b} type="button" aria-pressed={biller === b} onClick={() => setBiller(b)} className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${biller === b ? 'bg-[#14C38E] text-[#0B1F3A]' : 'border border-[var(--line)]'}`}>{b}</button>)}</div></fieldset>}
    <Field id="pf-biller" label={category.billers.length ? 'Or another biller' : 'Biller'} value={biller} onChange={setBiller} error={fe.biller} maxLength={100} />
    <div className="grid gap-5 sm:grid-cols-2"><Field id="pf-ref" label={category.referenceLabel} value={customerReference} onChange={setRef} error={fe.customerReference} maxLength={80} /><Field id="pf-amount" label="Amount (K)" value={amount} onChange={v => setAmount(v.replace(/[^\d.]/g, ''))} error={fe.amount} inputMode="decimal" placeholder="0.00" hint={`Available: ${formatMoney(available)}`} /></div>
    <button className={primary} disabled={!biller || !customerReference || !amount}>Review payment</button>
  </form> : <form onSubmit={pay} noValidate className={`${card} space-y-5`}>
    <h2 className="text-2xl font-semibold">Check before you pay</h2>
    {err && <Banner tone="error">{err}</Banner>}
    <dl className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5">{([['Category', category.label], ['Biller', biller], [category.referenceLabel, customerReference], ['Amount', formatMoney(ngwee)], ['From', accountNumber]] as [string, string][]).map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3 text-sm"><dt className="text-[var(--muted)]">{k}</dt><dd className="font-medium break-words">{v}</dd></div>)}</dl>
    <PasswordField id="pf-password" value={password} onChange={setPassword} error={fe.password} />
    <div className="flex flex-wrap gap-3"><button className={primary} disabled={busy || !password}>{busy ? 'Paying…' : `Pay ${formatMoney(ngwee)}`}</button><button type="button" className={secondary} onClick={() => setStep('details')} disabled={busy}>Back</button></div>
  </form>
}
