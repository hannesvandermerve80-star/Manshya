'use client'
import { MARKET_INFO } from '@/lib/market'
import { useMarket } from './useMarket'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Banner, Field, card, primary, secondary } from './banking-ui'
import { dateOnly, type PublicVacancy } from './CareersPortal'
import SelfieCapture from './SelfieCapture'
import { UPLOAD_ACCEPT, WORK_AUTHORISATION } from '@/lib/careers'

type Edu = { kind: 'Academic' | 'Professional'; qualification: string; institution: string; fieldOfStudy: string; yearCompleted: string; country: string; membershipBody: string; membershipNumber: string }
type Exp = { employer: string; position: string; startDate: string; endDate: string; current: boolean; responsibilities: string; achievements: string }
type Up = { name: string; size: number; progress: number; error?: string; done?: boolean }
const emptyEdu = (kind: Edu['kind'] = 'Academic'): Edu => ({ kind, qualification: '', institution: '', fieldOfStudy: '', yearCompleted: '', country: '', membershipBody: '', membershipNumber: '' })
const emptyExp = (): Exp => ({ employer: '', position: '', startDate: '', endDate: '', current: false, responsibilities: '', achievements: '' })
const STEPS = ['Position', 'Personal information', 'Academic qualifications', 'Professional experience', 'Documents', 'Declarations', 'Review and submit']
const OUTSIDE = 'Outside South Africa and Zambia'

function TextArea({ id, label, value, onChange, hint, rows = 4 }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; rows?: number }) {
  return <div><label htmlFor={id} className="text-sm font-medium">{label}</label><textarea id={id} rows={rows} className="field mt-2" value={value} onChange={e => onChange(e.target.value)} />{hint && <p className="mt-1 text-xs text-[var(--muted)]">{hint}</p>}</div>
}

