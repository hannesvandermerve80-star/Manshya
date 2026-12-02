'use client'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Banner, Field, card, primary, secondary, when } from './banking-ui'
import { CATEGORY_LABELS } from '@/lib/careers'

export type PublicVacancy = {
  slug: string; reference: string; title: string; category: string; categoryLabel: string; department: string; employmentType: string; location: string; minExperience: string; minExperienceYears: number
  closingDate: string | null; status: 'open' | 'closed'; summary: string; regulated: boolean; demonstration: boolean
  about?: string; responsibilities?: string[]; academic?: string[]; professional?: string[]; experienceRequirements?: string[]; skills?: string[]; additional?: string[]; applicationInstructions?: string
  documents?: { key: string; label: string; description: string; requirement: 'mandatory' | 'conditional' | 'optional' }[]; maxUploadMB?: number; formats?: string; photoPublication?: boolean
}
export const dateOnly = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'long', year: 'numeric' }) : 'Open until filled'

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`/careers-api/${path}`, { cache: 'no-store' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(j.error || 'Please try again.')
  return j as T
}

const SECTIONS: [string, string, string, string][] = [
  ['Leadership Opportunities', 'board', 'Serve on the Board or lead the bank as part of the executive team.', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  ['Banking and Financial Careers', 'specialist', 'Build a career in credit, operations, finance, compliance and customer service.', 'M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18'],
  ['Technology and Innovation', 'specialist', 'Build the digital bank: software, data, security and payments.', 'M4 5h16v11H4zM8 20h8M12 16v4'],
  ['Graduate Development Programme', 'graduate', 'A structured start for new graduates, with training and placements.', 'M2 9l10-5 10 5-10 5zM6 11v5c0 1.500 3 3 6 3s6-1.500 6-3v-5'],
]

function Tag({ children }: { children: ReactNode }) { return <span className="rounded-full border border-[var(--line)] bg-[var(--soft)] px-3 py-1 text-xs font-medium text-[var(--muted)]">{children}</span> }

function VacancyCard({ v, nav }: { v: PublicVacancy; nav: (p: string) => void }) {
  return (
    <article className={`${card} flex flex-col`} aria-labelledby={`v-${v.slug}`}>
      <div className="flex flex-wrap items-center gap-2"><Tag>{v.categoryLabel}</Tag><Tag>{v.employmentType}</Tag>{v.demonstration && <span className="rounded-full bg-[#fff3cd] px-3 py-1 text-xs font-semibold text-[#7a5b00]">Demonstration vacancy · testing only</span>}</div>
      <h3 id={`v-${v.slug}`} className="mt-4 text-xl font-semibold">{v.title}</h3>
      <p className="mt-1 text-sm text-[var(--muted)]">{v.department} · {v.location}</p>
      <p className="mt-4 text-sm leading-6">{v.summary}</p>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div><dt className="text-[var(--muted)]">Job reference</dt><dd className="font-medium">{v.reference}</dd></div>
        <div><dt className="text-[var(--muted)]">Minimum experience</dt><dd className="font-medium">{v.minExperience}</dd></div>
        <div className="col-span-2"><dt className="text-[var(--muted)]">Closing date</dt><dd className="font-medium">{dateOnly(v.closingDate)}</dd></div>
      </dl>
      <div className="mt-6 flex flex-wrap gap-3">
        <button className={primary} onClick={() => nav(`/careers/apply/${v.slug}`)}>Apply Now</button>
        <button className={secondary} onClick={() => nav(`/careers/jobs/${v.slug}`)}>View Job Description</button>
      </div>
    </article>
  )
}

function Landing({ nav }: { nav: (p: string) => void }) {
  const [list, setList] = useState<PublicVacancy[] | null>(null), [error, setError] = useState('')
  const [q, setQ] = useState(''), [dept, setDept] = useState(''), [cat, setCat] = useState(''), [type, setType] = useState(''), [loc, setLoc] = useState(''), [exp, setExp] = useState(''), [status, setStatus] = useState('open')
  useEffect(() => { get<{ vacancies: PublicVacancy[] }>('vacancies').then(r => setList(r.vacancies)).catch(e => setError(e.message)) }, [])
  const uniq = (f: (v: PublicVacancy) => string) => [...new Set((list ?? []).map(f))].sort()
  const shown = useMemo(() => (list ?? []).filter(v => {
    const t = q.trim().toLowerCase()
    return (!t || `${v.title} ${v.department} ${v.summary} ${v.reference}`.toLowerCase().includes(t)) && (!dept || v.department === dept) && (!cat || v.category === cat) && (!type || v.employmentType === type) && (!loc || v.location === loc) &&
      (!exp || (exp === '0' ? v.minExperienceYears === 0 : exp === '1' ? v.minExperienceYears >= 1 && v.minExperienceYears <= 5 : exp === '6' ? v.minExperienceYears >= 6 && v.minExperienceYears <= 10 : v.minExperienceYears > 10)) && (!status || v.status === status)
  }), [list, q, dept, cat, type, loc, exp, status])
  const sel = 'field'
  return (
    <>
      <section className="bg-[var(--hero)]"><div className="section !py-16">
        <p className="eyebrow">CAREERS AT MANSHYA BANK</p>
        <h1 className="mt-4 max-w-[900px] text-[40px] leading-[1.15] font-semibold tracking-[-1.5px] md:text-[56px]">Build Your Future. Shape the Future of Banking.</h1>
        <p className="mt-6 max-w-[720px] text-lg leading-8 text-[var(--muted)]">Manshya Bank is a digital bank being built for Zambia. We are building the team that will run it, from the Board and executive management to the specialists, officers and graduates who will serve our customers.</p>
        <div className="mt-8"><a href="#vacancies" className={primary}>Browse Vacancies</a></div>
      </div></section>
      <section className="section"><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {SECTIONS.map(([t, c, d, icon]) => <button key={t} onClick={() => { setCat(c); document.getElementById('vacancies')?.scrollIntoView({ behavior: 'smooth' }) }} className={`${card} text-left transition hover:bg-[var(--soft)]`}>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-9 w-9 fill-none stroke-[#14C38E] stroke-[1.6]"><path d={icon} /></svg>
          <h2 className="mt-4 text-lg font-semibold">{t}</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">{d}</p></button>)}
      </div></section>
      <section id="vacancies" className="section !pt-0">
        <h2 className="text-3xl font-semibold tracking-[-0.5px]">Current vacancies</h2>
        <p className="mt-2 text-[var(--muted)]">Every vacancy lists what it requires and the documents you will need to upload.</p>
        <div className="mt-6 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div className="md:col-span-2 lg:col-span-4"><label htmlFor="cq" className="sr-only">Search available positions</label><input id="cq" type="search" className="field" placeholder="Search available positions..." value={q} onChange={e => setQ(e.target.value)} /></div>
          <select aria-label="Department" className={sel} value={dept} onChange={e => setDept(e.target.value)}><option value="">All departments</option>{uniq(v => v.department).map(x => <option key={x}>{x}</option>)}</select>
          <select aria-label="Job category" className={sel} value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select aria-label="Employment type" className={sel} value={type} onChange={e => setType(e.target.value)}><option value="">All employment types</option>{uniq(v => v.employmentType).map(x => <option key={x}>{x}</option>)}</select>
          <select aria-label="Location" className={sel} value={loc} onChange={e => setLoc(e.target.value)}><option value="">All locations</option>{uniq(v => v.location).map(x => <option key={x}>{x}</option>)}</select>
          <select aria-label="Experience level" className={sel} value={exp} onChange={e => setExp(e.target.value)}><option value="">Any experience</option><option value="0">No experience required</option><option value="1">1 to 5 years</option><option value="6">6 to 10 years</option><option value="11">More than 10 years</option></select>
          <select aria-label="Status" className={sel} value={status} onChange={e => setStatus(e.target.value)}><option value="open">Open for applications</option><option value="">All</option></select>
        </div>
        <div className="mt-8" aria-live="polite">
          {error ? <Banner tone="error">{error}</Banner> : list === null ? <p className="text-[var(--muted)]">Loading vacancies…</p> :
            shown.length ? <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">{shown.map(v => <VacancyCard key={v.slug} v={v} nav={nav} />)}</div> :
              <div className={`${card} text-center`}><h3 className="text-xl font-semibold">{list.length ? 'No vacancies match your search' : 'There are no open vacancies at the moment'}</h3><p className="mt-2 text-[var(--muted)]">{list.length ? 'Try clearing a filter.' : 'We publish positions here as they open. Please check again soon.'}</p></div>}
        </div>
        <div className={`${card} mt-10 flex flex-wrap items-center justify-between gap-4`}><div><h3 className="text-lg font-semibold">Already applied?</h3><p className="text-sm text-[var(--muted)]">Use your application reference and the email address you applied with.</p></div><button className={secondary} onClick={() => nav('/careers/track-application')}>Track your application</button></div>
        <p className="mt-6 text-xs leading-5 text-[var(--muted)]">Manshya Bank is a division of VINK Group Pty Ltd. Our banking licence is in the process of registration with the Bank of Zambia. Positions are offered subject to the bank’s needs and the applicable regulatory approvals. Applying does not guarantee an interview or appointment.</p>
      </section>
    </>
  )
}

function List({ title, items }: { title: string; items?: string[] }) {
  if (!items?.length) return null
  return <section className="mt-8"><h2 className="text-lg font-semibold">{title}</h2><ul className="mt-3 list-disc space-y-1.5 pl-5 leading-7">{items.map(x => <li key={x}>{x}</li>)}</ul></section>
}

function Job({ slug, nav }: { slug: string; nav: (p: string) => void }) {
  const [v, setV] = useState<PublicVacancy | null>(null), [error, setError] = useState('')
  useEffect(() => { get<{ vacancy: PublicVacancy }>(`vacancy?slug=${encodeURIComponent(slug)}`).then(r => setV(r.vacancy)).catch(e => setError(e.message)) }, [slug])
  if (error) return <section className="section"><Banner tone="error">{error}</Banner><button className={`${secondary} mt-6`} onClick={() => nav('/careers')}>See all vacancies</button></section>
  if (!v) return <section className="section"><h1 className="sr-only">Job description</h1><p className="text-[var(--muted)]">Loading…</p></section>
  const docs = v.documents ?? []
  const group = (r: string) => docs.filter(d => d.requirement === r)
  return (
    <section className="section">
      <button className="mb-6 min-h-11 text-sm text-[var(--muted)]" onClick={() => nav('/careers')}>Careers / {v.title}</button>
      <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
        <div>
          <p className="eyebrow">{v.categoryLabel.toUpperCase()}</p>
          <h1 className="mt-3 text-[36px] leading-tight font-semibold tracking-[-1px] md:text-[48px]">{v.title}</h1>
          {v.demonstration && <div className="mt-4"><Banner>Demonstration vacancy for testing only. It is not a real recruitment opportunity.</Banner></div>}
          <p className="mt-6 text-lg leading-8">{v.summary}</p>
          {v.about && <section className="mt-8"><h2 className="text-lg font-semibold">About the bank and the position</h2><p className="mt-3 leading-7">{v.about}</p></section>}
          <List title="Key responsibilities" items={v.responsibilities} />
          <List title="Academic qualifications" items={v.academic} />
          <List title="Professional qualifications" items={v.professional} />
          <List title="Experience requirements" items={v.experienceRequirements} />
          <List title="Skills and competencies" items={v.skills} />
          <section className="mt-8"><h2 className="text-lg font-semibold">Required documents</h2>
            {(['mandatory', 'conditional', 'optional'] as const).map(r => group(r).length > 0 && <div key={r} className="mt-4"><h3 className="text-sm font-semibold tracking-wide text-[var(--muted)] uppercase">{r === 'mandatory' ? 'Mandatory' : r === 'conditional' ? 'Where applicable' : 'Optional'}</h3><ul className="mt-2 space-y-2">{group(r).map(d => <li key={d.key} className="rounded-xl border border-[var(--line)] p-3"><span className="font-medium">{d.label}</span>{d.description && <span className="block text-sm text-[var(--muted)]">{d.description}</span>}</li>)}</ul></div>)}
          </section>
          <List title="Additional requirements" items={v.additional} />
          {v.regulated && <div className="mt-6"><Banner>This is a regulated position. You will be asked to make additional declarations, and the bank will run a separate regulatory verification step. Submitting an application is not a submission to the Bank of Zambia.</Banner></div>}
          <section className="mt-8"><h2 className="text-lg font-semibold">How to apply</h2>
            <p className="mt-3 leading-7">{v.applicationInstructions || `Select Apply Now, complete each step of the online form and upload your documents as ${v.formats ?? 'PDF, DOC, DOCX, JPG, JPEG or PNG'} files of up to ${v.maxUploadMB ?? 10} MB each. You will receive a reference number when you submit. Applications must be received by the closing date.`}</p></section>
        </div>
        <aside className="lg:sticky lg:top-28 lg:self-start"><div className={card}>
          <h2 className="text-lg font-semibold">Job information</h2>
          <dl className="mt-3 divide-y divide-[var(--line)] text-sm">
            {([['Job reference', v.reference], ['Department', v.department], ['Employment type', v.employmentType], ['Location', v.location], ['Minimum experience', v.minExperience], ['Closing date', dateOnly(v.closingDate)], ['Status', v.status === 'open' ? 'Open' : 'Closed']] as [string, string][]).map(([k, x]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-[var(--muted)]">{k}</dt><dd className="text-right font-medium">{x}</dd></div>)}
          </dl>
          {v.status === 'open' ? <button className={`${primary} mt-5 w-full`} onClick={() => nav(`/careers/apply/${v.slug}`)}>APPLY NOW</button> : <p className="mt-5 rounded-xl bg-[var(--soft)] p-3 text-sm text-[var(--muted)]">This vacancy is closed and no longer accepts applications.</p>}
        </div></aside>
      </div>
    </section>
  )
}

type Tracked = { reference: string; vacancyTitle: string; jobReference: string; status: string; submittedAt: string; message: string; interview: string; history: { status: string; at: string }[]; documents: { key: string; label: string; requirement: string; uploaded: boolean; verification: string | null; note: string }[]; canAddDocuments: boolean; maxUploadMB: number }
function Track() {
  const [reference, setReference] = useState(''), [email, setEmail] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [info, setInfo] = useState(''), [app, setApp] = useState<Tracked | null>(null)
  async function lookup(e?: React.FormEvent) {
    e?.preventDefault(); setBusy(true); setError('')
    try {
      const r = await fetch('/careers-api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reference: reference.trim(), email: email.trim() }) })
      const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || 'Please try again.')
      setApp(j.application)
    } catch (err) { setError(err instanceof Error ? err.message : 'Please try again.'); setApp(null) } finally { setBusy(false) }
  }
  async function add(key: string, file: File) {
    setBusy(true); setError(''); setInfo('')
    try {
      const f = new FormData(); f.set('reference', reference.trim()); f.set('email', email.trim()); f.set('docKey', key); f.set('file', file)
      const r = await fetch('/careers-api/track-upload', { method: 'POST', body: f }); const j = await r.json().catch(() => ({})); if (!r.ok || j.error) throw new Error(j.error || 'Please try again.')
      setApp(j.application); setInfo('Document received. HR will review it.')
    } catch (err) { setError(err instanceof Error ? err.message : 'Please try again.') } finally { setBusy(false) }
  }
  return (
    <section className="section"><div className="mx-auto max-w-[760px]">
      <p className="eyebrow">CAREERS AT MANSHYA BANK</p><h1 className="mt-3 text-[36px] leading-tight font-semibold tracking-[-1px] md:text-[48px]">Track your application</h1>
      <p className="mt-4 text-[var(--muted)]">Enter the reference you were given when you applied and the email address you used.</p>
      <form onSubmit={lookup} className={`${card} mt-8 grid gap-5`}>
        <Field id="t-ref" label="Application reference" value={reference} onChange={v => setReference(v.toUpperCase())} placeholder="MB-2026-XXXXXX" autoComplete="off" />
        <Field id="t-email" label="Email address" type="email" value={email} onChange={setEmail} autoComplete="email" />
        {error && <Banner tone="error">{error}</Banner>}
        <button disabled={busy || !reference || !email} className={primary}>{busy ? 'Checking…' : 'Track application'}</button>
      </form>
      {app && <div className={`${card} mt-8`} aria-live="polite">
        <p className="text-sm text-[var(--muted)]">{app.jobReference} · {app.reference}</p>
        <h2 className="mt-1 text-2xl font-semibold">{app.vacancyTitle}</h2>
        <p className="mt-4 inline-block rounded-full bg-[var(--mint)] px-4 py-1.5 text-sm font-semibold text-[var(--green)]">{app.status}</p>
        {app.message && <p className="mt-4 leading-7">{app.message}</p>}
        {app.interview && <div className="mt-4"><Banner><strong>Interview details:</strong> {app.interview}</Banner></div>}
        <h3 className="mt-8 font-semibold">Progress</h3>
        <ol className="mt-3 space-y-2">{app.history.map((h, i) => <li key={i} className="flex justify-between gap-4 rounded-xl border border-[var(--line)] p-3 text-sm"><span className="font-medium">{h.status}</span><span className="text-[var(--muted)]">{h.at ? when(h.at) : ''}</span></li>)}</ol>
        <h3 className="mt-8 font-semibold">Your documents</h3>
        {info && <div className="mt-3"><Banner tone="ok">{info}</Banner></div>}
        <ul className="mt-3 space-y-2">{app.documents.map(d => {
          const needs = !d.uploaded && d.requirement === 'mandatory' || d.verification === 'Rejected' || d.verification === 'Replacement Required'
          return <li key={d.key} className="rounded-xl border border-[var(--line)] p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{d.label}</span><span className={needs ? 'font-semibold text-[var(--danger)]' : 'text-[var(--muted)]'}>{!d.uploaded ? (d.requirement === 'mandatory' ? 'Missing' : 'Not provided') : d.verification === 'Not Reviewed' ? 'Received' : d.verification}</span></div>
            {d.note && <p className="mt-1 text-[var(--muted)]">{d.note}</p>}
            {app.canAddDocuments && (needs || !d.uploaded) && <label className="mt-2 inline-block"><span className={`${secondary} !min-h-10 cursor-pointer`}>{d.uploaded ? 'Upload replacement' : 'Upload document'}</span><input type="file" className="sr-only" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png" onChange={e => { const f = e.target.files?.[0]; if (f) void add(d.key, f); e.target.value = '' }} /></label>}
          </li>
        })}</ul>
        <p className="mt-6 text-xs leading-5 text-[var(--muted)]">Documents up to {app.maxUploadMB} MB each. Only messages meant for you are shown here.</p>
      </div>}
    </div></section>
  )
}

export default function CareersPortal({ view = 'home', slug = '' }: { view?: 'home' | 'job' | 'track'; slug?: string }) {
  const router = useRouter()
  const nav = (p: string) => { router.push(p); window.scrollTo({ top: 0, behavior: 'instant' }) }
  return view === 'job' ? <Job slug={slug} nav={nav} /> : view === 'track' ? <Track /> : <Landing nav={nav} />
}
