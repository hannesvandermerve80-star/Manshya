'use client'

import { MARKET_INFO } from '@/lib/market'
import { useEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { accountOptions, applicationFields, emptyApplication, validateApplication, type ApplicationValues } from '@/lib/application-validation'
import { KYC_RULES, MAX_OWNERS, OWNERSHIP_THRESHOLD, documentLabels, type BeneficialOwner } from '@/lib/kyc'
import AccountSecurity, { ProfileEditor } from './AccountSecurity'
import SupportForm from './SupportForm'
import VerifyStep from './VerifyStep'
import SelfieCapture from './SelfieCapture'
import WhatsappApply from './WhatsappApply'
import { ForgotPassword } from './BankingExtras'
import AccountDashboard from './AccountDashboard'
import type { Application, ApplicationDocument, SupportRequest, User } from '@/payload-types'

type DocumentView = Pick<ApplicationDocument, 'id' | 'filename' | 'kind' | 'filesize' | 'createdAt'>
type Verification = { required?: boolean; emailVerified: boolean; phoneVerified: boolean; verifiedPhone: string | null }
type Session = { verification?: Verification; user: Pick<User, 'id' | 'name' | 'email'> | null; application: Application | null; documents: DocumentView[]; requests?: Pick<SupportRequest, 'id' | 'reference' | 'topic' | 'message' | 'status' | 'reply' | 'createdAt'>[] }
type ApiResult = { error?: string; errors?: Record<string, string>; ok?: boolean }
const steps = ['Choose account', 'About you', 'Your finances', 'Documents', 'Verify & selfie', 'Review & submit']
const stepFields = [
  ['jurisdiction', 'accountType'], ['fullName', 'phone', 'birthDate', 'nationality', 'idType', 'idNumber', 'address', 'city', 'province'],
  ['employment', 'sourceOfFunds', 'monthlyIncome', 'politicallyExposed', 'sourceOfWealth', 'beneficialOwners'], [], [], ['termsAccepted', 'privacyAccepted'],
]
function Glyph({ kind = 'shield', large = false }: { kind?: 'shield' | 'arrow' | 'check' | 'file' | 'upload' | 'bank'; large?: boolean }) {
  const paths = {
    shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" /><path d="m8 12 3 3 5-6" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    file: <><path d="M14 3H5v18h14V8l-5-5ZM14 3v5h5M8 12h8M8 16h6" /></>,
    upload: <><path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6" /></>,
    bank: <><path d="m3 9 9-6 9 6H3Zm2 2v7m7-7v7m7-7v7M3 21h18" /></>,
  }
  return <svg aria-hidden="true" width={large ? 30 : 20} height={large ? 30 : 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">{paths[kind]}</svg>
}
function Action({ children, onClick, type = 'button', disabled = false, secondary = false }: { children: ReactNode; onClick?: () => void; type?: 'submit' | 'button'; disabled?: boolean; secondary?: boolean }) {
  return <button type={type} onClick={onClick} disabled={disabled} className={`inline-flex min-h-12 items-center justify-center gap-3 rounded-xl px-5 py-3 text-sm font-semibold transition duration-200 enabled:hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 ${secondary ? 'border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--soft)]' : 'bg-[#14C38E] text-[#0B1F3A] hover:bg-[#42d3a7]'}`}>{children}</button>
}
function Notice({ children }: { children: ReactNode }) {
  return <div className="flex gap-3 rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4 text-sm leading-6 text-[var(--muted)]"><Glyph /> <div>{children}</div></div>
}
function Field({ label, name, value, onChange, error, type = 'text', options, hint, required = true }: { label: string; name: string; value: string | number; onChange: (v: string) => void; error?: string; type?: string; options?: readonly string[]; hint?: string; required?: boolean }) {
  const props = { id: name, name, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange(e.target.value), required, 'aria-invalid': !!error, 'aria-describedby': `${name}-help`, className: `field mt-2 ${error ? '!border-[#c43240]' : ''}` }
  return <div><label htmlFor={name} className="text-sm font-medium">{label}{required && <span className="ml-1 text-[var(--muted)]" aria-hidden="true">*</span>}</label>{options ? <select {...props}>{options.map(x => <option key={x}>{x}</option>)}</select> : <input {...props} type={type} autoComplete={name === 'fullName' || name === 'name' ? 'name' : name === 'email' ? 'email' : name === 'password' ? 'current-password' : name === 'phone' ? 'tel' : name === 'address' ? 'street-address' : name === 'city' ? 'address-level2' : undefined} min={type === 'number' ? 0 : undefined} step={type === 'number' ? '.01' : undefined} maxLength={name === 'password' ? 128 : 250} />}<p id={`${name}-help`} className={`mt-1.5 min-h-5 text-sm ${error ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`}>{error ? `Error: ${error}` : hint}</p></div>
}

/** Business applications: everyone who owns 25% or more, or controls the business. */
function OwnersEditor({ owners, idTypes, onChange, errors }: { owners: BeneficialOwner[]; idTypes: readonly string[]; onChange: (o: BeneficialOwner[]) => void; errors: Record<string, string> }) {
  const set = (i: number, patch: Partial<BeneficialOwner>) => onChange(owners.map((o, k) => (k === i ? { ...o, ...patch } : o)))
  return <fieldset className="mt-5 rounded-xl bg-[var(--soft)] p-5">
    <legend className="px-1 text-sm font-medium">Owners and controllers</legend>
    <p className="text-sm leading-6 text-[var(--muted)]">Everyone who owns {OWNERSHIP_THRESHOLD}% or more of the business, and anyone who controls it.</p>
    {errors.beneficialOwners && <p role="alert" className="mt-2 text-sm text-[#c43240]">{errors.beneficialOwners}</p>}
    {owners.map((o, i) => <div key={i} className="mt-4 grid gap-x-5 gap-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:grid-cols-2">
      <Field label="Full name" name={`bo-${i}-name`} value={o.fullName ?? ''} onChange={v => set(i, { fullName: v })} error={errors[`beneficialOwners.${i}.fullName`]} />
      <Field label="Nationality" name={`bo-${i}-nat`} value={o.nationality ?? ''} onChange={v => set(i, { nationality: v })} error={errors[`beneficialOwners.${i}.nationality`]} />
      <Field label="Identity document" name={`bo-${i}-idt`} value={o.idType ?? idTypes[0]} onChange={v => set(i, { idType: v })} options={idTypes} error={errors[`beneficialOwners.${i}.idType`]} />
      <Field label="Document number" name={`bo-${i}-idn`} value={o.idNumber ?? ''} onChange={v => set(i, { idNumber: v })} error={errors[`beneficialOwners.${i}.idNumber`]} />
      <Field label="Share (%)" name={`bo-${i}-pct`} type="number" value={o.ownershipPercent ?? 0} onChange={v => set(i, { ownershipPercent: +v })} error={errors[`beneficialOwners.${i}.ownershipPercent`]} />
      <Field label="Role" name={`bo-${i}-ctl`} value={o.control ?? 'shareholder'} onChange={v => set(i, { control: v })} options={['shareholder', 'director', 'other-control']} error={errors[`beneficialOwners.${i}.control`]} />
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={!!o.politicallyExposed} onChange={e => set(i, { politicallyExposed: e.target.checked })} />Politically exposed person</label>
      <button type="button" className="min-h-11 justify-self-start text-sm font-semibold text-[#c43240]" onClick={() => onChange(owners.filter((_, k) => k !== i))}>Remove</button>
    </div>)}
    {owners.length < MAX_OWNERS && <button type="button" className="mt-4 min-h-11 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-semibold" onClick={() => onChange([...owners, { idType: idTypes[0], control: 'shareholder', ownershipPercent: 0, politicallyExposed: false }])}>Add an owner</button>}
  </fieldset>
}

export default function BankingPortal({ mode }: { mode: string }) {
  const router = useRouter()
  const [session, setSession] = useState<Session>({ user: null, application: null, documents: [] })
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')
  const [values, setValues] = useState<ApplicationValues>({ ...emptyApplication })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [forgot, setForgot] = useState(false), [step, setStep] = useState(0), [authMode, setAuthMode] = useState(mode === 'Login' ? 'login' : 'signup')
  const [credentials, setCredentials] = useState({ name: '', email: '', password: '' })
  const [uploading, setUploading] = useState<string | null>(null), [dragging, setDragging] = useState<string | null>(null)
  const [tab, setTab] = useState('Accounts'), [search, setSearch] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const patch = <K extends keyof ApplicationValues>(key: K, value: ApplicationValues[K]) => { setValues(v => ({ ...v, [key]: value })); setErrors(e => ({ ...e, [key]: '' })); setMessage('') }
  async function loadSession(hydrate = true) {
    const response = await fetch('/banking/session', { cache: 'no-store', credentials: 'same-origin' })
    const data = await response.json()
    if (!response.ok || data.error) throw new Error(data.error || 'Unable to load your application.')
    setSession(data)
    if (hydrate && data.application) {
      const next = { ...emptyApplication }
      for (const key of applicationFields) {
        const val = data.application[key]
        if (val !== null && val !== undefined) Object.assign(next, { [key]: val })
      }
      setValues(next)
    } else if (hydrate && data.user) setValues(v => ({ ...v, fullName: data.user.name }))
    return data as Session
  }
  useEffect(() => { let alive = true; loadSession().catch(e => { if (alive) setError(e.message) }).finally(() => { if (alive) setLoading(false) }); return () => { alive = false } }, [])
  useEffect(() => {
    const update = () => { const key = window.location.hash.slice(1); if (key === 'security') setTab('Security'); if (key === 'requests') setTab('Requests') }; update(); window.addEventListener('hashchange', update); return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }) }, [step, tab])
  async function request(operation: string, body?: object | FormData) {
    const response = await fetch(`/banking/${operation}`, { method: 'POST', credentials: 'same-origin', headers: body instanceof FormData ? undefined : { 'Content-Type': 'application/json' }, body: body instanceof FormData ? body : JSON.stringify(body ?? {}) })
    const data: ApiResult = await response.json()
    if (!response.ok || data.error) { if (data.errors) setErrors(data.errors); throw new Error(data.error || 'Please try again.') }
    return data
  }
  async function authenticate(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setErrors({})
    try {
      await request(authMode, credentials)
      await loadSession()
      setCredentials({ name: '', email: '', password: '' })
      window.dispatchEvent(new Event('manshya-session'))
      setMessage(authMode === 'signup' ? 'Your login has been created. Let’s build your application.' : 'Welcome back. Your application is ready.')
      if (mode === 'Login') router.push('/dashboard')
      router.refresh()
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to sign in.') }
    finally { setBusy(false) }
  }
  async function save(next = false) {
    setBusy(true); setError(''); setErrors({})
    try {
      if (next) {
        const allErrors = validateApplication(values, true)
        const stepErrors = Object.fromEntries(Object.entries(allErrors).filter(([key]) => stepFields[step].includes(key.split('.')[0])))
        if (Object.keys(stepErrors).length) { setErrors(stepErrors); throw new Error('Check the highlighted fields before continuing.') }
        if (step === 3 && (!session.documents.some(d => d.kind === 'identity') || !session.documents.some(d => d.kind === 'address'))) throw new Error('Please upload an identity document and proof of address.')
        if (step === 4) {
          const v = session.verification
          if (v?.required !== false && !v?.emailVerified) throw new Error('Confirm your email address with the code we send you.')
          if (v?.required !== false && (!v?.phoneVerified || v.verifiedPhone !== values.phone.replace(/[ ()-]/g, ''))) throw new Error('Confirm your mobile number with the code we send you.')
          if (!session.documents.some(d => d.kind === 'selfie')) throw new Error('Take a selfie to continue.')
        }
      }
      await request('save', values)
      await loadSession(false)
      setMessage('Draft saved securely. You can return to it after signing in.')
      if (next) { setStep(Math.min(step + 1, 5)); headingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to save your application.') }
    finally { setBusy(false) }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (step < 5) { await save(true); return }
    setBusy(true); setError(''); setErrors({})
    try { await request('submit', values); await loadSession(); setMessage('Application submitted. Your application reference has been generated.'); router.push('/dashboard'); router.refresh() }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to submit.') }
    finally { setBusy(false) }
  }
  async function upload(file: File | undefined, kind: string) {
    if (!file) return
    setError(''); setMessage('')
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024 || !file.size) { setError('Choose a non-empty PDF, JPG, or PNG file no larger than 5 MB.'); return }
    setUploading(kind)
    try {
      if (!session.application) await request('save', values)
      const body = new FormData(); body.append('file', file); body.append('kind', kind)
      await request('upload', body)
      await loadSession(false)
      setMessage(`${kind === 'identity' ? 'Identity document' : kind === 'address' ? 'Proof of address' : 'Supporting document'} uploaded securely.`)
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed. Try again.') }
    finally { setUploading(null); setDragging(null) }
  }
  async function signOut() {
    setBusy(true); setError('')
    try { await request('logout'); window.dispatchEvent(new Event('manshya-session')); setSession({ user: null, application: null, documents: [] }); router.push('/login'); router.refresh() }
    catch { setError('Unable to sign out. Please try again.') }
    finally { setBusy(false) }
  }
  const submitted = !!session.application && !['draft', 'needs-information'].includes(session.application.status || 'draft')
  const isDashboard = !!session.user && (mode === 'Dashboard' || submitted)
  const title = loading ? 'Your next chapter starts here.' : !session.user ? authMode === 'login' ? 'Welcome back.' : 'A better beginning for your money.' : isDashboard ? `Hello, ${session.user.name.split(' ')[0]}.` : steps[step]
  const rules = KYC_RULES[values.jurisdiction === 'ZA' ? 'ZA' : 'ZM']
  const currencyName = values.jurisdiction === 'ZA' ? 'South African rand (ZAR)' : 'Zambian kwacha (ZMW)'
  const pm = MARKET_INFO[(session.application?.jurisdiction ?? values.jurisdiction) === 'ZA' ? 'ZA' : 'ZM']
  const documents = <div className="space-y-4">
    {!submitted && <div className="grid gap-4 sm:grid-cols-2">{([
      ['identity', 'Identity document', `${rules.idTypes.join(' or ')}. Include both sides where applicable.`],
      ['address', 'Proof of address', 'A utility bill, bank statement, or another official document showing your address, 3 months old or newer.'],
      ...(values.accountType === 'Business' ? [
        ['business-registration', documentLabels['business-registration'], 'Issued by PACRA (Zambia) or CIPC (South Africa).'],
        ['ownership', documentLabels.ownership, 'Everyone who owns or controls 25% or more of the business, with their share.'],
      ] : []),
    ] as [string, string, string][]).map(([kind, label, help]) => {
      const count = session.documents.filter(d => d.kind === kind).length
      return <div key={kind} onDragOver={e => { e.preventDefault(); setDragging(kind) }} onDragLeave={() => setDragging(null)} onDrop={e => { e.preventDefault(); if (!uploading) void upload(e.dataTransfer.files[0], kind) }} className={`relative rounded-2xl border-2 border-dashed p-6 transition ${dragging === kind ? 'border-[#07855f] bg-[var(--mint)]' : count ? 'border-[#58b395] bg-[var(--mint)]' : 'border-[var(--line)] bg-[var(--soft)]'}`}>
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface)] text-[var(--green)]"><Glyph kind={count ? 'check' : 'upload'} /></span><h3 className="mt-4 text-base font-semibold">{label} <span className="text-[var(--muted)]">*</span></h3><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{help}</p><p className="mt-3 text-sm font-medium">{count ? `${count} uploaded` : 'PDF, JPG or PNG · max 5 MB'}</p>
        <label className={`mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--green)] ${uploading ? 'pointer-events-none opacity-60' : ''}`}>{uploading === kind ? 'Uploading…' : count ? 'Add another file' : 'Choose a file'}<input type="file" aria-label={`Upload ${label.toLowerCase()}`} className="sr-only" accept=".pdf,.jpg,.jpeg,.png" disabled={!!uploading || busy} onChange={e => { void upload(e.target.files?.[0], kind); e.target.value = '' }} /></label><p className="mt-3 text-sm text-[var(--muted)]">or drag and drop here</p>
      </div>
    })}</div>}
    <Notice>Your files are stored privately and are visible only to you and authorised Manshya staff. Accepted: PDF, JPG or PNG, up to 5 MB each.</Notice>
    <div className="mt-6"><h3 className="text-base font-semibold">Your uploaded documents <span className="font-normal text-[var(--muted)]">({session.documents.length}/10)</span></h3>{!session.documents.length ? <div className="mt-4 rounded-xl border border-[var(--line)] p-6 text-sm text-[var(--muted)]">No documents yet. Upload your identity document and proof of address above.</div> : <ul className="mt-3 divide-y divide-[var(--line)]">{session.documents.map(d => <li key={d.id} className="flex items-center gap-3 py-4"><span className="rounded-xl bg-[var(--soft)] p-3"><Glyph kind="file" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{d.kind === 'identity' ? 'Identity document' : d.kind === 'address' ? 'Proof of address' : 'Supporting document'}</p><p className="mt-1 truncate text-sm text-[var(--muted)]">{d.filename} · {Math.max(1, Math.ceil((d.filesize ?? 0) / 1024))} KB</p></div><span className="flex items-center gap-1.5 text-sm text-[var(--green)]"><Glyph kind="check" />Uploaded</span></li>)}</ul>}</div>
  </div>
  return <section className="bg-[var(--soft)]">
    <div className="section !py-8 sm:!py-12">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-sm text-[var(--muted)]"><Link href="/" className="min-h-11 content-center hover:text-[var(--green)]">Home</Link><span>/</span><span>{isDashboard ? 'Your dashboard' : mode === 'Login' ? 'Log in' : 'Open an account'}</span></div>{session.user && <div className="flex items-center gap-2"><button disabled={busy} onClick={async () => { setBusy(true); setError(''); try { await loadSession(false); setMessage('Your dashboard is up to date.') } catch (e) { setError(e instanceof Error ? e.message : 'Unable to refresh.') } finally { setBusy(false) } }} className="min-h-11 rounded-lg border border-[var(--line)] px-3 text-sm font-semibold">Refresh</button><button disabled={busy} onClick={signOut} className="min-h-11 rounded-lg px-3 text-sm font-semibold underline underline-offset-4">Log out</button></div>}</div>
      <div className={`grid items-start gap-8 ${isDashboard ? 'md:grid-cols-[200px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)]' : 'md:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]'}`}>
        <aside className={`overflow-hidden rounded-2xl bg-[#0B1F3A] text-white ${isDashboard ? 'p-4 md:p-5' : 'hidden p-6 md:block xl:p-8'}`}>
          <span className={`mb-6 h-12 w-12 items-center justify-center rounded-xl border border-[#34566a] bg-[#17384a] text-[#5be0b2] ${isDashboard ? 'hidden md:flex' : 'flex'}`}><Glyph kind="bank" large /></span>
          <p className={`text-xs font-semibold tracking-[2px] text-[#6ce0b9] ${isDashboard ? 'hidden md:block' : ''}`}>{isDashboard ? 'YOUR BANKING SPACE' : 'YOUR NEXT CHAPTER'}</p>
          <h2 className={`mt-4 text-[28px] leading-tight font-semibold tracking-[-1px] ${isDashboard ? 'hidden md:block' : ''}`}>{isDashboard ? 'Everything in one place.' : 'Banking that begins with you.'}</h2>
          {isDashboard ? <nav aria-label="Dashboard sections" className="grid grid-cols-2 gap-2 md:mt-7 md:block md:space-y-2">{['Accounts', 'Overview', 'Application', 'Documents', 'Profile', 'Security', 'Requests'].map((x, i) => <button key={x} aria-current={tab === x ? 'page' : undefined} onClick={() => setTab(x)} className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-4 text-start text-sm transition ${tab === x ? 'bg-[#14C38E] font-semibold text-[#0B1F3A]' : 'text-[#dce8ed] hover:bg-[#1d354c]'}`}><Glyph kind={x === 'Documents' ? 'file' : x === 'Accounts' || x === 'Overview' ? 'bank' : 'shield'} />{x}</button>)}</nav> : <><p className="mt-4 text-sm leading-7 text-[#c3d2de]">One account. More possibilities. A clear application, with you in control at every step.</p><ol className="mt-8 space-y-5">{steps.map((x, i) => <li key={x} className={`flex items-center gap-3 text-sm ${session.user && step === i ? 'font-semibold text-white' : 'text-[#c3d2de]'}`}><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm ${session.user && step >= i ? 'border-[#14C38E] bg-[#14C38E] text-[#0B1F3A]' : 'border-[#50647a]'}`}>{session.user && step > i ? <Glyph kind="check" /> : i + 1}</span>{x}</li>)}</ol><div className="mt-9 border-t border-[#32465d] pt-6"><div className="flex items-center gap-2 text-sm text-[#6ce0b9]"><Glyph /> Your information, protected</div><p className="mt-3 text-sm leading-6 text-[#c3d2de]">Applications and documents are private to your login and authorised staff.</p></div></>}
          <div className="mt-8 hidden rounded-xl border border-[#40566c] p-4 text-sm leading-6 text-[#c3d2de] md:block">{pm.regulator} Your application is recorded now and reviewed by our team.</div>
        </aside>
        <div className="min-w-0">
          <div className="mb-7 flex flex-wrap items-start justify-between gap-4"><div><p className="eyebrow">{isDashboard ? 'YOUR MONEY. YOUR NEXT MOVE.' : session.user ? `STEP ${step + 1} OF 6 · OPEN AN ACCOUNT` : 'WELCOME TO MANSHYA'}</p><h1 ref={headingRef} tabIndex={-1} className="mt-3 text-[32px] leading-tight font-semibold tracking-[-1px] outline-none sm:text-[40px]">{title}</h1><p className="mt-3 max-w-[650px] text-base leading-7 text-[var(--muted)]">{isDashboard ? 'Your application, documents, and account details—all in one place.' : !session.user ? 'A few details today. A world of possibilities ahead.' : 'Take your time. Save your progress and come back whenever you’re ready.'}</p></div>{isDashboard && <span className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm text-[var(--muted)]">{pm.name} · {pm.currency}</span>}</div>
          {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d67a80] bg-[var(--surface)] p-4 text-sm text-[var(--danger)]"><span>Error: {error}</span>{loading === false && !session.user && <button className="min-h-11 underline" onClick={() => { setLoading(true); loadSession().catch(e => setError(e.message)).finally(() => setLoading(false)) }}>Retry connection</button>}</div>}
          {message && <div role="status" className="mb-5 flex gap-3 rounded-xl border border-[#59b494] bg-[var(--mint)] p-4 text-sm text-[var(--green)]"><Glyph kind="check" />{message}</div>}
          {loading ? <div role="status" className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8"><span className="mr-3 inline-block h-4 w-4 animate-spin rounded-full border-2 border-[var(--line)] border-t-[#07855f]" />Connecting to your secure application…</div> :
          !session.user ? <div className="max-w-[700px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-9"><div className="flex gap-2 rounded-xl bg-[var(--soft)] p-1" role="tablist" aria-label="Account access" onKeyDown={e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const next = e.key === 'Home' ? 'signup' : e.key === 'End' ? 'login' : authMode === 'login' ? 'signup' : 'login'; setAuthMode(next); const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'); tabs[next === 'signup' ? 0 : 1]?.focus() } }}>{['signup', 'login'].map(x => <button role="tab" aria-selected={authMode === x} key={x} onClick={() => { setAuthMode(x); setForgot(false); setErrors({}); setError('') }} className={`min-h-12 flex-1 rounded-lg text-sm font-semibold transition ${authMode === x ? 'bg-[var(--surface)] shadow-sm' : 'text-[var(--muted)]'}`}>{x === 'signup' ? 'Create your login' : 'Log in'}</button>)}</div><h2 className="mt-7 text-2xl font-semibold">{authMode === 'signup' ? 'Let’s start with you.' : 'Good to see you again.'}</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{authMode === 'signup' ? 'Create a login to keep your application and documents in one secure place.' : 'Sign in to continue your application or view your dashboard.'}</p>{authMode === 'signup' && !forgot && <WhatsappApply />}{forgot ? <ForgotPassword onBack={() => setForgot(false)} /> : <><form onSubmit={authenticate} className="mt-7 space-y-3">{authMode === 'signup' && <Field label="Full name" name="name" value={credentials.name} onChange={name => setCredentials(v => ({ ...v, name }))} error={errors.name} />}<Field label="Email address" name="email" type="email" value={credentials.email} onChange={email => setCredentials(v => ({ ...v, email }))} error={errors.email} /><Field label="Password" name="password" type="password" value={credentials.password} onChange={password => setCredentials(v => ({ ...v, password }))} error={errors.password} hint="Use 12–128 characters. Never reuse your real banking password." /><div className="pt-2"><Action type="submit" disabled={busy}>{busy ? 'Please wait…' : authMode === 'signup' ? 'Create login & continue' : 'Log in securely'}<Glyph kind="arrow" /></Action></div></form>{authMode === 'login' && <button type="button" className="mt-3 min-h-11 text-sm font-semibold underline underline-offset-4" onClick={() => { setForgot(true); setError('') }}>Forgot your password?</button>}<div className="mt-6"><Notice>Use your own email address and a strong, unique password. You can change your password and sign out of all sessions from your dashboard.</Notice></div></>}</div> :
          isDashboard ? <div className="space-y-6">
            {session.application?.applicantMessage && <Notice><b className="block text-[var(--text)]">A message about your application</b>{session.application.applicantMessage}{session.application.status === 'needs-information' && <Link className="mt-3 block min-h-11 content-center font-semibold text-[var(--green)] underline" href="/apply">Update and resubmit your application →</Link>}</Notice>}
            {tab === 'Accounts' && <AccountDashboard />}
            {tab === 'Security' && <AccountSecurity onChanged={() => { void loadSession(false) }} />}
            {tab === 'Requests' && <div className="space-y-6"><div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8"><h2 className="text-2xl font-semibold">Your support requests</h2><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Track the latest 20 enquiries sent while signed in, including customer-visible staff replies.</p>{!(session.requests ?? []).length ? <p className="mt-6 rounded-xl bg-[var(--soft)] p-5 text-sm text-[var(--muted)]">No requests yet. Send a message below when you need a hand.</p> : <ul className="mt-5 space-y-4">{(session.requests ?? []).map(item => <li key={item.id} className="rounded-xl border border-[var(--line)] p-5"><div className="flex flex-wrap items-center justify-between gap-3"><b className="text-base">{item.topic}</b><span className="rounded-full bg-[var(--mint)] px-3 py-1.5 text-sm capitalize text-[var(--green)]">{item.status?.replaceAll('-', ' ')}</span></div><p className="mt-2 font-mono text-sm text-[var(--muted)]">{item.reference}</p><p className="mt-4 whitespace-pre-wrap break-words text-sm leading-7">{item.message}</p>{item.reply && <div className="mt-4 rounded-xl bg-[var(--soft)] p-4 text-sm leading-7"><b className="block">Reply from the team</b>{item.reply}</div>}<p className="mt-3 text-sm text-[var(--muted)]">{new Date(item.createdAt).toLocaleDateString()}</p></li>)}</ul>}</div><div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8"><h2 className="mb-6 text-2xl font-semibold">Send a new request</h2><SupportForm onSaved={() => { void loadSession(false) }} /></div></div>}

            {tab === 'Overview' && <><div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]"><div className="relative overflow-hidden rounded-2xl bg-[#0B1F3A] p-7 text-white"><div className="pointer-events-none absolute -right-10 -bottom-16 h-64 w-64 rounded-full border-[36px] border-[#173e4d]" /><p className="relative text-sm text-[#c3d2de]">Application status</p><p className="relative mt-3 text-[40px] font-semibold tracking-tight">{submitted ? 'Submitted' : 'In progress'}</p><div className="relative mt-7 border-t border-[#3a4f65] pt-5"><p className="text-sm text-[#c3d2de]">Application reference</p><div className="mt-2 flex flex-wrap items-center gap-3"><b className="font-mono text-lg tracking-wide">{session.application?.demoAccountNumber || 'Generated after submission'}</b>{session.application?.demoAccountNumber && <button aria-label="Copy application reference" className="min-h-11 rounded-lg border border-[#526c80] px-3 text-sm" onClick={async () => { try { await navigator.clipboard.writeText(session.application!.demoAccountNumber!); setMessage('Application reference copied.') } catch { setError('Copy is unavailable. Select and copy the number manually.') } }}>Copy</button>}</div></div><p className="relative mt-4 text-sm text-[#c3d2de]">This reference identifies your application. It is not a bank account number.</p></div><div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7"><span className="inline-flex rounded-xl bg-[var(--mint)] p-3 text-[var(--green)]"><Glyph /></span><h2 className="mt-4 text-xl font-semibold">Your application</h2><p className="mt-2 text-sm capitalize text-[var(--muted)]">{session.application?.status?.replaceAll('-', ' ') || 'Not started'} · {session.application?.accountType || 'Choose your'} account</p><p className="mt-3 text-sm leading-6 text-[var(--muted)]">{submitted ? 'Your details and documents have been submitted. Our team will review them and contact you.' : 'You’re a few steps away. Finish your details and upload your documents.'}</p><div className="mt-4"><Action secondary onClick={() => submitted ? setTab('Application') : router.push('/apply')}>{submitted ? 'View application' : 'Continue application'}<Glyph kind="arrow" /></Action></div></div></div>
            <div className="grid gap-4 sm:grid-cols-3">{[['Account currency', session.application?.jurisdiction === 'ZA' ? 'ZAR' : 'ZMW', session.application?.jurisdiction === 'ZA' ? 'South African rand' : 'Zambian kwacha'], ['Documents uploaded', String(session.documents.length), 'Private to you and authorised staff'], ['Application status', session.application?.status?.replaceAll('-', ' ') || 'Not started', submitted ? 'See your application for details' : 'Save and continue at your pace']].map(([label, value, sub]) => <div key={label} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"><p className="text-sm text-[var(--muted)]">{label}</p><p className="mt-3 text-2xl font-semibold">{value}</p><p className="mt-2 text-sm text-[var(--muted)]">{sub}</p></div>)}</div>
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7"><div className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-semibold">Recent transactions</h2><p className="mt-1 text-sm text-[var(--muted)]">Your account activity will appear here.</p></div><label><span className="sr-only">Search transactions</span><input className="field max-w-[250px]" placeholder="Search transactions" value={search} onChange={e => setSearch(e.target.value)} /></label></div><div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center text-[var(--muted)]"><span className="rounded-full bg-[var(--soft)] p-4"><Glyph kind="bank" /></span><h3 className="text-base font-semibold text-[var(--text)]">{search ? `No transactions match “${search}”` : 'A fresh start for your money.'}</h3><p className="max-w-[420px] text-sm leading-6">Payments and transactions will appear here once your account is open.</p></div></div><Notice>{pm.regulator} Your application is recorded and reviewed by our team, and your account opens once it is approved.</Notice></>}
            {tab === 'Documents' && <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8"><h2 className="mb-6 text-2xl font-semibold">Your documents</h2>{documents}</div>}
            {tab === 'Profile' && <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7"><h2 className="text-2xl font-semibold">Your profile</h2><dl className="mt-6 grid gap-6 sm:grid-cols-2">{[['Full name', session.user.name], ['Email', session.user.email], ['Phone', session.application?.phone || 'Not provided'], ['Country and currency', session.application?.jurisdiction === 'ZA' ? 'South Africa · ZAR' : 'Zambia · ZMW']].map(([label, value]) => <div key={label}><dt className="text-sm text-[var(--muted)]">{label}</dt><dd className="mt-2 break-words font-medium">{value}</dd></div>)}</dl><div className="mt-8"><Notice>Profile details shown here come from your saved login and application. Verification has not been performed.</Notice></div><ProfileEditor name={session.user.name} onSaved={() => { void loadSession(false) }} /></div>}
            {tab === 'Application' && <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8"><div className="flex flex-wrap justify-between gap-3"><h2 className="text-2xl font-semibold">Application details</h2><span className="rounded-full bg-[var(--mint)] px-3 py-2 text-sm capitalize text-[var(--green)]">{session.application?.status?.replaceAll('-', ' ') || 'Not started'}</span></div><dl className="mt-7 grid gap-6 sm:grid-cols-2">{[['Account', session.application?.accountType], ['Full name', session.application?.fullName], ['Phone', session.application?.phone], ['City', session.application?.city], ['Documents', String(session.documents.length)], ['Application reference', session.application?.demoAccountNumber]].map(([label, value]) => <div key={label}><dt className="text-sm text-[var(--muted)]">{label}</dt><dd className="mt-2 break-words font-medium">{value || 'Not provided yet'}</dd></div>)}</dl><div className="mt-8"><Action secondary onClick={() => submitted ? setTab('Documents') : router.push('/apply')}>{submitted ? 'View uploaded documents' : 'Continue application'}<Glyph kind="arrow" /></Action></div></div>}
          </div> :
          <form onSubmit={submit} noValidate className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-8">
            <div className="mb-8 flex gap-2" aria-label={`Step ${step + 1} of 6`}>{steps.map((x, i) => <div key={x} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-[#14C38E]' : 'bg-[var(--line)]'}`} />)}</div>
            {step === 0 && <><h2 className="text-2xl font-semibold">An account that fits your life.</h2><p className="mt-3 text-sm leading-7 text-[var(--muted)]">Choose where you live and where to begin. Your account is in {currencyName}.</p><fieldset className="mt-6 flex flex-wrap gap-3"><legend className="mb-2 text-sm font-medium">Where do you live?</legend>{(['ZM', 'ZA'] as const).map(j => <label key={j} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-4 text-sm font-semibold ${values.jurisdiction === j ? 'border-[#07855f] bg-[var(--mint)]' : 'border-[var(--line)]'}`}><input type="radio" name="jurisdiction" value={j} checked={values.jurisdiction === j} onChange={() => setValues(v => ({ ...v, jurisdiction: j, idType: KYC_RULES[j].idTypes[0], idNumber: '', province: KYC_RULES[j].provinces[0], phone: v.phone.startsWith(KYC_RULES[j].phonePrefix) ? v.phone : KYC_RULES[j].phonePrefix, nationality: v.nationality === KYC_RULES[j === 'ZA' ? 'ZM' : 'ZA'].nationality ? KYC_RULES[j].nationality : v.nationality }))} />{KYC_RULES[j].country}</label>)}</fieldset><fieldset className="mt-6 space-y-4"><legend className="sr-only">Choose your account</legend>{accountOptions.map((x, i) => <label key={x} className={`flex cursor-pointer items-start gap-4 rounded-2xl border p-5 transition ${values.accountType === x ? 'border-[#07855f] bg-[var(--mint)] ring-1 ring-[#07855f]' : 'border-[var(--line)] hover:bg-[var(--soft)]'}`}><input type="radio" name="accountType" value={x} checked={values.accountType === x} onChange={() => patch('accountType', x)} className="mt-1" /><div><span className="text-lg font-semibold">Manshya {x}{x === 'Everyday' ? ' account' : ''}</span><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{['Daily spending, salary, bills, instant payments', 'Interest-bearing savings and goals', 'Accounts, payments, credit, treasury and APIs for companies of every size.'][i]}</p><p className="mt-2 text-sm text-[var(--muted)]">{i === 1 ? 'Interest on your balance · Named savings pots' : 'Fees shown before you confirm'}</p></div></label>)}</fieldset><div className="mt-6"><Notice>Business applications may require additional company documents and staff review.</Notice></div></>}
            {step === 1 && <><h2 className="text-2xl font-semibold">A little about you.</h2><p className="mt-2 text-sm text-[var(--muted)]">Fields marked * are required.</p><div className="mt-7 grid gap-x-5 gap-y-3 sm:grid-cols-2">{[
              ['fullName', 'Full legal name', 'text'], ['phone', 'Mobile number', 'tel'], ['birthDate', 'Date of birth', 'date'], ['nationality', 'Nationality', 'text'],
            ].map(([key, label, type]) => <Field key={key} label={label} name={key} type={type} value={String(values[key as keyof ApplicationValues])} onChange={v => patch(key as keyof ApplicationValues, v)} error={errors[key]} hint={key === 'phone' ? `Format: ${rules.phoneHint}` : key === 'birthDate' ? 'Applicants must be 18 or older.' : undefined} />)}<Field label="Identity document type" name="idType" value={values.idType} onChange={v => patch('idType', v)} options={rules.idTypes} error={errors.idType} /><Field label={values.idType === 'NRC' ? 'NRC number' : values.idType === 'SA ID' ? 'SA ID number' : 'Passport number'} name="idNumber" value={values.idNumber} onChange={v => patch('idNumber', v)} error={errors.idNumber} hint={values.idType === 'NRC' ? 'Format: 123456/78/9' : values.idType === 'SA ID' ? '13 digits' : undefined} /><div className="sm:col-span-2"><Field label="Residential address" name="address" value={values.address} onChange={v => patch('address', v)} error={errors.address} /></div><Field label="Town / city" name="city" value={values.city} onChange={v => patch('city', v)} error={errors.city} /><Field label="Province" name="province" value={values.province} onChange={v => patch('province', v)} options={rules.provinces} error={errors.province} /></div></>}
            {step === 2 && <><h2 className="text-2xl font-semibold">A clearer financial picture.</h2><p className="mt-2 text-sm leading-7 text-[var(--muted)]">Tell us how you plan to fund your account. This is not a credit application.</p><div className="mt-7 grid gap-5 sm:grid-cols-2"><Field label="Employment status" name="employment" value={values.employment} onChange={v => patch('employment', v)} options={['Employed', 'Self-employed', 'Student', 'Retired', 'Other']} error={errors.employment} /><Field label="Source of funds" name="sourceOfFunds" value={values.sourceOfFunds} onChange={v => patch('sourceOfFunds', v)} options={['Salary', 'Business income', 'Savings', 'Pension', 'Family support', 'Other']} error={errors.sourceOfFunds} /><Field label={`Monthly income (${values.jurisdiction === 'ZA' ? 'ZAR' : 'ZMW'})`} name="monthlyIncome" type="number" value={values.monthlyIncome} onChange={v => patch('monthlyIncome', +v)} error={errors.monthlyIncome} hint="Enter 0 if you do not have a regular income." /></div><fieldset className="mt-5 rounded-xl bg-[var(--soft)] p-5"><legend className="px-1 text-sm font-medium">Are you a politically exposed person?</legend><p className="text-sm leading-6 text-[var(--muted)]">A person entrusted with a prominent public role, or a close family member or associate.</p><div className="mt-3 flex gap-8">{[false, true].map(value => <label className="flex min-h-11 items-center gap-3 text-sm" key={String(value)}><input type="radio" name="pep" checked={values.politicallyExposed === value} onChange={() => patch('politicallyExposed', value)} />{value ? 'Yes' : 'No'}</label>)}</div>{values.politicallyExposed && <div className="mt-4"><Field label="Where does your wealth come from?" name="sourceOfWealth" value={values.sourceOfWealth} onChange={v => patch('sourceOfWealth', v)} error={errors.sourceOfWealth} hint="For example salary, a business, an inheritance or the sale of property." /></div>}</fieldset>{values.accountType === 'Business' && <OwnersEditor owners={values.beneficialOwners ?? []} idTypes={rules.idTypes} onChange={o => patch('beneficialOwners', o)} errors={errors} />}</>}
            {step === 3 && <><h2 className="text-2xl font-semibold">A clear picture. A secure start.</h2><p className="mt-3 mb-6 text-sm leading-7 text-[var(--muted)]">Upload an identity document and proof of address. Make sure every corner is visible and the text is readable. Maximum 10 files per application.</p>{documents}</>}
            {step === 4 && <><h2 className="text-2xl font-semibold">Confirm it is you.</h2><p className="mt-3 mb-6 text-sm leading-7 text-[var(--muted)]">{session.verification?.required === false ? 'Take a clear selfie so we can match you to your identity document.' : 'We send a 6-digit code to your email and your mobile number, then you take a selfie.'}  This protects you and helps us meet Zambian identity checks.</p>
              <div className="space-y-5">{session.verification?.required === false ? <div role="status" className="rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4 text-sm leading-6 text-[var(--muted)]">Email and mobile codes are not being used at the moment. We will check your email address and mobile number ourselves when we review your application.</div> : <VerifyStep email={session.user?.email ?? ''} phone={values.phone} emailVerified={!!session.verification?.emailVerified} phoneVerified={!!session.verification?.phoneVerified} verifiedPhone={session.verification?.verifiedPhone ?? null} onChanged={() => loadSession(false)} />}
              <SelfieCapture count={session.documents.filter(d => d.kind === 'selfie').length} busy={uploading === 'selfie'} onUpload={async file => { setError(''); setUploading('selfie'); try { if (!session.application) await request('save', values); const body = new FormData(); body.append('file', file); body.append('kind', 'selfie'); await request('upload', body); await loadSession(false); setMessage('Selfie received.') } finally { setUploading(null) } }} /></div></>}
            {step === 5 && <><h2 className="text-2xl font-semibold">Everything look right?</h2><p className="mt-3 text-sm leading-7 text-[var(--muted)]">Check your details before you submit. Your account number is generated when you submit. It stays pending until we approve your application.</p>{[
              { name: 'Your account', n: 0, rows: [['Country', rules.country], ['Account type', `Manshya ${values.accountType}`], ['Currency', currencyName], ['Fees', 'Shown before you confirm']] },
              { name: 'Personal details', n: 1, rows: [['Full name', values.fullName], ['Mobile', values.phone], ['Identity', `${values.idType} · ending ${values.idNumber.slice(-3)}`], ['Address', `${values.address}, ${values.city}, ${values.province}`]] },
              { name: 'Financial details', n: 2, rows: [['Employment', values.employment], ['Source of funds', values.sourceOfFunds], ['Monthly income', `${values.jurisdiction === 'ZA' ? 'R' : 'K'} ${values.monthlyIncome.toLocaleString('en-ZM', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`]] },
              { name: 'Documents', n: 3, rows: [['Identity document', session.documents.some(d => d.kind === 'identity') ? 'Uploaded' : 'Missing'], ['Proof of address', session.documents.some(d => d.kind === 'address') ? 'Uploaded' : 'Missing'], ...(values.accountType === 'Business' ? (['business-registration', 'ownership'] as const).map(k => [documentLabels[k], session.documents.some(d => d.kind === k) ? 'Uploaded' : 'Missing']) : [])] },
              { name: 'Verification', n: 4, rows: [['Email', session.verification?.emailVerified ? 'Confirmed' : session.verification?.required === false ? 'Checked by our team' : 'Not confirmed'], ['Mobile number', session.verification?.phoneVerified ? 'Confirmed' : session.verification?.required === false ? 'Checked by our team' : 'Not confirmed'], ['Selfie', session.documents.some(d => d.kind === 'selfie') ? 'Received' : 'Missing']] },
            ].map(group => <div className="mt-6 rounded-xl border border-[var(--line)] p-5" key={group.name}><div className="flex items-center justify-between"><h3 className="font-semibold">{group.name}</h3><button type="button" onClick={() => setStep(group.n)} className="min-h-11 px-2 text-sm font-semibold text-[var(--green)]">Edit</button></div><dl className="mt-2 space-y-3">{group.rows.map(([label, value]) => <div className="flex flex-wrap justify-between gap-x-5 gap-y-1 text-sm" key={label}><dt className="text-[var(--muted)]">{label}</dt><dd className="max-w-full break-words font-medium">{value}</dd></div>)}</dl></div>)}<div className="mt-6 space-y-3">{[['termsAccepted', 'I confirm these details are accurate and accept the Manshya Terms and Conditions (available at /terms).'], ['privacyAccepted', 'I understand my application and uploaded files will be stored and accessible to authorised staff.']].map(([key, label]) => <div key={key}><label className="flex min-h-12 items-start gap-3 py-2 text-sm leading-6"><input type="checkbox" checked={Boolean(values[key as keyof ApplicationValues])} onChange={e => patch(key as keyof ApplicationValues, e.target.checked)} className="mt-1" />{label}</label>{errors[key] && <p className="text-sm text-[var(--danger)]">{errors[key]}</p>}</div>)}</div><Notice>Manshya is a division of VINK Group Pty Ltd. {pm.regulator} Submitting this form records your application; your account opens once our team approves it. Credit and other products are subject to approval.</Notice></>}
            <div className="mt-9 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-6"><div className="flex flex-wrap gap-2">{step > 0 && <Action secondary disabled={busy || !!uploading} onClick={() => setStep(step - 1)}>← Back</Action>}<button type="button" disabled={busy || !!uploading} onClick={() => save()} className="min-h-12 px-3 text-sm font-semibold underline underline-offset-4">Save & finish later</button></div><Action type="submit" disabled={busy || !!uploading}>{busy ? 'Saving securely…' : step === 5 ? 'Submit application' : 'Save & continue'}<Glyph kind="arrow" /></Action></div><p className="mt-4 text-sm text-[var(--muted)]">Your progress is saved when you continue or choose Save & finish later.</p>
          </form>}
          <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm text-[var(--muted)]"><span className="flex items-center gap-2"><Glyph /> Security by design. Always your choice.</span><Link href="/help" className="min-h-11 content-center font-medium underline underline-offset-4">Need a hand? Get help</Link></div>
        </div>
      </div>
    </div>
  </section>
}
