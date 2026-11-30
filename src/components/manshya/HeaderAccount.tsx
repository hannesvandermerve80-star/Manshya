'use client'

import { useEffect, useState } from 'react'

export default function HeaderAccount({ onNavigate }: { onNavigate: (page: string) => void }) {
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    let active = true
    const sync = () => fetch('/banking/identity', { cache: 'no-store' }).then(r => r.json()).then(data => { if (active) setSignedIn(!!data.user) }).catch(() => {})
    sync()
    window.addEventListener('manshya-session', sync)
    return () => { active = false; window.removeEventListener('manshya-session', sync) }
  }, [])
  return <button aria-label={signedIn ? 'Open your dashboard' : 'Log in'} className="min-h-11 whitespace-nowrap px-2 text-sm font-semibold" onClick={() => onNavigate(signedIn ? 'Dashboard' : 'Login')}>{signedIn ? <><span className="sm:hidden">Account</span><span className="hidden sm:inline">Dashboard</span></> : 'Log in'}</button>
}
