'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './banking-ui'
import '../mobile/design.css'
import { Signed, Shell, SignIn } from '../mobile/Unified'
import { call, getStatus, LockScreen } from './app-security'

const IDLE_MS = 5 * 60_000 // without an app lock: signed out after five minutes of no use or in the background
const LOCK_AFTER_BACKGROUND_MS = 60_000 // with an app lock: locks after a minute away, or five minutes of no use
const SIGN_OUT_MS = 15 * 60_000 // with an app lock: fully signed out after fifteen minutes

export default function MobileApp() {
  const [user, setUser] = useState<{ id: number | string; name: string } | null | undefined>(undefined)
  const [locked, setLocked] = useState(false), [lockable, setLockable] = useState(false)
  const [notice, setNotice] = useState('')
  const refreshLockable = useCallback(async () => { try { const s = await getStatus(); setLockable(s.pin || s.passkeys.length > 0) } catch { /* keep the old value */ } }, [])
  const checkSession = useCallback(async () => {
    try {
      const d = await api<{ user: { id: number | string; name: string } | null; locked?: boolean }>('identity')
      setUser(d.user); setLocked(Boolean(d.user && d.locked))
      if (d.user && !d.locked) void refreshLockable()
    } catch { setUser(null) }
  }, [refreshLockable])
  useEffect(() => { void checkSession() }, [checkSession])
  useEffect(() => { if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => undefined) }, [])

  const signOut = useCallback(async (message = '') => {
    try { await api('logout', {}) } catch { /* the cookie may already be gone */ }
    setNotice(message); setLocked(false); setLockable(false); setUser(null)
  }, [])
  const lockNow = useCallback(async () => { try { await call('lock', {}); setLocked(true) } catch { void signOut('You were signed out to keep your money safe. Please sign in again.') } }, [signOut])

  // Idle handling. With an app lock set, the app locks after a minute away (or five idle minutes) and signs out after fifteen.
  // Without one, it simply signs out after five minutes.
  const lastActive = useRef(Date.now())
  useEffect(() => {
    if (!user) return
    const touch = () => { lastActive.current = Date.now() }
    const check = (returning = false) => {
      const idle = Date.now() - lastActive.current
      if (!lockable) { if (idle > IDLE_MS) void signOut('You were signed out to keep your money safe. Please sign in again.'); return }
      if (idle > SIGN_OUT_MS) void signOut('You were signed out to keep your money safe. Please sign in again.')
      else if (!locked && (idle > IDLE_MS || (returning && idle > LOCK_AFTER_BACKGROUND_MS))) void lockNow()
    }
    const visible = () => { if (document.visibilityState === 'visible') check(true); else touch() }
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    events.forEach(e => window.addEventListener(e, touch, { passive: true }))
    document.addEventListener('visibilitychange', visible)
    const timer = window.setInterval(() => check(), 15_000)
    return () => { events.forEach(e => window.removeEventListener(e, touch)); document.removeEventListener('visibilitychange', visible); window.clearInterval(timer) }
  }, [user, lockable, locked, signOut, lockNow])

  if (user === undefined) return <Shell><div role="status" className="grid flex-1 place-items-center text-sm text-[var(--muted)]">Loading…</div></Shell>
  if (!user) return <Shell><SignIn notice={notice} onDone={() => { setNotice(''); void checkSession() }} /></Shell>
  if (locked) return <Shell><LockScreen name={user.name} onUnlocked={() => { lastActive.current = Date.now(); setLocked(false) }} onSignedOut={m => void signOut(m)} /></Shell>
  return <Shell><Signed userId={user.id} name={user.name} lockable={lockable} onLockChanged={refreshLockable} onSignOut={() => void signOut()} /></Shell>
}