export default function CareersApply({ slug }: { slug: string }) {
  const router = useRouter()
  const [v, setV] = useState<PublicVacancy | null>(null), [token, setToken] = useState(''), [loadError, setLoadError] = useState('')
  const [step, setStep] = useState(0), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [errors, setErrors] = useState<Record<string, string>>({})
  const [p, setP] = useState({ firstName: '', middleName: '', surname: '', dateOfBirth: '', nationality: '', idNumber: '', email: '', phone: '', altPhone: '', address: '', city: '', province: '', country: '', workAuthorisation: '' })
  const { info: market } = useMarket()
  useEffect(() => { setP(x => x.country ? x : { ...x, country: market.name }) }, [market.name])
  const [edu, setEdu] = useState<Edu[]>([emptyEdu()]), [highest, setHighest] = useState('')
  const [exp, setExp] = useState<Exp[]>([emptyExp()]), [years, setYears] = useState(''), [leadership, setLeadership] = useState('')
  const [ups, setUps] = useState<Record<string, Up>>({})
  const [d, setD] = useState({ accuracy: false, verification: false, privacy: false, falseInformation: false, conflictOfInterest: false, conflictDetails: '', regulatoryFitAndProper: false, regulatoryBackground: false, photoPublication: false })
  const [sig, setSig] = useState(''), [done, setDone] = useState<{ reference: string; emailSent: boolean } | null>(null)

  useEffect(() => {
    fetch(`/careers-api/vacancy?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' }).then(r => r.json().then(j => ({ ok: r.ok, j }))).then(({ ok, j }) => {
      if (!ok || j.error) throw new Error(j.error || 'This position is not available.')
      setV(j.vacancy); setToken(j.draftToken)
    }).catch(e => setLoadError(e.message))
  }, [slug])

  if (loadError) return <section className="section"><Banner tone="error">{loadError}</Banner><button className={`${secondary} mt-6`} onClick={() => router.push('/careers')}>See all vacancies</button></section>
  if (!v) return <section className="section"><p className="text-[var(--muted)]">Loading the application form…</p></section>
  if (v.status !== 'open') return <section className="section"><Banner>This vacancy has closed and no longer accepts applications.</Banner><button className={`${secondary} mt-6`} onClick={() => router.push('/careers')}>See open vacancies</button></section>

  const graduate = v.category === 'graduate'
  const docs = v.documents ?? []
  const limit = v.maxUploadMB ?? 10
  const err = (k: string) => errors[k]
  const setField = (k: keyof typeof p) => (val: string) => setP(o => ({ ...o, [k]: val }))

  function upload(key: string, file: File) {
    setError(''); setErrors(o => { const n = { ...o }; delete n.documents; return n })
    const max = limit * 1024 * 1024
    if (file.size > max) { setUps(o => ({ ...o, [key]: { name: file.name, size: file.size, progress: 0, error: `This file is larger than ${limit} MB.` } })); return }
    setUps(o => ({ ...o, [key]: { name: file.name, size: file.size, progress: 0 } }))
    const f = new FormData(); f.set('slug', slug); f.set('docKey', key); f.set('draftToken', token); f.set('file', file)
    const x = new XMLHttpRequest(); x.open('POST', '/careers-api/upload')
    x.upload.onprogress = e => { if (e.lengthComputable) setUps(o => ({ ...o, [key]: { ...o[key], progress: Math.round(e.loaded / e.total * 100) } })) }
    x.onload = () => { let j: { error?: string } = {}; try { j = JSON.parse(x.responseText) } catch { /* not JSON */ } setUps(o => ({ ...o, [key]: x.status === 200 ? { name: file.name, size: file.size, progress: 100, done: true } : { name: file.name, size: file.size, progress: 0, error: j.error || 'The upload failed. Please try again.' } })) }
    x.onerror = () => setUps(o => ({ ...o, [key]: { name: file.name, size: file.size, progress: 0, error: 'The upload failed. Check your connection and try again.' } }))
    x.send(f)
  }
  async function sendSelfie(file: File) {
    const f = new FormData(); f.set('slug', slug); f.set('docKey', 'selfie'); f.set('draftToken', token); f.set('file', file)
    const r = await fetch('/careers-api/upload', { method: 'POST', body: f }); const j = await r.json().catch(() => ({}))
    if (!r.ok || j.error) throw new Error(j.error || 'The selfie could not be uploaded. Please try again.')
    setUps(o => ({ ...o, selfie: { name: 'selfie.jpg', size: file.size, progress: 100, done: true } })); setError('')
  }
  async function remove(key: string) {
    setUps(o => { const n = { ...o }; delete n[key]; return n })
    await fetch('/careers-api/upload-remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftToken: token, docKey: key }) }).catch(() => undefined)
  }

  // Quick checks per step so people are not sent to the end to find a mistake. The server checks everything again.
  function check(s: number): string {
    if (s === 1) { if (!p.firstName || !p.surname || !p.email || !p.phone || !p.nationality || !p.idNumber || !p.address || !p.city || !p.country || !p.workAuthorisation) return 'Complete every field marked required.' }
    if (s === 2 && !edu.some(e => e.kind === 'Academic' && e.qualification && e.institution)) return 'Add at least one academic qualification with the institution.'
    if (s === 3 && !graduate && v!.minExperienceYears && !exp.some(e => e.employer && e.position)) return 'Add your current or most recent employment.'
    if (s === 4) { const miss = docs.filter(x => x.requirement === 'mandatory' && !ups[x.key]?.done); if (miss.length) return `Upload the mandatory documents: ${miss.map(x => x.label).join('; ')}.`; if (Object.values(ups).some(u => !u.done && !u.error && u.progress < 100)) return 'Wait for uploads to finish.' }
    return ''
  }
  const next = () => { const m = check(step); setError(m); if (!m) { setStep(step + 1); window.scrollTo({ top: 0, behavior: 'instant' }) } }
  const back = () => { setError(''); setStep(step - 1); window.scrollTo({ top: 0, behavior: 'instant' }) }

  async function submit() {
    setBusy(true); setError(''); setErrors({})
    try {
      const r = await fetch('/careers-api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, draftToken: token, personal: p, highestQualification: highest, education: edu, experience: exp, totalYearsExperience: Number(years) || 0, leadershipExperience: leadership, declarations: d, signatureName: sig }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j.error) {
        const e: Record<string, string> = j.errors ?? {}; setErrors(e)
        const first = Object.keys(e)[0] ?? ''
        setStep(first.startsWith('personal') ? 1 : first === 'education' ? 2 : first.startsWith('experience') || first === 'totalYearsExperience' ? 3 : first === 'documents' ? 4 : first.startsWith('declarations') || first === 'signatureName' ? 5 : 6)
        throw new Error(j.error || 'Please try again.')
      }
      setDone({ reference: j.reference, emailSent: j.emailSent })
    } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.') } finally { setBusy(false) }
  }

  if (done) return (
    <section className="section"><div className="mx-auto max-w-[680px]"><div className={card}>
      <p className="eyebrow">APPLICATION RECEIVED</p><h1 className="mt-3 text-3xl font-semibold">Thank you for applying</h1>
      <p className="mt-4 leading-7">We have received your application for <strong>{v.title}</strong>. Our Human Resources team will review it. Receiving your application is not a decision, and we will contact you about the next steps.</p>
      <p className="mt-6 text-sm text-[var(--muted)]">Your application reference</p>
      <p className="mt-1 text-3xl font-semibold tracking-wider" data-testid="reference">{done.reference}</p>
      <p className="mt-4 text-sm leading-6 text-[var(--muted)]">{done.emailSent ? 'We have emailed you a confirmation.' : 'We could not send a confirmation email, so please write this reference down.'} You will need it, with your email address, to track your application.</p>
      <div className="mt-6 flex flex-wrap gap-3"><button className={primary} onClick={() => router.push('/careers/track-application')}>Track your application</button><button className={secondary} onClick={() => router.push('/careers')}>Back to vacancies</button></div>
    </div></div></section>
  )

  const regulated = v.regulated
  return (
    <section className="section"><div className="mx-auto max-w-[860px]">
      <button className="mb-4 min-h-11 text-sm text-[var(--muted)]" onClick={() => router.push(`/careers/jobs/${slug}`)}>Careers / {v.title} / Apply</button>
      <h1 className="text-[32px] leading-tight font-semibold tracking-[-1px] md:text-[44px]">Apply: {v.title}</h1>
      <ol className="mt-6 flex flex-wrap gap-2" aria-label="Application steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={`rounded-full border px-3 py-1 text-xs font-medium ${i === step ? 'border-[#14C38E] bg-[var(--mint)] text-[var(--green)]' : i < step ? 'border-[var(--line)] bg-[var(--soft)]' : 'border-[var(--line)] text-[var(--muted)]'}`}>{i + 1}. {s}</li>)}</ol>
      <div className={`${card} mt-6`}>
        {step === 0 && <>
          <h2 className="text-xl font-semibold">Position applied for</h2>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2 text-sm">{([['Position', v.title], ['Department', v.department], ['Job reference', v.reference], ['Employment type', v.employmentType], ['Application deadline', dateOnly(v.closingDate)], ['Location', v.location]] as [string, string][]).map(([k, x]) => <div key={k}><dt className="text-[var(--muted)]">{k}</dt><dd className="font-medium">{x}</dd></div>)}</dl>
          <button className={`${secondary} mt-6`} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide position description' : 'Show position description'}</button>
          {open && <div className="mt-4 space-y-4 rounded-xl border border-[var(--line)] p-4 text-sm leading-6"><p>{v.summary}</p>{([['Responsibilities', v.responsibilities], ['Academic qualifications', v.academic], ['Professional qualifications', v.professional], ['Experience', v.experienceRequirements], ['Skills', v.skills], ['Additional requirements', v.additional]] as [string, string[] | undefined][]).filter(([, l]) => l?.length).map(([t, l]) => <div key={t}><h3 className="font-semibold">{t}</h3><ul className="mt-1 list-disc pl-5">{l!.map(x => <li key={x}>{x}</li>)}</ul></div>)}</div>}
          {regulated && <div className="mt-6"><Banner>This is a regulated position. You will make additional declarations, and the bank will run a separate regulatory verification step. This application is not a submission to any regulator.</Banner></div>}
        </>}
        {step === 1 && <div className="grid gap-5 sm:grid-cols-2">
          <h2 className="text-xl font-semibold sm:col-span-2">Personal information</h2>
          <Field id="fn" label="First name *" value={p.firstName} onChange={setField('firstName')} error={err('personal.firstName')} autoComplete="given-name" />
          <Field id="mn" label="Middle name" value={p.middleName} onChange={setField('middleName')} autoComplete="additional-name" />
          <Field id="sn" label="Surname *" value={p.surname} onChange={setField('surname')} error={err('personal.surname')} autoComplete="family-name" />
          <Field id="dob" type="date" label="Date of birth" value={p.dateOfBirth} onChange={setField('dateOfBirth')} error={err('personal.dateOfBirth')} hint="Optional. Give it only where the role needs it." />
          <Field id="nat" label="Nationality *" value={p.nationality} onChange={setField('nationality')} error={err('personal.nationality')} />
          <Field id="idn" label="NRC or passport number *" value={p.idNumber} onChange={setField('idNumber')} error={err('personal.idNumber')} autoComplete="off" />
          <Field id="em" type="email" label="Email address *" value={p.email} onChange={setField('email')} error={err('personal.email')} autoComplete="email" />
          <Field id="ph" type="tel" label="Mobile phone number *" value={p.phone} onChange={setField('phone')} error={err('personal.phone')} autoComplete="tel" />
          <Field id="ap" type="tel" label="Alternative contact number" value={p.altPhone} onChange={setField('altPhone')} error={err('personal.altPhone')} />
          <div className="sm:col-span-2"><Field id="ad" label="Residential address *" value={p.address} onChange={setField('address')} error={err('personal.address')} autoComplete="street-address" /></div>
          <Field id="ci" label="Town or city *" value={p.city} onChange={setField('city')} error={err('personal.city')} autoComplete="address-level2" />
          <div><label htmlFor="pr" className="text-sm font-medium">Province</label><select id="pr" className="field mt-2" value={p.province} onChange={e => setField('province')(e.target.value)}><option value="">Select</option>{(['ZA', 'ZM'] as const).map(c => <optgroup key={c} label={MARKET_INFO[c].name}>{MARKET_INFO[c].provinces.map(x => <option key={`${c}-${x}`} value={`${x}, ${MARKET_INFO[c].name}`}>{x}</option>)}</optgroup>)}<option>{OUTSIDE}</option></select></div>
          <Field id="co" label="Country *" value={p.country} onChange={setField('country')} error={err('personal.country')} autoComplete="country-name" />
          <div><label htmlFor="wa" className="text-sm font-medium">Are you legally authorised to work in the country where this position is based? *</label><select id="wa" className="field mt-2" value={p.workAuthorisation} onChange={e => setField('workAuthorisation')(e.target.value)}><option value="">Select</option>{WORK_AUTHORISATION.map(x => <option key={x}>{x}</option>)}</select>{err('personal.workAuthorisation') && <p className="mt-1 text-sm text-[var(--danger)]">{err('personal.workAuthorisation')}</p>}</div>
          <p className="text-xs leading-5 text-[var(--muted)] sm:col-span-2">We ask only for what we need to assess your application. Please do not give us details about your health, religion, politics or family.</p>
        </div>}
        {step === 2 && <div className="space-y-6">
          <h2 className="text-xl font-semibold">Academic and professional qualifications</h2>
          <Field id="hq" label="Highest academic qualification" value={highest} onChange={setHighest} placeholder="For example: Bachelor of Commerce" />
          {err('education') && <Banner tone="error">{err('education')}</Banner>}
          {edu.map((e, i) => { const set = (k: keyof Edu) => (val: string) => setEdu(l => l.map((x, j) => j === i ? { ...x, [k]: val } : x)); return (
            <fieldset key={i} className="grid gap-4 rounded-xl border border-[var(--line)] p-4 sm:grid-cols-2"><legend className="px-2 text-sm font-semibold">Qualification {i + 1}</legend>
              <div><label htmlFor={`ek${i}`} className="text-sm font-medium">Type</label><select id={`ek${i}`} className="field mt-2" value={e.kind} onChange={ev => set('kind')(ev.target.value)}><option>Academic</option><option>Professional</option></select></div>
              <Field id={`eq${i}`} label="Qualification obtained" value={e.qualification} onChange={set('qualification')} />
              <Field id={`ei${i}`} label="Institution attended" value={e.institution} onChange={set('institution')} />
              <Field id={`ef${i}`} label="Field of study" value={e.fieldOfStudy} onChange={set('fieldOfStudy')} />
              <Field id={`ey${i}`} label="Year completed" value={e.yearCompleted} onChange={set('yearCompleted')} inputMode="numeric" maxLength={4} />
              <Field id={`ec${i}`} label="Country of institution" value={e.country} onChange={set('country')} />
              {e.kind === 'Professional' && <><Field id={`eb${i}`} label="Professional membership body" value={e.membershipBody} onChange={set('membershipBody')} /><Field id={`en${i}`} label="Membership number (if any)" value={e.membershipNumber} onChange={set('membershipNumber')} /></>}
              {edu.length > 1 && <button type="button" className="text-sm text-[var(--danger)] underline sm:col-span-2 justify-self-start" onClick={() => setEdu(l => l.filter((_, j) => j !== i))}>Remove this qualification</button>}
            </fieldset>) })}
          <div className="flex flex-wrap gap-3"><button type="button" className={secondary} onClick={() => setEdu(l => [...l, emptyEdu()])}>Add another qualification</button><button type="button" className={secondary} onClick={() => setEdu(l => [...l, emptyEdu('Professional')])}>Add a professional qualification</button></div>
        </div>}
        {step === 3 && <div className="space-y-6">
          <h2 className="text-xl font-semibold">Professional experience</h2>
          {graduate && <Banner>Work experience is not required for this graduate position. Add any internships or work you have done.</Banner>}
          {err('experience') && <Banner tone="error">{err('experience')}</Banner>}
          {exp.map((e, i) => { const set = (k: keyof Exp, val: string | boolean) => setExp(l => l.map((x, j) => j === i ? { ...x, [k]: val } : x)); return (
            <fieldset key={i} className="grid gap-4 rounded-xl border border-[var(--line)] p-4 sm:grid-cols-2"><legend className="px-2 text-sm font-semibold">{i === 0 ? 'Current or most recent employment' : `Previous employment ${i}`}</legend>
              <Field id={`xe${i}`} label="Employer" value={e.employer} onChange={val => set('employer', val)} />
              <Field id={`xp${i}`} label="Position" value={e.position} onChange={val => set('position', val)} />
              <Field id={`xs${i}`} type="date" label="Start date" value={e.startDate} onChange={val => set('startDate', val)} />
              <div><Field id={`xn${i}`} type="date" label="End date" value={e.current ? '' : e.endDate} onChange={val => set('endDate', val)} /><label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={e.current} onChange={ev => set('current', ev.target.checked)} /> I still work here</label></div>
              <div className="sm:col-span-2"><TextArea id={`xr${i}`} label="Main responsibilities" value={e.responsibilities} onChange={val => set('responsibilities', val)} rows={3} /></div>
              <div className="sm:col-span-2"><TextArea id={`xa${i}`} label="Major professional achievements" value={e.achievements} onChange={val => set('achievements', val)} rows={3} /></div>
              {exp.length > 1 && <button type="button" className="text-sm text-[var(--danger)] underline sm:col-span-2 justify-self-start" onClick={() => setExp(l => l.filter((_, j) => j !== i))}>Remove this employment</button>}
            </fieldset>) })}
          <button type="button" className={secondary} onClick={() => setExp(l => [...l, emptyExp()])}>Add another employer</button>
          <Field id="ty" label="Total years of relevant experience" value={years} onChange={setYears} inputMode="numeric" maxLength={2} hint={`Minimum for this position: ${v.minExperience}.`} />
          {(v.category === 'board' || v.category === 'executive') && <TextArea id="le" label="Leadership experience" value={leadership} onChange={setLeadership} hint="Teams, organisations or boards you have led." />}
        </div>}
        {step === 4 && <div className="space-y-4">
          <h2 className="text-xl font-semibold">Upload your documents</h2>
          <p className="text-sm leading-6 text-[var(--muted)]">Accepted files: PDF, DOC, DOCX, JPG, JPEG or PNG, up to {limit} MB each. Uploads are private and seen only by authorised HR staff.</p>
          {err('documents') && <Banner tone="error">{err('documents')}</Banner>}
          <SelfieCapture count={ups.selfie?.done ? 1 : 0} busy={false} onUpload={sendSelfie} note={v.photoPublication ? 'HR compares it with your identity document. If you are appointed and you agreed below, it is also the photograph shown on our website.' : 'HR compares it with your identity document.'} />
          {docs.filter(x => x.key !== 'selfie').map(x => { const u = ups[x.key]; return (
            <div key={x.key} className="rounded-xl border border-[var(--line)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{x.label}</p>{x.description && <p className="text-sm text-[var(--muted)]">{x.description}</p>}</div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${x.requirement === 'mandatory' ? 'bg-[var(--mint)] text-[var(--green)]' : 'border border-[var(--line)] text-[var(--muted)]'}`}>{x.requirement === 'mandatory' ? 'Mandatory' : x.requirement === 'conditional' ? 'Where applicable' : 'Optional'}</span></div>
              {u && <div className="mt-3 text-sm"><p className="break-all"><span className="font-medium">{u.name}</span> · {(u.size / 1048576).toFixed(2)} MB</p>
                {!u.done && !u.error && <div className="mt-2" role="progressbar" aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${u.name}`}><div className="h-2 rounded-full bg-[var(--soft)]"><div className="h-2 rounded-full bg-[#14C38E] transition-all" style={{ width: `${u.progress}%` }} /></div><p className="mt-1 text-xs text-[var(--muted)]">Uploading {u.progress}%</p></div>}
                {u.done && <p className="mt-1 text-[var(--green)]">Uploaded</p>}{u.error && <p className="mt-1 text-[var(--danger)]" role="alert">{u.error}</p>}</div>}
              <div className="mt-3 flex flex-wrap gap-3">
                <label><span className={`${secondary} !min-h-10 cursor-pointer`}>{u?.done ? 'Replace file' : 'Choose file'}</span><input type="file" aria-label={`Choose file for ${x.label}`} className="sr-only" accept={UPLOAD_ACCEPT} onChange={e => { const f = e.target.files?.[0]; if (f) upload(x.key, f); e.target.value = '' }} /></label>
                {u && <button type="button" className="text-sm text-[var(--danger)] underline" onClick={() => void remove(x.key)}>Remove</button>}
              </div>
            </div>) })}
        </div>}
        {step === 5 && <div className="space-y-4">
          <h2 className="text-xl font-semibold">Declarations</h2>
          {([['accuracy', 'I declare that the information and documents I have provided are true, complete and accurate.'], ['verification', 'I authorise Manshya Bank to verify my qualifications, employment history, references and identity, including with third parties.'], ['privacy', 'I consent to Manshya Bank processing my personal data for recruitment, in line with its Privacy Notice and the data protection law that applies (POPIA in South Africa, the Data Protection Act, 2021 in Zambia).'], ['falseInformation', 'I understand that false or misleading information may lead to disqualification, or to withdrawal of any offer or termination of appointment.'], ['conflictOfInterest', 'I have disclosed, or I have no, conflict of interest that may affect my suitability for this position.']] as [keyof typeof d, string][]).map(([k, t]) =>
            <div key={k}><label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1" checked={d[k] as boolean} onChange={e => setD(o => ({ ...o, [k]: e.target.checked }))} /><span>{t}</span></label>{err(`declarations.${k}`) && <p className="ml-8 text-sm text-[var(--danger)]">{err(`declarations.${k}`)}</p>}</div>)}
          <TextArea id="cd" label="Conflict of interest details (if any)" value={d.conflictDetails} onChange={val => setD(o => ({ ...o, conflictDetails: val }))} rows={3} />
          {v.photoPublication && <div><label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1" checked={d.photoPublication} onChange={e => setD(o => ({ ...o, photoPublication: e.target.checked }))} /><span>If I am appointed, I agree that my name, position and the selfie I took with this application may be published on the Manshya Bank website. I understand it is shown only after an HR administrator approves my appointment.</span></label>{err('declarations.photoPublication') && <p className="ml-8 text-sm text-[var(--danger)]">{err('declarations.photoPublication')}</p>}</div>}
          {regulated && <>
            {([['regulatoryFitAndProper', 'I confirm that I am willing to meet the fit-and-proper requirements that apply to this position, and to complete the forms the bank and its regulators require.'], ['regulatoryBackground', 'I confirm that I know of no matter, such as a conviction, insolvency, disqualification or regulatory sanction, that I have not disclosed and that could affect my fitness and propriety.']] as [keyof typeof d, string][]).map(([k, t]) =>
              <div key={k}><label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1" checked={d[k] as boolean} onChange={e => setD(o => ({ ...o, [k]: e.target.checked }))} /><span>{t}</span></label>{err(`declarations.${k}`) && <p className="ml-8 text-sm text-[var(--danger)]">{err(`declarations.${k}`)}</p>}</div>)}
          </>}
          <div className="border-t border-[var(--line)] pt-4"><Field id="sg" label="Digital signature: type your full name *" value={sig} onChange={setSig} error={err('signatureName')} hint={`Date: ${new Date().toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'long', year: 'numeric' })}`} autoComplete="off" /></div>
        </div>}
        {step === 6 && <div className="space-y-5">
          <h2 className="text-xl font-semibold">Review your application</h2>
          {Object.keys(errors).length > 0 && <Banner tone="error">Some details need correcting. Go back to the step marked in the message and fix them.</Banner>}
          <dl className="grid gap-3 text-sm sm:grid-cols-2">{([['Position', `${v.title} (${v.reference})`], ['Name', [p.firstName, p.middleName, p.surname].filter(Boolean).join(' ')], ['Email', p.email], ['Mobile', p.phone], ['Nationality', p.nationality], ['Work authorisation', p.workAuthorisation], ['Address', [p.address, p.city, p.province, p.country].filter(Boolean).join(', ')], ['Qualifications', edu.filter(e => e.qualification).map(e => `${e.qualification}, ${e.institution}`).join('; ') || '—'], ['Employers', exp.filter(e => e.employer).map(e => `${e.position || 'Role'}, ${e.employer}`).join('; ') || '—'], ['Years of experience', years || '—'], ['Documents', docs.filter(x => ups[x.key]?.done).map(x => x.label).join('; ') || '—'], ['Signed', sig]] as [string, string][]).map(([k, x]) => <div key={k}><dt className="text-[var(--muted)]">{k}</dt><dd className="font-medium break-words">{x}</dd></div>)}</dl>
          <div className="flex flex-wrap gap-2 text-sm">{STEPS.slice(1, 6).map((s, i) => <button key={s} className="underline" onClick={() => setStep(i + 1)}>Edit {s.toLowerCase()}</button>)}</div>
          <p className="text-xs leading-5 text-[var(--muted)]">By submitting you confirm your declarations. You will get a reference number. We keep applications for a limited time and handle them under our Privacy Notice.</p>
        </div>}
        {error && <div className="mt-6"><Banner tone="error">{error}</Banner></div>}
        <div className="mt-8 flex flex-wrap justify-between gap-3">
          {step > 0 ? <button className={secondary} onClick={back} disabled={busy}>Back</button> : <span />}
          {step < 6 ? <button className={primary} onClick={next}>Continue</button> : <button className={primary} onClick={submit} disabled={busy}>{busy ? 'Submitting…' : 'SUBMIT APPLICATION'}</button>}
        </div>
      </div>
    </div></section>
  )
}
