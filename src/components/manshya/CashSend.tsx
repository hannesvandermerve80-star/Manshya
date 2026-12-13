'use client'
import { useState, type FormEvent } from 'react'
import { api, ApiError, Banner, card, Field, primary, secondary, when } from './banking-ui'
import { formatMoney } from '@/lib/money'
import { useLoad } from './BankingExtras'

type Send = { id: number; reference: string; amount: number; status: 'ready' | 'collected' | 'cancelled' | 'expired' | 'blocked'; expiresAt: string; createdAt: string; collectedAt: string | null }
const statusLabel: Record<Send['status'], string> = { ready: 'Waiting to be collected', collected: 'Collected', cancelled: 'Cancelled, money returned', expired: 'Expired, money returned', blocked: 'Blocked after wrong PINs, money returned' }
const statusTone: Record<Send['status'], string> = { ready: 'text-[#8a6512]', collected: 'text-[var(--green)]', cancelled: 'text-[var(--muted)]', expired: 'text-[var(--muted)]', blocked: 'text-[var(--danger)]' }
type Created = { reference: string; code: string | null; amount: number; expiresAt: string; repeated: boolean; message: string }

const digits = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n)
const grouped = (code: string) => code.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')

/**
 * Cash Send: choose the amount, set a 4-digit withdrawal PIN for the person collecting, and confirm with your App PIN.
 * The amount is reserved at once (it shows as pending in your history) and a 10-digit code is shown once. The person
 * collecting needs the code and the PIN, at a Manshya ATM or counter. No recipient details are needed.
 */
