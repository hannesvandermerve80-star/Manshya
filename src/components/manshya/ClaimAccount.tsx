'use client'

import { useEffect, useState, type FormEvent } from 'react'

/** Lets someone who applied on WhatsApp choose a password and continue online. The link in their chat works once. */
export default function ClaimAccount() {
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('token') ?? ''
    setToken(t)
    // Keep the one-time token out of the address bar, history and any later shared link.
    if (t) window.history.replaceState(null, '', '/claim-account')
  }, [])
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 12 || password.length > 128) return setError('Use a password between 12 and 128 characters.')
    if (password !== again) return setError('The two passwords do not match.')
    setBusy(true)
    try {
      const r = await fetch('/whatsapp-api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'This link is not valid any more.')
      window.location.assign('/apply')
    } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); setBusy(false) }
  }
  const input = 'mt-2 min-h-12 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-base'
  return (
    <section className="section">
      <div className="mx-auto max-w-[520px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-9">
        <p className="eyebrow">YOUR WHATSAPP APPLICATION</p>
        <h1 className="mt-3 text-[32px] leading-tight font-semibold tracking-[-1px]">Set your password</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Choose a password to sign in online, follow your application and finish any last step. Your login is the email address you gave on WhatsApp.</p>
        {!token ? <p role="alert" className="mt-6 rounded-xl border border-[#d67a80] p-4 text-sm text-[var(--danger)]">This page needs the link we sent you on WhatsApp. Open that link again, or message us and send WEBSITE for a new one.</p> : (
          <form onSubmit={submit} noValidate className="mt-6 space-y-4">
            <label className="block text-sm font-medium">New password<input className={input} type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} aria-describedby="pw-hint" /></label>
            <p id="pw-hint" className="-mt-2 text-xs text-[var(--muted)]">12 to 128 characters. Do not reuse your real banking password.</p>
            <label className="block text-sm font-medium">Repeat the password<input className={input} type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} /></label>
            {error && <p role="alert" className="rounded-xl border border-[#d67a80] p-3 text-sm text-[var(--danger)]">{error}</p>}
            <button disabled={busy} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] disabled:opacity-60">{busy ? 'Please wait…' : 'Save password and continue'}</button>
          </form>
        )}
      </div>
    </section>
  )
}
