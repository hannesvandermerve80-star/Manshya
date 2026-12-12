'use client'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

/** Forms for the teller page. Every rule is enforced on the server (src/lib/teller.ts); this only sends the request. */
export function TellerAction({ operation, fields, label, extra, base = '/staff/teller' }: { operation: string; label: string; base?: string; extra?: Record<string, string>; fields: { name: string; label: string; type?: 'text' | 'select'; options?: [string, string][]; placeholder?: string }[] }) {
  const router = useRouter()
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  return <form className="mt-3 grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(160px,1fr))]" onSubmit={e => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget).entries())
    start(async () => {
      const res = await fetch(`${base}/${operation}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...extra, ...data }) })
      const body = await res.json().catch(() => ({}))
      setMessage(res.ok ? { ok: true, text: body.status === 'pending-approval' ? `Recorded${body.reference ? ` ${body.reference}` : ''}: waiting for a second person to approve.` : 'Done.' } : { ok: false, text: body.error ?? 'Something went wrong.' })
      if (res.ok) router.refresh()
    })
  }}>
    {fields.map(f => <label key={f.name} className="grid gap-1 text-sm"><span className="text-[var(--muted)]">{f.label}</span>
      {f.type === 'select'
        ? <select name={f.name} className="rounded-xl border border-[var(--line)] px-3 py-2">{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : <input name={f.name} placeholder={f.placeholder} className="rounded-xl border border-[var(--line)] px-3 py-2" />}
    </label>)}
    <div className="flex items-end"><button disabled={pending} className="rounded-full bg-[var(--green)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{pending ? 'Working…' : label}</button></div>
    {message && <p className={`text-sm sm:col-span-full ${message.ok ? 'text-[var(--green)]' : 'text-[var(--danger)]'}`}>{message.text}</p>}
  </form>
}