export default function CashSend({ accountNumber, onDone }: { accountNumber: string; onDone: () => Promise<void> }) {
  const { data, error, reload } = useLoad<{ limit: number; hours: number; codes: Send[] }>('cashouts')
  const [amount, setAmount] = useState(''), [pin, setPin] = useState(''), [pin2, setPin2] = useState(''), [appPin, setAppPin] = useState('')
  const [step, setStep] = useState<'details' | 'confirm'>('details'), [busy, setBusy] = useState(false)
  const [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [created, setCreated] = useState<Created | null>(null), [copied, setCopied] = useState(false)
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID())

  function review(e: FormEvent) {
    e.preventDefault(); setErr('')
    const problems: Record<string, string> = {}
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || Number(amount) < 10) problems.amount = 'Enter at least K 10.'
    else if (data && Number(amount) * 100 > data.limit) problems.amount = `The most you can send is ${formatMoney(data.limit)}.`
    if (!/^\d{4}$/.test(pin)) problems.withdrawalPin = 'Enter 4 digits.'
    else if (pin !== pin2) problems.withdrawalPin2 = 'The two PINs do not match.'
    setFe(problems)
    if (!Object.keys(problems).length) setStep('confirm')
  }
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({})
    try {
      const r = await api<Created>('cash-send', { accountNumber, amount, withdrawalPin: pin, appPin, requestKey })
      setCreated(r); setAmount(''); setPin(''); setPin2(''); setAppPin(''); setStep('details'); setRequestKey(crypto.randomUUID())
      await reload(); await onDone()
    } catch (er) {
      setErr(er instanceof Error ? er.message : 'Cash Send failed.')
      const f = er instanceof ApiError ? er.errors : {}
      setFe(f); setAppPin('')
      if (f.amount || f.withdrawalPin) setStep('details')
    } finally { setBusy(false) }
  }
  async function cancel(s: Send) {
    if (!window.confirm(`Cancel Cash Send ${s.reference}? ${formatMoney(s.amount)} goes back to your available balance.`)) return
    setErr('')
    try { await api('cashout-cancel', { id: s.id }); setCreated(current => (current?.reference === s.reference ? null : current)); await reload(); await onDone() } catch (er) { setErr(er instanceof Error ? er.message : 'Could not cancel.') }
  }
  async function share() {
    if (!created?.code) return
    const text = `Manshya Cash Send: code ${grouped(created.code)} for ${formatMoney(created.amount)}. Collect at a Manshya ATM or counter before ${when(created.expiresAt)}. I will give you the withdrawal PIN separately.`
    try {
      if (navigator.share) await navigator.share({ text })
      else { await navigator.clipboard?.writeText(text); setCopied(true) }
    } catch { /* the person cancelled sharing */ }
  }

  return <div className="space-y-6">
    {created && <div role="status" className={`${card} text-center`}>
      {created.code ? <>
        <p className="text-sm font-semibold tracking-[2px] text-[var(--green)]">CASH SEND READY</p>
        <p className="mt-2 text-sm">{formatMoney(created.amount)} · reference <b className="font-mono">{created.reference}</b></p>
        <p className="my-4 font-mono text-4xl font-bold tracking-[0.18em]" aria-label={`Cash Send code ${created.code.split('').join(' ')}`}>{grouped(created.code)}</p>
        <p className="text-sm leading-6 text-[var(--muted)]">Shown only this once. Give the code and, separately, the withdrawal PIN to the person collecting. It can be collected until <b>{when(created.expiresAt)}</b>. If it is not collected, the money comes back to you.</p>
        <div className="mt-4 flex flex-wrap justify-center gap-3"><button type="button" className={primary} onClick={() => void share()}>{copied ? 'Copied' : 'Share the code'}</button><button type="button" className={secondary} onClick={() => setCreated(null)}>Done</button></div>
      </> : <Banner>{created.message}</Banner>}
    </div>}

    {step === 'details' ? <form onSubmit={review} className={`${card} space-y-5`} noValidate>
      <div><h2 className="text-2xl font-semibold">Cash Send</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Send cash to anyone. They collect it at a Manshya ATM or counter with a 10-digit code and the withdrawal PIN you set. You do not need their details. The money is reserved from your account straight away.</p></div>
      {(error || err) && <Banner tone="error">{error || err}</Banner>}
      <Field id="cs-amount" label="Amount (K)" value={amount} onChange={v => setAmount(v.replace(/[^\d.]/g, ''))} error={fe.amount} inputMode="decimal" placeholder="0.00" hint={data ? `K 10 to ${formatMoney(data.limit)}.` : undefined} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="cs-pin" type="password" label="Withdrawal PIN (4 digits)" value={pin} onChange={v => setPin(digits(v, 4))} error={fe.withdrawalPin} inputMode="numeric" maxLength={4} autoComplete="off" hint="The person collecting enters this. Do not reuse your card or App PIN." />
        <Field id="cs-pin2" type="password" label="Repeat the withdrawal PIN" value={pin2} onChange={v => setPin2(digits(v, 4))} error={fe.withdrawalPin2} inputMode="numeric" maxLength={4} autoComplete="off" />
      </div>
      <button type="submit" className={primary} disabled={!amount || pin.length !== 4 || pin2.length !== 4}>Continue</button>
    </form>
    : <form onSubmit={send} className={`${card} space-y-5`} noValidate>
      <h2 className="text-2xl font-semibold">Confirm Cash Send</h2>
      {err && <Banner tone="error">{err}</Banner>}
      <dl className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5">
        <div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">Amount</dt><dd className="font-semibold">{formatMoney(Math.round(Number(amount) * 100))}</dd></div>
        <div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">From account</dt><dd className="font-mono">{accountNumber}</dd></div>
        <div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">Collect within</dt><dd>{data?.hours ?? 24} hours</dd></div>
      </dl>
      <Field id="cs-app-pin" type="password" label="Your App PIN" value={appPin} onChange={v => setAppPin(digits(v, 6))} error={fe.appPin} inputMode="numeric" maxLength={6} autoComplete="off" hint="The 6-digit PIN that unlocks your app." />
      <div className="flex flex-wrap gap-3"><button type="submit" className={primary} disabled={busy || appPin.length !== 6}>{busy ? 'Sending…' : `Send ${formatMoney(Math.round(Number(amount) * 100))}`}</button><button type="button" className={secondary} onClick={() => { setStep('details'); setErr(''); setAppPin('') }} disabled={busy}>Back</button></div>
    </form>}

    {!!data?.codes.length && <div className={card}><h3 className="text-lg font-semibold">Your Cash Sends</h3>
      <ul className="mt-3 divide-y divide-[var(--line)]">{data.codes.map(s => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div><p className="font-medium">{formatMoney(s.amount)} <span className="font-mono text-xs text-[var(--muted)]">{s.reference}</span></p>
          <p className={`text-xs ${statusTone[s.status]}`}>{statusLabel[s.status]}{s.status === 'ready' ? ` · until ${when(s.expiresAt)}` : s.collectedAt ? ` · ${when(s.collectedAt)}` : ''}</p></div>
        {s.status === 'ready' && <button type="button" className={secondary} onClick={() => void cancel(s)}>Cancel</button>}
      </li>)}</ul></div>}
  </div>
}
