'use client'
import { useEffect, useState } from 'react'

type Props = { email: string; phone: string; emailVerified: boolean; phoneVerified: boolean; verifiedPhone: string | null; onChanged: () => Promise<unknown> }
const btn = 'inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60'

function Channel({ channel, label, target, verified, onChanged }: { channel: 'email' | 'phone'; label: string; target: string; verified: boolean; onChanged: () => Promise<unknown> }) {
  const [sentTo, setSentTo] = useState(''), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [wait, setWait] = useState(0)
  useEffect(() => { if (wait <= 0) return; const t = window.setTimeout(() => setWait(wait - 1), 1000); return () => window.clearTimeout(t) }, [wait])
  async function call(operation: 'otp-send' | 'otp-verify') {
    setBusy(true); setError('')
    try {
      const response = await fetch(`/banking/${operation}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel, code }) })
      const data = await response.json()
      if (!response.ok || data.error) throw new Error(data.error || 'Please try again.')
      if (operation === 'otp-send') { setSentTo(data.destination); setWait(60); setCode('') } else { setSentTo(''); await onChanged() }
    } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.') }
    finally { setBusy(false) }
  }
  return <div className={`rounded-2xl border p-5 ${verified ? 'border-[#58b395] bg-[var(--mint)]' : 'border-[var(--line)] bg-[var(--surface)]'}`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{label}</h3>{verified && <span className="rounded-full bg-[#14C38E] px-3 py-1 text-xs font-semibold text-[#0B1F3A]">Verified</span>}</div>
    <p className="mt-1 break-all text-sm text-[var(--muted)]">{target || 'Save your mobile number in “About you” first.'}</p>
    {!verified && <div className="mt-4 space-y-3">
      {!sentTo ? <button type="button" disabled={busy || !target || wait > 0} onClick={() => call('otp-send')} className={`${btn} bg-[#14C38E] text-[#0B1F3A] hover:bg-[#42d3a7]`}>{busy ? 'Sending…' : `Send a code by ${channel === 'email' ? 'email' : 'text message'}`}</button> : <>
        <p className="text-sm" role="status">We sent a 6-digit code to {sentTo}. It expires in 10 minutes.</p>
        <label className="block text-sm font-medium" htmlFor={`${channel}-code`}>Enter the code</label>
        <div className="flex flex-wrap gap-3"><input id={`${channel}-code`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} className="field w-40 tracking-[6px]" />
          <button type="button" disabled={busy || code.length !== 6} onClick={() => call('otp-verify')} className={`${btn} bg-[#14C38E] text-[#0B1F3A] hover:bg-[#42d3a7]`}>{busy ? 'Checking…' : 'Confirm'}</button>
          <button type="button" disabled={busy || wait > 0} onClick={() => call('otp-send')} className={`${btn} border border-[var(--line)] bg-[var(--surface)]`}>{wait > 0 ? `Resend in ${wait}s` : 'Send a new code'}</button></div></>}
      {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    </div>}
  </div>
}

export default function VerifyStep({ email, phone, emailVerified, phoneVerified, verifiedPhone, onChanged }: Props) {
  const phoneOk = phoneVerified && verifiedPhone === phone.replace(/[ ()-]/g, '')
  return <div className="grid gap-4 sm:grid-cols-2">
    <Channel channel="email" label="Email address" target={email} verified={emailVerified} onChanged={onChanged} />
    <Channel channel="phone" label="Mobile number" target={phone.replace(/[ ()-]/g, '')} verified={phoneOk} onChanged={onChanged} />
  </div>
}
