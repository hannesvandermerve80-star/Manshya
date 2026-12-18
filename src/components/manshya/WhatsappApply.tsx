'use client'

import { useEffect, useState } from 'react'

/** Offers "Apply on WhatsApp" only when the bank's WhatsApp number is connected. Nothing is shown otherwise. */
export default function WhatsappApply() {
  const [link, setLink] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    fetch('/whatsapp-api/status', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(d => { if (alive && d?.botReady && typeof d.link === 'string') setLink(d.link) }).catch(() => undefined)
    return () => { alive = false }
  }, [])
  if (!link) return null
  return (
    <div className="mt-6 rounded-xl border border-[var(--line)] bg-[var(--soft)] p-5">
      <p className="text-sm font-semibold">Prefer WhatsApp?</p>
      <p className="mt-1 text-sm leading-6 text-[var(--muted)]">Apply in a chat on your phone. You send your details, a photo of your ID, proof of address and a selfie. Your application then continues online, with the same review as on this page.</p>
      <a href={link} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] hover:bg-[#42d3a7]">Apply on WhatsApp<span className="sr-only"> (opens WhatsApp in a new tab)</span></a>
      <p className="mt-3 text-xs leading-5 text-[var(--muted)]">WhatsApp is operated by Meta. Photos you send pass through it. Zambian (+260) numbers only for now. South African applicants can apply on the website.</p>
    </div>
  )
}
