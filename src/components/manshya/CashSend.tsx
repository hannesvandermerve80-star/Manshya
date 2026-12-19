'use client'
import { useState, type FormEvent } from 'react'
import { ConfirmThisDevice, useThisDevice } from './Devices'
import { AmountField, amountNgwee, amountProblem, api, ApiError, Banner, card, PinField, primary, secondary, when } from './banking-ui'
import { formatMoney } from '@/lib/money'
import { useLoad } from './BankingExtras'

type Send = { id: number; reference: string; amount: number; status: 'ready' | 'collected' | 'cancelled' | 'expired' | 'blocked'; expiresAt: string; createdAt: string; collectedAt: string | null }
const statusLabel: Record<Send['status'], string> = { ready: 'Waiting to be collected', collected: 'Collected', cancelled: 'Cancelled, money returned', expired: 'Expired, money returned', blocked: 'Blocked after wrong PINs, money returned' }
const statusTone: Record<Send['status'], string> = { ready: 'text-[#8a6512]', collected: 'text-[var(--green)]', cancelled: 'text-[var(--muted)]', expired: 'text-[var(--muted)]', blocked: 'text-[var(--danger)]' }
type Created = { reference: string; code: string | null; amount: number; expiresAt: string; repeated: boolean; message: string }

const grouped = (code: string) => code.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')

/**
 * Cash Send: choose the amount, set a 4-digit withdrawal PIN for the person collecting, and confirm with your App PIN.
 * The amount is reserved at once (it shows as pending in your history) and a 10-digit code is shown once. The person
 * collecting needs the code and the PIN, at a Manshya ATM or counter. No recipient details are needed.
 */
export default function CashSend({ accountNumber, accountLabel, onDone }: { accountNumber: string; accountLabel: string; onDone: () => Promise<void> }) {
  const { data, error, reload } = useLoad<{ limit: number; hours: number; codes: Send[] }>('cashouts')
  const [amount, setAmount] = useState(''), [pin, setPin] = useState(''), [appPin, setAppPin] = useState('')
  const [step, setStep] = useState<'details' | 'confirm'>('details'), [busy, setBusy] = useState(false)
  const [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [created, setCreated] = useState<Created | null>(null), [copied, setCopied] = useState(false)
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID())
  // Cash Send is limited on a device the customer has not confirmed: say so before any PIN is typed, and confirm here.
  const device = useThisDevice()
  const deviceReady = device.status !== 'new'
  const confirmed = () => { device.setStatus('trusted'); setErr('') }

  function review(e: FormEvent) {
    e.preventDefault(); setErr('')
    const problems: Record<string, string> = {}
    const ap = amountProblem(amount, 1_000, data?.limit); if (ap) problems.amount = ap
    if (!/^\d{4}$/.test(pin)) problems.withdrawalPin = 'Enter 4 digits.'
    setFe(problems)
    if (!Object.keys(problems).length) setStep('confirm')
  }
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({})
    try {
      const r = await api<Created>('cash-send', { accountNumber, amount, withdrawalPin: pin, appPin, requestKey })
      setCreated(r); setAmount(''); setPin(''); setAppPin(''); setStep('details'); setRequestKey(crypto.randomUUID())
      await reload(); await onDone()
    } catch (er) {
      // Refused because this device is new: show the confirmation in place of the error (the details are kept).
      if (er instanceof Error && /limited on a new device/.test(er.message)) { device.setStatus('new'); setAppPin(''); return }
      setErr(er instanceof Error ? er.message : 'Cash Send failed.')
      const f = er instanceof ApiError ? er.errors : {}
      setFe(f); setAppPin('')
      if (f.amount || f.withdrawalPin) setStep('details')
    } finally { setBusy(false) }
  }
  async function cancel(s: Send) {
    if (!window.confirm(`Cancel Cash Send ${s.reference}?`)) return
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
        <p className="text-sm leading-6 text-[var(--muted)]">Shown once · Expires <b>{when(created.expiresAt)}</b> · Share the PIN separately</p>
        <div className="mt-4 flex flex-wrap justify-center gap-3"><button type="button" className={primary} onClick={() => void share()}>{copied ? 'Copied' : 'Share the code'}</button><button type="button" className={secondary} onClick={() => setCreated(null)}>Done</button></div>
      </> : <Banner>{created.message}</Banner>}
    </div>}

    {step === 'details' ? <form onSubmit={review} className={`${card} space-y-5`} noValidate>
      <div><h2 className="text-2xl font-semibold">Cash Send</h2>
</div>
      {(error || err) && <Banner tone="error">{error || err}</Banner>}
      {!deviceReady && <ConfirmThisDevice action="Cash Send" onConfirmed={confirmed} />}
      <AmountField id="cs-amount" value={amount} onChange={setAmount} error={fe.amount} />
      <PinField id="cs-pin" label="Collector PIN (new)" value={pin} onChange={setPin} length={4} error={fe.withdrawalPin} />
      <button type="submit" className={`${primary} w-full`} disabled={!amount || pin.length !== 4 || !deviceReady}>Continue</button>
    </form>
    : <form onSubmit={send} className={`${card} space-y-5`} noValidate>
      <h2 className="text-2xl font-semibold">Confirm Cash Send</h2>
      {err && <Banner tone="error">{err}</Banner>}
      <dl className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5">
        <div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">Amount</dt><dd className="font-semibold">{formatMoney(amountNgwee(amount) ?? 0)}</dd></div>
        <div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">From</dt><dd>{accountLabel} <span className="font-mono text-[var(--muted)]">••••{accountNumber.slice(-4)}</span></dd></div>
        <div className="flex justify-between gap-4 py-3 text-sm"><dt className="text-[var(--muted)]">Collect within</dt><dd>{data?.hours ?? 24} hours</dd></div>
      </dl>
      {!deviceReady && <ConfirmThisDevice action="Cash Send" onConfirmed={confirmed} />}
      <PinField id="cs-app-pin" label="App PIN" value={appPin} onChange={setAppPin} length={6} error={fe.appPin} />
      <div className="flex flex-wrap gap-3"><button type="submit" className={primary} disabled={busy || appPin.length !== 6 || !deviceReady}>{busy ? 'Sending…' : `Send ${formatMoney(amountNgwee(amount) ?? 0)}`}</button><button type="button" className={secondary} onClick={() => { setStep('details'); setErr(''); setAppPin('') }} disabled={busy}>Back</button></div>
    </form>}

    {!!data?.codes.length && <div className={card}><h3 className="text-lg font-semibold">Your Cash Sends</h3>
      <ul className="mt-3 divide-y divide-[var(--line)]">{data.codes.map(s => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div><p className="font-medium">{formatMoney(s.amount)} <span className="font-mono text-xs text-[var(--muted)]">{s.reference}</span></p>
          <p className={`text-xs ${statusTone[s.status]}`}>{statusLabel[s.status]}{s.status === 'ready' ? ` · until ${when(s.expiresAt)}` : s.collectedAt ? ` · ${when(s.collectedAt)}` : ''}</p></div>
        {s.status === 'ready' && <button type="button" className={secondary} onClick={() => void cancel(s)}>Cancel</button>}
      </li>)}</ul></div>}
  </div>
}
