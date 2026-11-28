'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { supportTopics, validateSupport, type SupportValues } from '@/lib/support-validation'

const buttonClass = 'inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] transition hover:bg-[#42d3a7] disabled:cursor-wait disabled:opacity-60'
export default function SupportForm({ topic = 'General enquiry', onSaved }: { topic?: string; onSaved?: () => void }) {
  const [values, setValues] = useState<SupportValues>({ name: '', email: '', topic: supportTopics.includes(topic as typeof supportTopics[number]) ? topic : 'General enquiry', message: '', consent: false, website: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reference, setReference] = useState('')
  function patch(key: keyof SupportValues, value: string | boolean) { setValues(v => ({ ...v, [key]: value })); setErrors(e => ({ ...e, [key]: '' })) }
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('')
    const validation = validateSupport(values)
    setErrors(validation)
    if (Object.keys(validation).length) { setError('Please check the highlighted fields.'); return }
    setBusy(true)
    try {
      const response = await fetch('/banking/support', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) })
      const data = await response.json()
      if (!response.ok) { setErrors(data.errors ?? {}); throw new Error(data.error || 'Your request could not be sent.') }
      setReference(data.reference); onSaved?.()
    } catch (e) { setError(e instanceof Error ? e.message : 'Please check your connection and try again.') }
    finally { setBusy(false) }
  }
  if (reference) return <div role="status" className="rounded-2xl border border-[#59b494] bg-[var(--mint)] p-6">
    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface)] text-xl text-[var(--green)]">✓</span>
    <h3 className="mt-4 text-2xl font-semibold">Your request is in.</h3><p className="mt-3 text-sm leading-7 text-[var(--muted)]">Saved for authorised staff to review. Keep this reference:</p>
    <p className="mt-3 break-all font-mono text-lg font-semibold">{reference}</p><p className="mt-4 text-sm leading-6 text-[var(--muted)]">Requests made while signed in appear in your dashboard. No email has been sent; email delivery and response-time commitments are not configured.</p>
    <div className="mt-5 flex flex-wrap gap-3"><Link className={buttonClass} href="/dashboard">View dashboard</Link><button className="min-h-12 px-3 text-sm underline underline-offset-4" onClick={() => { setReference(''); setValues(v => ({ ...v, message: '', consent: false })) }}>Send another request</button></div>
  </div>
  return <form onSubmit={submit} noValidate className="space-y-5">
    <p className="text-sm leading-6 text-[var(--muted)]">Send an enquiry to the staff review queue. Do not include passwords, card numbers, identity documents, or other sensitive information.</p>
    {error && <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">{error}</p>}
    <div className="grid gap-5 sm:grid-cols-2">{[['name', 'Your name', 'text'], ['email', 'Email address', 'email']].map(([key, label, type]) => <div key={key}><label htmlFor={`support-${key}`} className="text-sm font-medium">{label} *</label><input id={`support-${key}`} name={key} autoComplete={key} type={type} required value={String(values[key as keyof SupportValues])} maxLength={key === 'name' ? 100 : 254} onChange={e => patch(key as keyof SupportValues, e.target.value)} aria-invalid={!!errors[key]} aria-describedby={`support-${key}-error`} className={`field mt-2 ${errors[key] ? '!border-[var(--danger)]' : ''}`} /><p id={`support-${key}-error`} className="mt-1 text-sm text-[var(--danger)]">{errors[key]}</p></div>)}</div>
    <div><label htmlFor="support-topic" className="text-sm font-medium">How can we help? *</label><select id="support-topic" className="field mt-2" value={values.topic} onChange={e => patch('topic', e.target.value)}>{supportTopics.map(x => <option key={x}>{x}</option>)}</select>{errors.topic && <p className="mt-1 text-sm text-[var(--danger)]">{errors.topic}</p>}</div>
    <div><label htmlFor="support-message" className="text-sm font-medium">Your message *</label><textarea id="support-message" className={`field mt-2 min-h-36 resize-y ${errors.message ? '!border-[var(--danger)]' : ''}`} value={values.message} onChange={e => patch('message', e.target.value)} required minLength={10} maxLength={3000} aria-invalid={!!errors.message} aria-describedby="support-message-help" /><p id="support-message-help" className={`mt-1 text-sm ${errors.message ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`}>{errors.message || `${values.message.length}/3,000 characters`}</p></div>
    <div className="hidden" aria-hidden="true"><label htmlFor="support-website">Leave this blank</label><input id="support-website" tabIndex={-1} autoComplete="off" value={values.website} onChange={e => patch('website', e.target.value)} /></div>
    <label className="flex min-h-12 items-start gap-3 text-sm leading-6"><input type="checkbox" checked={values.consent} onChange={e => patch('consent', e.target.checked)} className="mt-1" />I agree that this request and my contact details may be stored for authorised staff to review.</label>{errors.consent && <p className="text-sm text-[var(--danger)]">{errors.consent}</p>}
    <button className={buttonClass} type="submit" disabled={busy}>{busy ? 'Sending securely…' : 'Send request →'}</button>
  </form>
}
export function ContactPage() {
  return <section className="bg-[var(--soft)]"><div className="section"><p className="eyebrow">HELP THAT MEETS YOU WHERE YOU ARE</p><h1 className="mt-4 text-[40px] leading-tight font-semibold tracking-[-1.5px] md:text-[56px]">Let’s talk.</h1><p className="mt-5 max-w-[650px] text-lg leading-8 text-[var(--muted)]">Questions about your application, business banking, or something else? Start here.</p><div className="mt-10 grid items-start gap-8 md:grid-cols-[.7fr_1.3fr]"><aside className="rounded-2xl bg-[#0B1F3A] p-7 text-white"><h2 className="text-2xl font-semibold">A person when you need one.</h2><p className="mt-4 text-sm leading-7 text-[#c3d2de]">Your request is saved to a private staff review queue. If you sign in before sending, you can follow its status in your dashboard.</p><div className="mt-7 space-y-4 border-t border-[#3a4f65] pt-6"><Link href="/login" className="block min-h-11 text-sm text-[#6ce0b9] underline underline-offset-4">Log in to track requests ↗</Link><Link href="/security" className="block min-h-11 text-sm text-[#6ce0b9] underline underline-offset-4">Visit the Security centre ↗</Link><Link href="/help" className="block min-h-11 text-sm text-[#6ce0b9] underline underline-offset-4">Explore help topics ↗</Link></div><p className="mt-6 text-sm leading-6 text-[#c3d2de]">Phone: <a href="tel:+260955548500" className="underline underline-offset-4">+260 955 548 500</a><br />Visit: iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia.<br />Complaints: choose “Complaint” as the topic and we will guide you through the next steps.</p></aside><div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-8"><h2 className="mb-6 text-2xl font-semibold">How can we help?</h2><SupportForm /></div></div></div></section>
}
