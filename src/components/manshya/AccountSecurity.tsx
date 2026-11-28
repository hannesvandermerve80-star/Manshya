'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'

type SessionView = { current: boolean; createdAt?: string | null; expiresAt: string }
const actionClass = 'min-h-12 rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] transition hover:bg-[#42d3a7] disabled:cursor-wait disabled:opacity-60'
export default function AccountSecurity({ onChanged }: { onChanged: () => void }) {
  const router = useRouter()
  const [sessions, setSessions] = useState<SessionView[] | null>(null)
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [confirm, setConfirm] = useState('')
  const [logoutPassword, setLogoutPassword] = useState(''), [confirmed, setConfirmed] = useState(false)
  async function load() {
    const response = await fetch('/banking/security', { cache: 'no-store' })
    const result = await response.json()
    if (!response.ok || !Array.isArray(result.sessions)) throw new Error('Please log in again to view your security settings.')
    setSessions(result.sessions)
  }
  useEffect(() => { load().catch(e => setError(e.message)) }, [])
  async function perform(operation: 'change-password' | 'logout-all', e: FormEvent) {
    e.preventDefault(); setError(''); setMessage('')
    if (operation === 'change-password' && (next !== confirm || next.length < 12 || next.length > 128)) { setError('Use 12–128 characters and make sure the new passwords match.'); return }
    if (operation === 'logout-all' && !confirmed) { setError('Confirm that you want to sign out every session.'); return }
    setBusy(true)
    try {
      const response = await fetch(`/banking/${operation}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: operation === 'change-password' ? current : logoutPassword, newPassword: next }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Your change could not be saved.')
      setCurrent(''); setNext(''); setConfirm(''); setLogoutPassword('')
      window.dispatchEvent(new Event('manshya-session'))
      if (operation === 'logout-all') { router.push('/login'); router.refresh(); return }
      setMessage('Password changed. Other sessions have been signed out. This session uses your new password.')
      onChanged(); await load(); router.refresh()
    } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.') }
    finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <div className="rounded-2xl bg-[#0B1F3A] p-7 text-white"><p className="text-xs tracking-[2px] text-[#6ce0b9]">YOUR SECURITY CONTROLS</p><h2 className="mt-3 text-3xl font-semibold">You’re in control.</h2><p className="mt-4 text-sm leading-7 text-[#c3d2de]">Review login sessions, change your password, and sign out everywhere. These controls affect your application portal login—not a real bank account.</p></div>
    {error && <div role="alert" className="rounded-xl border border-[var(--danger)] bg-[var(--surface)] p-4 text-sm text-[var(--danger)]">{error}</div>}
    {message && <div role="status" className="rounded-xl bg-[var(--mint)] p-4 text-sm text-[var(--green)]">{message}</div>}
    <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><h3 className="text-xl font-semibold">Active login sessions</h3><p className="mt-2 text-sm text-[var(--muted)]">Session timestamps are provided by the authentication service. Device and location detection are not enabled.</p>{sessions === null ? <p role="status" className="mt-5 text-sm text-[var(--muted)]">{error ? 'Security information unavailable.' : 'Loading your sessions…'}</p> : sessions.length ? <ul className="mt-5 divide-y divide-[var(--line)]">{sessions.map((session, i) => <li key={`${session.expiresAt}-${i}`} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><p className="text-sm font-semibold">{session.current ? 'This session' : 'Another signed-in session'}</p><p className="mt-2 text-sm text-[var(--muted)]">Expires {new Date(session.expiresAt).toLocaleString()}</p></div><span className="rounded-full bg-[var(--mint)] px-3 py-2 text-sm text-[var(--green)]">Active</span></li>)}</ul> : <p className="mt-5 text-sm text-[var(--muted)]">No active sessions reported.</p>}<button className="mt-3 min-h-11 text-sm font-medium underline underline-offset-4" onClick={() => load().catch(e => setError(e.message))}>Refresh sessions</button></div>
    <form onSubmit={e => perform('change-password', e)} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><h3 className="text-xl font-semibold">Change password</h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Use a unique password. Changing it signs out all other portal sessions.</p><div className="mt-6 grid gap-5 sm:grid-cols-2">{[
      { id: 'security-current', label: 'Current password', value: current, change: setCurrent, auto: 'current-password' },
      { id: 'security-next', label: 'New password', value: next, change: setNext, auto: 'new-password' },
      { id: 'security-confirm', label: 'Confirm new password', value: confirm, change: setConfirm, auto: 'new-password' },
    ].map(field => <label className="text-sm font-medium" key={field.id} htmlFor={field.id}>{field.label}<input id={field.id} type="password" autoComplete={field.auto} className="field mt-2" required minLength={12} maxLength={128} value={field.value} onChange={e => field.change(e.target.value)} /></label>)}</div><button type="submit" className={`${actionClass} mt-6`} disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button></form>
    <form onSubmit={e => perform('logout-all', e)} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><h3 className="text-xl font-semibold">Sign out everywhere</h3><p className="mt-2 text-sm leading-7 text-[var(--muted)]">End every portal session, including this one. You’ll need to sign in again. This does not sign out CMS administrators.</p><label className="mt-5 block text-sm font-medium" htmlFor="security-logout-password">Current password<input id="security-logout-password" type="password" autoComplete="current-password" className="field mt-2 max-w-[400px]" required maxLength={128} value={logoutPassword} onChange={e => setLogoutPassword(e.target.value)} /></label><label className="mt-5 flex min-h-12 items-center gap-3 text-sm"><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />Sign out all my portal sessions.</label><button type="submit" className="mt-4 min-h-12 rounded-xl border border-[var(--danger)] px-5 py-3 text-sm font-semibold text-[var(--danger)] disabled:opacity-60" disabled={busy}>{busy ? 'Signing out…' : 'Sign out everywhere'}</button></form>
    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 text-sm leading-7 text-[var(--muted)]"><b className="text-[var(--text)]">What is not enabled</b><p>Multi-factor authentication, passkeys, biometric identity checks, fraud monitoring, and email-based account recovery are not connected. Do not use this prototype for real financial activity.</p></div>
  </div>
}

export function ProfileEditor({ name, onSaved }: { name: string; onSaved: () => void }) {
  const [value, setValue] = useState(name), [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false)
  return <form className="mt-8 border-t border-[var(--line)] pt-6" onSubmit={async e => {
    e.preventDefault(); setBusy(true); setError(''); setSaved(false)
    try {
      const response = await fetch('/banking/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: value }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Your profile could not be saved.')
      setSaved(true); onSaved(); window.dispatchEvent(new Event('manshya-session'))
    } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.') }
    finally { setBusy(false) }
  }}><h3 className="text-lg font-semibold">Update your display name</h3><p className="mt-2 text-sm text-[var(--muted)]">This changes your greeting, not the legal name on a submitted application.</p><label htmlFor="profile-name" className="mt-5 block text-sm font-medium">Display name<input id="profile-name" className="field mt-2 max-w-[400px]" required minLength={2} maxLength={100} value={value} onChange={e => setValue(e.target.value)} autoComplete="name" /></label>{error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}{saved && <p role="status" className="mt-3 text-sm text-[var(--green)]">Your display name has been saved.</p>}<button type="submit" disabled={busy} className={`${actionClass} mt-5`}>{busy ? 'Saving…' : 'Save profile'}</button></form>
}
