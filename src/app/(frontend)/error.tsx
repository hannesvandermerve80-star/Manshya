'use client'

import Link from 'next/link'
import { useState } from 'react'
export default function FrontendError({ unstable_retry: retry }: { error: unknown; unstable_retry: () => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  return <main className="flex min-h-[70vh] items-center justify-center bg-[#f3f7f5] px-6 py-16 text-[#0B1F3A]"><div className="w-full max-w-[580px] rounded-2xl border border-[#e1e6e5] bg-white p-8 text-center shadow-sm"><p className="text-sm font-semibold tracking-widest text-[#087453]">MANSHYA</p><h1 className="mt-5 text-3xl font-semibold">Let’s get you back on track.</h1><p className="mt-4 text-base leading-7 text-[#52616c]">Something didn’t load as expected. Your saved application remains in your account. Please try again.</p>{message && <p role="alert" className="mt-4 text-sm text-[#b42330]">{message}</p>}<div className="mt-7 flex flex-wrap justify-center gap-3"><button onClick={retry} className="min-h-12 rounded-xl bg-[#14C38E] px-5 py-3 font-semibold">Try again</button><Link href="/" className="min-h-12 rounded-xl border border-[#e1e6e5] px-5 py-3">Back to home</Link><Link href="/contact" className="min-h-12 content-center px-3 underline">Get help</Link></div><button disabled={busy} className="mt-5 min-h-12 text-sm underline underline-offset-4 disabled:opacity-60" onClick={async () => {
    setBusy(true); setMessage('')
    try {
      const response = await fetch('/banking/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      if (!response.ok) throw new Error()
      window.dispatchEvent(new Event('manshya-session'))
      retry()
    } catch { setMessage('Unable to sign out right now. Please try again or return home.') }
    finally { setBusy(false) }
  }}>{busy ? 'Signing out…' : 'Sign out of the portal and retry'}</button></div></main>
}
