'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { Banner, card, Field, primary, secondary } from './banking-ui'

export type Status = { signedIn: boolean; locked: boolean; pin: boolean; passkeys: { id: string; label: string; createdAt: string }[]; push: { available: boolean; enabled: boolean } }
type ApiError = Error & { data?: { signedOut?: boolean }; status?: number }

export async function call<T = Record<string, unknown>>(op: string, body?: unknown): Promise<T> {
  const r = await fetch(`/app-api/${op}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Please try again.'), { data: d, status: r.status }) as ApiError
  return d as T
}
export const getStatus = () => call<Status>('status')

/** Shown instead of the app while it is locked. The phone's fingerprint or face check, or the PIN, unlocks it. */
export function LockScreen({ name, onUnlocked, onSignedOut }: { name: string; onUnlocked: () => void; onSignedOut: (message: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null), [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { getStatus().then(setStatus).catch(() => onSignedOut('Please sign in again.')) }, [onSignedOut])
  const biometric = useCallback(async () => {
    setError(''); setBusy(true)
    try {
      const optionsJSON = await call<never>('passkey-auth-options', {})
      const response = await startAuthentication({ optionsJSON })
      await call('passkey-unlock', { response }); onUnlocked()
    } catch (e) { setError(e instanceof Error && !/NotAllowed|cancel|abort/i.test(e.message + (e.name ?? '')) ? e.message : 'Unlock cancelled. Use your PIN instead.'); setBusy(false) }
  }, [onUnlocked])
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setBusy(true)
    try { await call('unlock-pin', { pin }); onUnlocked() }
    catch (er) { const x = er as ApiError; if (x.data?.signedOut) return onSignedOut(x.message); setError(x.message); setPin(''); setBusy(false) }
  }
  return <main className="flex min-h-dvh flex-col justify-center px-5 py-8">
    <div className="flex items-center gap-3"><img src="/icon-192.png" alt="" width={36} height={36} className="rounded-lg" /><span className="text-lg font-semibold tracking-[1px]">MANSHYA</span></div>
    <h1 className="mt-8 text-[30px] leading-tight font-semibold tracking-[-1px]">Locked</h1>
    <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Welcome back, {name.split(' ')[0]}. Unlock to continue.</p>
    <div className="mt-6 space-y-4">
      {error && <Banner tone="error">{error}</Banner>}
      {status?.passkeys.length ? <button className={`${primary} w-full`} onClick={() => void biometric()} disabled={busy}>Unlock with fingerprint or face</button> : null}
      {status?.pin ? <form onSubmit={submit} className="space-y-3">
        <Field id="lock-pin" type="password" label="Your 6-digit PIN" value={pin} onChange={v => setPin(v.replace(/\D/g, '').slice(0, 6))} autoComplete="off" inputMode="numeric" maxLength={6} />
        <button className={`${status.passkeys.length ? secondary : primary} w-full`} disabled={busy || pin.length !== 6}>Unlock with PIN</button>
      </form> : null}
      <button className="min-h-11 w-full text-sm font-medium underline" onClick={() => onSignedOut('')}>Sign out instead</button>
    </div>
  </main>
}

const b64 = (s: string) => { const p = '='.repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, c => c.charCodeAt(0)) }

/** App lock and phone alerts, in More. Changing any of it asks for the password again. */
export function AppSecurity({ onChanged }: { onChanged: () => void }) {
  const [s, setS] = useState<Status | null>(null), [msg, setMsg] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const [password, setPassword] = useState(''), [pin, setPin] = useState(''), [pin2, setPin2] = useState(''), [passkeyOk, setPasskeyOk] = useState(false), [pushOk, setPushOk] = useState(false)
  const reload = useCallback(async () => { try { setS(await getStatus()) } catch { /* shown as loading */ } onChanged() }, [onChanged])
  useEffect(() => { void reload() }, [reload])
  useEffect(() => {
    void (async () => { try { setPasskeyOk(browserSupportsWebAuthn() && await platformAuthenticatorIsAvailable()) } catch { setPasskeyOk(false) } })()
    setPushOk('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)
  }, [])
  const run = async (fn: () => Promise<void>, done: string) => {
    setErr(''); setMsg(''); setBusy(true)
    try { await fn(); setMsg(done); setPassword(''); setPin(''); setPin2(''); await reload() } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.') }
    setBusy(false)
  }
  if (!s) return <div role="status" className={card}>Loading…</div>
  const needsPassword = <Field id="sec-pw" type="password" label="Your password (to confirm it is you)" value={password} onChange={setPassword} autoComplete="current-password" />
  const subscribe = async () => {
    const reg = await navigator.serviceWorker.ready
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Alerts are blocked for this app. Allow notifications in your phone settings, then try again.')
    const { publicKey } = await (await fetch('/app-api/push-key', { cache: 'no-store' })).json()
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) })
    await call('push-subscribe', sub.toJSON())
  }
  const unsubscribe = async () => {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription()
    await call('push-unsubscribe', { endpoint: sub?.endpoint ?? '' }); await sub?.unsubscribe()
  }
  return <div className="space-y-5">
    {msg && <Banner>{msg}</Banner>}{err && <Banner tone="error">{err}</Banner>}
    <section className={card} aria-labelledby="pin-h"><h2 id="pin-h" className="text-xl font-semibold">PIN lock</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">The app locks itself after a minute away. A 6-digit PIN unlocks it without signing in again. Five wrong PINs sign you out and remove the PIN.</p>
      <form className="mt-4 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (pin !== pin2) return setErr('The two PINs do not match.'); void run(() => call('pin-set', { pin, password }).then(() => undefined), s.pin ? 'Your PIN was changed.' : 'Your PIN is set.') }}>
        <Field id="sec-pin" type="password" label={s.pin ? 'New 6-digit PIN' : '6-digit PIN'} value={pin} onChange={v => setPin(v.replace(/\D/g, '').slice(0, 6))} autoComplete="off" inputMode="numeric" maxLength={6} />
        <Field id="sec-pin2" type="password" label="Repeat the PIN" value={pin2} onChange={v => setPin2(v.replace(/\D/g, '').slice(0, 6))} autoComplete="off" inputMode="numeric" maxLength={6} />
        {needsPassword}
        <button className={`${primary} w-full`} disabled={busy || pin.length !== 6 || !password}>{s.pin ? 'Change PIN' : 'Set PIN'}</button>
      </form>
      {s.pin && <button className={`${secondary} mt-3 w-full`} disabled={busy || !password} onClick={() => void run(() => call('pin-remove', { password }).then(() => undefined), 'Your PIN was removed.')}>Remove PIN (enter your password above)</button>}
    </section>
    <section className={card} aria-labelledby="bio-h"><h2 id="bio-h" className="text-xl font-semibold">Fingerprint or face unlock</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Uses your phone&apos;s own fingerprint or face check. Manshya never sees or stores your fingerprint or face, only a key your phone holds.</p>
      {passkeyOk ? <>
        <div className="mt-4 space-y-3">{needsPassword}
          <button className={`${primary} w-full`} disabled={busy || !password} onClick={() => void run(async () => {
            const optionsJSON = await call<never>('passkey-register-options', { password })
            const response = await startRegistration({ optionsJSON })
            await call('passkey-register', { response, label: /iphone|ipad/i.test(navigator.userAgent) ? 'iPhone' : /android/i.test(navigator.userAgent) ? 'Android phone' : 'This device' })
          }, 'Fingerprint or face unlock is on for this phone.')}>Add fingerprint or face unlock</button></div>
        {s.passkeys.length > 0 && <ul className="mt-4 divide-y divide-[var(--line)] text-sm">{s.passkeys.map(p => <li key={p.id} className="flex items-center justify-between gap-3 py-3"><span>{p.label}<span className="block text-xs text-[var(--muted)]">Added {new Date(p.createdAt).toLocaleDateString()}</span></span><button className="min-h-11 px-2 text-sm font-semibold underline" disabled={busy || !password} onClick={() => void run(() => call('passkey-remove', { id: p.id, password }).then(() => undefined), 'Removed.')}>Remove</button></li>)}</ul>}
      </> : <p className="mt-3 text-sm text-[var(--muted)]">This phone or browser does not offer fingerprint or face unlock for web apps. Use the PIN.</p>}
    </section>
    <section className={card} aria-labelledby="push-h"><h2 id="push-h" className="text-xl font-semibold">Phone alerts</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Get a nudge on this phone when you have a new notification. The alert never shows amounts or names, so nobody can read your money on your lock screen. On iPhone, install the app to your home screen first.</p>
      {!s.push.available ? <p className="mt-3 text-sm text-[var(--muted)]">Phone alerts are not switched on yet.</p> : !pushOk ? <p className="mt-3 text-sm text-[var(--muted)]">This browser cannot receive phone alerts. Install the app to your home screen and try again.</p>
        : s.push.enabled ? <button className={`${secondary} mt-4 w-full`} disabled={busy} onClick={() => void run(unsubscribe, 'Phone alerts are off for this phone.')}>Turn off phone alerts</button>
        : <button className={`${primary} mt-4 w-full`} disabled={busy} onClick={() => void run(subscribe, 'Phone alerts are on.')}>Turn on phone alerts</button>}
    </section>
  </div>
}
