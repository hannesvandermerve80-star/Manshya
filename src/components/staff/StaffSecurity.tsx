'use client'

import { useState } from 'react'

type Status = { required: boolean; enrolled: boolean; confirmed: boolean; hasStaffRights: boolean; lockedUntil: string | null; recoveryCodesLeft: number; role: string | null; email: string | null }

async function call<T>(op: string, body?: Record<string, string>): Promise<T> {
  const res = await fetch(`/staff/security/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? 'Something went wrong. Try again.')
  return data as T
}

const card = 'mt-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6'
const input = 'mt-2 block min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-base tracking-widest'
const button = 'mt-4 inline-flex min-h-11 items-center rounded-full bg-[#14C38E] px-5 font-semibold text-[#0B1B33] disabled:opacity-60'

export default function StaffSecurity({ initial }: { initial: Status }) {
  const [status, setStatus] = useState(initial)
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [reset, setReset] = useState({ email: '', reason: '' })

  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); setNote(''); try { await fn() } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong.') } finally { setBusy(false) } }
  const refresh = async () => setStatus(await call<Status>('status'))

  return <main className="mx-auto max-w-2xl px-5 py-14">
    <p className="text-sm font-semibold uppercase tracking-wider text-[#0E8F6A]">Manshya back office</p>
    <h1 className="mt-2 text-3xl font-semibold">Staff sign-in security</h1>
    <p className="mt-3 text-[var(--muted)]">Staff accounts need a code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy or a password manager) each time they sign in. Until this session is confirmed, your account has no staff access.</p>
    {error && <p role="alert" className="mt-6 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    {note && <p role="status" className="mt-6 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">{note}</p>}

    {codes && <section className={card} aria-labelledby="codes">
      <h2 id="codes" className="text-xl font-semibold">Your recovery codes</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">Each code works once if you lose your phone. Store them somewhere safe and offline now: they will not be shown again.</p>
      <ul className="mt-4 grid grid-cols-2 gap-2 font-mono text-base">{codes.map(c => <li key={c} className="rounded-lg bg-[var(--soft)] px-3 py-2">{c}</li>)}</ul>
      <button className={button} onClick={() => { setCodes(null); window.location.href = '/admin' }}>I have stored them — go to the back office</button>
    </section>}

    {!codes && !status.enrolled && <section className={card} aria-labelledby="setup">
      <h2 id="setup" className="text-xl font-semibold">Set up two-step sign-in</h2>
      {!setup ? <>
        <p className="mt-2 text-sm text-[var(--muted)]">You do this once. A super admin can reset it if you change phones.</p>
        <button className={button} disabled={busy} onClick={() => run(async () => setSetup(await call('setup-start')))}>Start set-up</button>
      </> : <>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          <li>In your authenticator app, add an account and choose to enter a set-up key.</li>
          <li>Account name: <b>{status.email}</b>. Key: <code className="select-all rounded bg-[var(--soft)] px-2 py-1 font-mono text-base">{setup.secret}</code> (time-based).</li>
          <li>On a phone with the app installed you can also <a className="underline" href={setup.uri}>open the set-up link</a>.</li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        <form onSubmit={e => { e.preventDefault(); void run(async () => { const r = await call<{ recoveryCodes: string[] }>('setup-confirm', { code }); setCodes(r.recoveryCodes); setCode(''); await refresh() }) }}>
          <label className="mt-4 block text-sm font-medium">6-digit code<input className={input} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></label>
          <button className={button} disabled={busy}>Finish set-up</button>
        </form>
      </>}
    </section>}

    {!codes && status.enrolled && !status.confirmed && <section className={card} aria-labelledby="verify">
      <h2 id="verify" className="text-xl font-semibold">Confirm it is you</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
      {status.lockedUntil && <p className="mt-3 text-sm text-red-800">Locked after too many wrong codes until {new Date(status.lockedUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.</p>}
      <form onSubmit={e => { e.preventDefault(); void run(async () => { const r = await call<{ recoveryCodesLeft: number }>('verify', { code }); setCode(''); await refresh(); setNote(`Confirmed. ${r.recoveryCodesLeft} recovery codes left.`); window.location.href = '/admin' }) }}>
        <label className="mt-4 block text-sm font-medium">Code<input className={input} autoComplete="one-time-code" maxLength={20} required value={code} onChange={e => setCode(e.target.value)} /></label>
        <button className={button} disabled={busy}>Confirm</button>
      </form>
    </section>}

    {!codes && status.confirmed && <section className={card}>
      <h2 className="text-xl font-semibold">This sign-in is confirmed</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">{status.recoveryCodesLeft} recovery codes left.{status.recoveryCodesLeft < 3 ? ' Ask a super admin to reset your set-up to get new codes.' : ''}</p>
      <a className={button} href="/admin">Go to the back office</a>
    </section>}

    {!status.required && <p className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Two-step sign-in is switched off for this site (STAFF_MFA_REQUIRED=false). Staff have access without a code. Switch it back on as soon as the emergency is over.</p>}

    {(status.role === 'super-admin' || status.role === 'bank-admin') && <section className={card} aria-labelledby="reset">
      <h2 id="reset" className="text-xl font-semibold">Reset another staff member</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">For a lost or replaced phone.{status.role === 'bank-admin' ? ' A bank admin resets staff other than super admins and bank admins.' : ''} Check who you are talking to first (in person or a call-back on the number on file). The reset is recorded and the staff member is emailed.</p>
      <form onSubmit={e => { e.preventDefault(); void run(async () => { await call('reset', reset); setReset({ email: '', reason: '' }); setNote('Reset. They will set it up again at their next sign-in.') }) }}>
        <label className="mt-4 block text-sm font-medium">Staff email<input className={input.replace(' tracking-widest', '')} type="email" required value={reset.email} onChange={e => setReset({ ...reset, email: e.target.value })} /></label>
        <label className="mt-4 block text-sm font-medium">Why (what you checked)<input className={input.replace(' tracking-widest', '')} required minLength={10} maxLength={500} value={reset.reason} onChange={e => setReset({ ...reset, reason: e.target.value })} /></label>
        <button className={button} disabled={busy}>Reset two-step sign-in</button>
      </form>
    </section>}
  </main>
}
