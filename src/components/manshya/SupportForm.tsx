'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { supportTopics, validateSupport, type SupportValues } from '@/lib/support-validation'
import { Banner, Field, SelectField } from './banking-ui'
import { signInAgain, signOutAndBack, takeDraft } from './draft'

const buttonClass = 'inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14C38E] px-5 py-3 text-sm font-semibold text-[#0B1F3A] transition hover:bg-[#42d3a7] disabled:cursor-wait disabled:opacity-60'
/** With signedIn, the customer's name and email come from their account: the form does not ask for them. */
export default function SupportForm({ topic = 'General enquiry', onSaved, signedIn = false, customerId }: { topic?: string; onSaved?: () => void; signedIn?: boolean; customerId?: number | string }) {
  const [values, setValues] = useState<SupportValues>({ name: '', email: '', topic: supportTopics.includes(topic as typeof supportTopics[number]) ? topic : 'General enquiry', message: '', consent: false, website: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [reference, setReference] = useState(''), [sessionEnded, setSessionEnded] = useState(false), [wrongCustomer, setWrongCustomer] = useState(false)
  // A draft kept when the session ended comes back after signing in again.
  useEffect(() => { if (!signedIn || customerId === undefined) return; const d = takeDraft<SupportValues>('support', customerId); if (d) setValues(v => ({ ...v, topic: d.topic ?? v.topic, message: d.message ?? v.message })) }, [signedIn, customerId])
  function patch(key: keyof SupportValues, value: string | boolean) { setValues(v => ({ ...v, [key]: value })); setErrors(e => ({ ...e, [key]: '' })) }
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setSessionEnded(false); setWrongCustomer(false)
    const validation = validateSupport(signedIn ? { ...values, name: 'Signed in', email: 'signed-in@manshya.invalid' } : values)
    setErrors(validation)
    if (Object.keys(validation).length) { setError('Please check the highlighted fields.'); return }
    setBusy(true)
    try {
      const response = await fetch('/banking/support', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...values, signedIn, customerId }) })
      const data = await response.json()
      if (data.sessionEnded) setSessionEnded(true)
      if (data.wrongCustomer) setWrongCustomer(true)
      if (!response.ok) { setErrors(data.errors ?? {}); throw new Error(data.error || 'Your request could not be sent.') }
      setReference(data.reference); onSaved?.()
    } catch (e) { setError(e instanceof Error ? e.message : 'Please check your connection and try again.') }
    finally { setBusy(false) }
  }
  if (reference) return <div role="status" className="rounded-2xl border border-[#59b494] bg-[var(--mint)] p-6">
    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--surface)] text-xl text-[var(--green)]">✓</span>
    <h3 className="mt-4 text-2xl font-semibold">Your request is in.</h3><p className="mt-3 text-sm text-[var(--muted)]">Reference:</p>
    <p className="mt-3 break-all font-mono text-lg font-semibold">{reference}</p><p className="mt-3 text-sm text-[var(--muted)]">Sign in before sending to track requests.</p>
    <div className="mt-5 flex flex-wrap gap-3"><Link className={buttonClass} href="/dashboard">View dashboard</Link><button className="min-h-12 px-3 text-sm underline underline-offset-4" onClick={() => { setReference(''); setValues(v => ({ ...v, message: '', consent: false })) }}>Send another request</button></div>
  </div>
  return <form onSubmit={submit} noValidate className="space-y-5">
    <p className="text-sm text-[var(--muted)]">Never include passwords, card numbers or ID document details.</p>
    {sessionEnded && <Banner tone="error">Your session ended. <button type="button" className="font-semibold underline" onClick={() => { if (customerId === undefined || !signInAgain('support', customerId, { topic: values.topic, message: values.message }, 'insurance')) { setSessionEnded(false); setError('Your message could not be kept. Copy it, then sign in again.') } }}>Sign in again</button> to send this. Your message is kept.</Banner>}
    {wrongCustomer && <Banner tone="error">You are signed in as someone else now. <button type="button" className="font-semibold underline" onClick={() => { if (customerId === undefined) return; void signOutAndBack('support', customerId, { topic: values.topic, message: values.message }, 'insurance').then(ok => { if (!ok) { setWrongCustomer(false); setError('Could not sign out. Copy your message, then sign out from Profile.') } }) }}>Sign out</button>, then sign in to your account. Your message is kept for you.</Banner>}
    {error && !sessionEnded && !wrongCustomer && <p role="alert" className="rounded-xl border border-[var(--danger)] p-4 text-sm text-[var(--danger)]">{error}</p>}
    {!signedIn && <div className="grid gap-5 sm:grid-cols-2"><Field id="support-name" label="Name" value={values.name} onChange={v => patch('name', v)} error={errors.name} maxLength={100} autoComplete="name" /><Field id="support-email" type="email" label="Email" value={values.email} onChange={v => patch('email', v)} error={errors.email} maxLength={254} autoComplete="email" /></div>}
    <SelectField id="support-topic" label="Topic" value={values.topic} onChange={v => patch('topic', v)} error={errors.topic}>{supportTopics.map(x => <option key={x} value={x}>{x}</option>)}</SelectField>
    <div><label htmlFor="support-message" className="sr-only">Message</label><textarea id="support-message" placeholder="Message" className={`field min-h-36 resize-y ${errors.message ? '!border-[var(--danger)]' : ''}`} value={values.message} onChange={e => patch('message', e.target.value)} required minLength={10} maxLength={3000} aria-invalid={!!errors.message} aria-describedby={errors.message ? 'support-message-error' : undefined} />{errors.message && <p id="support-message-error" className="mt-1.5 px-1 text-sm text-[var(--danger)]">{errors.message}</p>}</div>
    <div className="hidden" aria-hidden="true"><label htmlFor="support-website">Leave this blank</label><input id="support-website" tabIndex={-1} autoComplete="off" value={values.website} onChange={e => patch('website', e.target.value)} /></div>
    <label className="flex min-h-12 items-start gap-3 text-sm leading-6"><input type="checkbox" checked={values.consent} onChange={e => patch('consent', e.target.checked)} className="mt-1" />I agree my request and contact details may be stored for review.</label>{errors.consent && <p className="text-sm text-[var(--danger)]">{errors.consent}</p>}
    <button className={buttonClass} type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
  </form>
}
export function ContactPage() {
  return <section className="bg-[var(--soft)]"><div className="section"><p className="eyebrow">HELP THAT MEETS YOU WHERE YOU ARE</p><h1 className="mt-4 text-[40px] leading-tight font-semibold tracking-[-1.5px] md:text-[56px]">Let’s talk.</h1><p className="mt-5 max-w-[650px] text-lg leading-8 text-[var(--muted)]">Questions about your application, business banking, or something else? Start here.</p><div className="mt-10 grid items-start gap-8 md:grid-cols-[.7fr_1.3fr]"><aside className="rounded-2xl bg-[#0B1F3A] p-7 text-white"><h2 className="text-2xl font-semibold">A person when you need one.</h2><p className="mt-4 text-sm leading-7 text-[#c3d2de]">Your request is saved to a private staff review queue. If you sign in before sending, you can follow its status in your dashboard.</p><div className="mt-7 space-y-4 border-t border-[#3a4f65] pt-6"><Link href="/login" className="block min-h-11 text-sm text-[#6ce0b9] underline underline-offset-4">Log in to track requests ↗</Link><Link href="/security" className="block min-h-11 text-sm text-[#6ce0b9] underline underline-offset-4">Visit the Security centre ↗</Link><Link href="/help" className="block min-h-11 text-sm text-[#6ce0b9] underline underline-offset-4">Explore help topics ↗</Link></div><p className="mt-6 text-sm leading-6 text-[#c3d2de]">Phone: <a href="tel:+260955548500" className="underline underline-offset-4">+260 955 548 500</a><br />Visit: iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia.<br />Complaints: choose “Complaint” as the topic and we will guide you through the next steps.</p></aside><div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-8"><h2 className="mb-6 text-2xl font-semibold">How can we help?</h2><SupportForm /></div></div></div></section>
}
