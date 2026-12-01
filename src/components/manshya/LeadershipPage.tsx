'use client'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { POSITIONS, type Position } from '@/lib/positions'

type Leader = { id: number; slot: string | null; name: string; role: string; team: 'board' | 'executive'; category: string; summary: string; biography: string; qualifications: string; experience: string; expertise: string[]; linkedin: string; photo: { url: string; width: number; height: number; alt: string } | null }

const LEVELS: [string, string][] = [
  ['Shareholders', 'Own the bank, appoint the Board and approve major matters at general meetings.'],
  ['Board of Directors', 'Sets strategy, provides independent oversight and is accountable to shareholders for the bank’s performance and conduct.'],
  ['Group Chief Executive Officer', 'Leads the bank day to day and is accountable to the Board for delivering its strategy.'],
  ['Executive Management', 'Turns strategy into plans, manages risk and performance within each function and reports to the Chief Executive.'],
  ['Banking departments and operations', 'Deliver products and services to customers within approved policies and controls.'],
]
const COMMITTEES: { title: string; text: string; focus: string[]; icon: string }[] = [
  { title: 'Audit Committee', text: 'Oversees the integrity of the bank’s reporting and the independence of its auditors.', focus: ['Financial reporting', 'Internal controls', 'Independent auditing'], icon: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7' },
  { title: 'Risk Management Committee', text: 'Reviews the bank’s risk profile and the policies that keep it within appetite.', focus: ['Risk oversight', 'Financial stability', 'Risk management policies'], icon: 'M12 3l9 16H3zM12 10v4M12 17v.5' },
  { title: 'Credit Committee', text: 'Sets direction for lending and watches the quality of the credit portfolio.', focus: ['Credit governance', 'Lending oversight', 'Credit risk monitoring'], icon: 'M3 7h18v12H3zM3 11h18M7 15h4' },
  { title: 'Remuneration and Human Resources Committee', text: 'Guides pay, succession and people practices at senior levels.', focus: ['Executive remuneration', 'Leadership succession', 'Talent governance'], icon: 'M3 20c0-4 3-6 6-6s6 2 6 6M17 5a3 3 0 010 6M21 20c0-3-1.5-5-4-5.5M9 5a3 3 0 100 6 3 3 0 000-6z' },
  { title: 'Governance and Nominations Committee', text: 'Keeps the Board effective and its appointments sound.', focus: ['Board effectiveness', 'Director appointments', 'Corporate governance standards'], icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4' },
  { title: 'Technology and Digital Transformation Committee', text: 'Challenges technology plans, investment and cyber resilience.', focus: ['Digital banking strategy', 'Technology investments', 'Cybersecurity oversight'], icon: 'M4 5h16v11H4zM8 20h8M12 16v4M9 9l-2 2 2 2M15 9l2 2-2 2' },
]
const PRINCIPLES: [string, string, string][] = [
  ['Integrity', 'Upholding the highest ethical standards.', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  ['Accountability', 'Taking responsibility for every decision.', 'M4 20V10M10 20V4M16 20v-8M22 20H2'],
  ['Innovation', 'Building the future of modern banking.', 'M9 18h6M10 21h4M12 3a6 6 0 00-4 10.5V15h8v-1.5A6 6 0 0012 3z'],
  ['Excellence', 'Delivering exceptional service and sustainable performance.', 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.300 9.300l6.100-.7z'],
]
const POLICIES: [string, string, string][] = [
  ['Whistleblowing Policy', 'Whistleblowing', 'How to raise a concern safely'],
  ['Modern Slavery and Human Trafficking Statement', 'Modern slavery statement', 'Our commitments and supplier standards'],
  ['Privacy Notice', 'Privacy', 'How we handle personal data'],
  ['Terms of use and account terms', 'Terms', 'Including the founding commitment terms'],
  ['Responsible AI', 'Responsible AI', 'How we use automated decisions'],
  ['Cookie Notice', 'Cookies', 'The one essential cookie we use'],
]
const filters: [string, string][] = [['', 'All'], ['leadership', 'Chair and Deputy'], ['executive', 'Executive'], ['non-executive', 'Non-Executive'], ['independent', 'Independent']]

const Silhouette = () => <svg viewBox="0 0 80 100" role="img" aria-label="No photograph supplied" className="h-full w-full bg-[#dfe6ea]"><circle cx="40" cy="38" r="15" fill="#9aa8b2" /><path d="M8 100c0-24 14-34 32-34s32 10 32 34z" fill="#9aa8b2" /></svg>
const Portrait = ({ p, className = '' }: { p: Leader; className?: string }) => <div className={`overflow-hidden bg-[#dfe6ea] ${className}`}>{p.photo ? <Image src={p.photo.url} alt={`Portrait of ${p.name}`} width={p.photo.width} height={p.photo.height} className="h-full w-full object-cover" /> : <Silhouette />}</div>
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true" className="h-9 w-9 fill-none stroke-[#14C38E] stroke-[1.6]"><path d={d} /></svg>
type Entry = { key: string; pos: Position | null; leader: Leader | null; role: string; category: string; group?: string }
/** Every planned position gets a card: the person once confirmed, otherwise "To be confirmed". Extra people without a position follow. */
function entriesFor(team: 'board' | 'executive', leaders: Leader[]): Entry[] {
  const used = new Set<number>()
  const base: Entry[] = POSITIONS.filter(p => p.team === team).map(pos => { const l = leaders.find(x => x.slot === pos.value && x.team === team) ?? null; if (l) used.add(l.id); return { key: pos.value, pos, leader: l, role: l?.role || pos.role, category: l?.category || pos.category || 'non-executive', group: pos.group } })
  const extra: Entry[] = leaders.filter(l => l.team === team && !used.has(l.id)).map(l => ({ key: `x-${l.id}`, pos: null, leader: l, role: l.role, category: l.category }))
  return [...base, ...extra]
}
const Tbc = ({ dark = false }: { dark?: boolean }) => <span className={`inline-block rounded-full border px-3 py-0.5 text-xs font-semibold ${dark ? 'border-white/30 text-[#aebdc9]' : 'border-[var(--line)] text-[var(--muted)]'}`}>To be confirmed</span>
const h2 = 'text-[clamp(28px,4vw,40px)] font-semibold leading-tight'

export default function LeadershipPage({ go }: { go: (page: string) => void }) {
  const [leaders, setLeaders] = useState<Leader[] | null>(null), [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState(''), [open, setOpen] = useState<{ list: Leader[]; i: number } | null>(null), [committee, setCommittee] = useState<number | null>(null), [lvl, setLvl] = useState<number | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { fetch('/leaders', { cache: 'no-store' }).then(r => r.json()).then(d => setLeaders(d.leaders ?? [])).catch(() => setFailed(true)) }, [])
  const boardEntries = entriesFor('board', leaders ?? []), execEntries = entriesFor('executive', leaders ?? [])
  const board = boardEntries.flatMap(x => x.leader ? [x.leader] : []), execs = execEntries.flatMap(x => x.leader ? [x.leader] : [])
  const shown = boardEntries.filter(x => !filter || x.category === filter)
  useEffect(() => { const d = dialog.current; if (!d) return; if ((open || committee !== null) && !d.open) d.showModal(); if (!open && committee === null && d.open) d.close() }, [open, committee])
  const close = () => { setOpen(null); setCommittee(null) }
  const nav = (n: number) => open && setOpen({ list: open.list, i: (open.i + n + open.list.length) % open.list.length })
  const cur = open ? open.list[open.i] : null

  return <div>
    <section className="relative overflow-hidden bg-[#0B1F3A] text-white"><div className="section !py-24 sm:!py-32">
      <nav aria-label="Breadcrumb" className="text-sm text-[#c4d0da]"><button onClick={() => go('Home')} className="hover:underline">Home</button> / <button onClick={() => go('About')} className="hover:underline">About Us</button> / <span aria-current="page">Leadership</span></nav>
      <h1 className="mt-8 max-w-[14ch] text-[clamp(40px,7vw,76px)] font-semibold leading-[1.05]">Leadership That Inspires Confidence.</h1>
      <p className="mt-7 max-w-[60ch] border-l-[3px] border-[#14C38E] pl-5 text-lg text-[#d6dfe6]">Meet the people responsible for guiding Manshya Bank’s vision, strengthening institutional integrity and delivering sustainable financial growth. Our leadership brings together experience, strategic thinking and a commitment to building a trusted financial institution.</p>
    </div></section>
    <nav aria-label="On this page" className="sticky top-0 z-20 border-b border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur"><ul className="section flex gap-1 overflow-x-auto !py-0">{[['board', 'Board of Directors'], ['executive', 'Executive Management'], ['framework', 'Governance Framework'], ['committees', 'Board Committees'], ['policies', 'Policies']].map(([id, label]) => <li key={id}><a href={`#${id}`} className="block whitespace-nowrap px-3 py-4 text-sm text-[var(--muted)] hover:text-[var(--text)]">{label}</a></li>)}</ul></nav>

    <section id="board" className="section"><h2 className={h2}>Our Board of Directors</h2>
      <p className="mt-3 mb-8 max-w-[62ch] text-[var(--muted)]">Our Board provides strategic direction, independent oversight and responsible governance, so that Manshya Bank operates with integrity, accountability and a long-term commitment to its stakeholders.</p>
      <p className="mb-6 rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4 text-sm leading-6 text-[var(--muted)]">{failed ? 'We could not load every profile. Please refresh the page. ' : ''}These are the positions on our planned Board. Names, photographs and biographies are shown as <b>to be confirmed</b> until each appointment is approved and announced, and all appointments are subject to regulatory approval.</p>
      <div role="group" aria-label="Filter directors by role" className="mb-6 flex flex-wrap gap-2">{filters.map(([v, l]) => <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v)} className={`min-h-10 rounded-full border px-4 text-sm font-medium ${filter === v ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white' : 'border-[var(--line)]'}`}>{l}</button>)}</div>
      <p className="sr-only" aria-live="polite">{shown.length} of {boardEntries.length} positions shown</p>
      <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">{shown.map(x => { const p = x.leader; return <article key={x.key} className="flex flex-col overflow-hidden rounded-2xl border border-[var(--line)] border-t-[3px] border-t-[#14C38E] bg-[var(--surface)]">{p ? <Portrait p={p} className="aspect-[4/5]" /> : <div className="aspect-[4/5] overflow-hidden"><Silhouette /></div>}<div className="flex flex-1 flex-col gap-2 p-5"><h3 className="text-xl font-semibold">{p ? p.name : 'Name to be confirmed'}</h3><p className="text-sm font-semibold text-[var(--green)]">{x.role}</p>{p ? <><p className="text-sm text-[var(--muted)]">{p.summary}</p>{p.qualifications && <p className="text-sm"><b>Qualifications:</b> {p.qualifications}</p>}{p.experience && <p className="text-sm"><b>Experience:</b> {p.experience}</p>}{p.expertise.length > 0 && <ul className="flex flex-wrap gap-1.5">{p.expertise.map(t => <li key={t} className="rounded-full border border-[var(--line)] px-2.5 py-0.5 text-xs">{t}</li>)}</ul>}<div className="mt-auto flex items-center justify-between pt-3"><button className="min-h-11 rounded-xl bg-[#0B1F3A] px-5 text-sm font-semibold text-white" aria-label={`View profile: ${p.name}, ${p.role}`} onClick={() => setOpen({ list: board, i: board.indexOf(p) })}>View profile</button>{p.linkedin && <a href={p.linkedin} rel="noopener noreferrer" target="_blank" aria-label={`${p.name} on LinkedIn`} className="grid h-9 w-9 place-items-center rounded-full border border-[var(--line)] text-xs font-semibold">in</a>}</div></> : <div className="mt-1 space-y-2"><p className="text-sm text-[var(--muted)]">Biography, qualifications and experience to be confirmed.</p><Tbc /></div>}</div></article> })}</div>
    </section>

    <section id="executive" className="bg-[#0B1F3A] text-[#e8edf1]"><div className="section"><h2 className={`${h2} text-white`}>Executive Management Team</h2>
      <p className="mt-3 mb-8 max-w-[62ch] text-[#aebdc9]">Our executive leadership team turns the bank’s strategic vision into operational excellence, innovation and sustainable performance.</p>
      <p className="mb-8 rounded-xl border border-white/20 p-4 text-sm leading-6 text-[#aebdc9]">These are the planned executive roles. Names, photographs and biographies are <b>to be confirmed</b> until each appointment is approved and announced.</p>
      <div className="grid gap-x-10 md:grid-cols-2">{execEntries.map(x => { const p = x.leader; return <div key={x.key} className="contents">{x.group && <h3 className={`col-span-full mb-1 text-xl font-semibold text-[#7be3bf] ${x.key === 'exec-ceo' ? '' : 'mt-8'}`}>{x.group}</h3>}<article className="grid grid-cols-[64px_1fr_auto] items-center gap-4 border-b border-white/15 py-5">{p ? <Portrait p={p} className="h-16 w-16 rounded-full" /> : <div className="h-16 w-16 overflow-hidden rounded-full"><Silhouette /></div>}<div><h3 className="text-lg font-semibold text-white">{p ? p.name : 'Name to be confirmed'}</h3><p className="text-sm text-[#7be3bf]">{x.role}</p>{p ? <p className="mt-1 line-clamp-2 text-sm text-[#aebdc9]">{p.summary}</p> : <p className="mt-1 text-sm text-[#aebdc9]">Biography to be confirmed.</p>}</div>{p ? <button className="min-h-11 rounded-xl border border-white/40 px-4 text-sm hover:bg-[#14C38E] hover:text-[#0B1F3A]" aria-label={`View profile: ${p.name}, ${p.role}`} onClick={() => setOpen({ list: execs, i: execs.indexOf(p) })}>Profile</button> : <Tbc dark />}</article></div> })}</div>
    </div></section>

    <section id="framework" className="section"><h2 className={h2}>Our Governance Framework</h2><p className="mt-3 mb-8 text-[var(--muted)]">Select a level to see what it is responsible for.</p>
      <div className="mx-auto flex max-w-[760px] flex-col">{LEVELS.map(([t, d], i) => <div key={t}>{i > 0 && <div aria-hidden="true" className="mx-auto h-7 w-0.5 bg-[#14C38E]" />}<button aria-expanded={lvl === i} aria-controls={`lvl-${i}`} onClick={() => setLvl(lvl === i ? null : i)} className={`flex min-h-14 w-full items-center justify-between gap-4 rounded-xl border px-5 py-4 text-left ${lvl === i ? 'border-[#14C38E] bg-[#0B1F3A] text-white' : 'border-[var(--line)] bg-[var(--surface)]'}`}><strong className="text-lg">{t}</strong><span aria-hidden="true" className={`text-[#14C38E] transition-transform ${lvl === i ? 'rotate-45' : ''}`}>+</span></button><div id={`lvl-${i}`} hidden={lvl !== i} className="mx-5 border-x border-[var(--line)] px-5 py-4 text-[var(--muted)]">{d}</div></div>)}</div>
    </section>

    <section id="committees" className="bg-[var(--soft)]"><div className="section"><h2 className={h2}>Board Committees</h2><p className="mt-3 mb-8 max-w-[62ch] text-[var(--muted)]">Our governance framework provides for six Board committees that give focused oversight of the areas that matter most to the bank and its stakeholders. Committee membership is confirmed when Board appointments are made.</p>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">{COMMITTEES.map((c, i) => <article key={c.title} className="flex flex-col gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"><Icon d={c.icon} /><h3 className="text-xl font-semibold">{c.title}</h3><p className="text-sm text-[var(--muted)]">{c.text}</p><ul className="list-disc pl-5 text-sm text-[var(--muted)]">{c.focus.map(f => <li key={f}>{f}</li>)}</ul><button className="mt-auto min-h-11 self-start rounded-xl border border-[var(--line)] px-5 text-sm font-semibold hover:bg-[var(--soft)]" onClick={() => setCommittee(i)}>View committee details</button></article>)}</div>
    </div></section>

    <section className="section"><h2 className={h2}>Leadership Built on Trust. Driven by Purpose.</h2><div className="mt-10 grid gap-9 sm:grid-cols-2 lg:grid-cols-4">{PRINCIPLES.map(([t, d, ic]) => <div key={t}><Icon d={ic} /><h3 className="mt-3 text-xl font-semibold">{t}</h3><p className="mt-1 text-[var(--muted)]">{d}</p></div>)}</div></section>

    <section id="policies" className="border-t border-[var(--line)]"><div className="section"><h2 className={h2}>Committed to Responsible Banking</h2><p className="mt-3 mb-8 max-w-[62ch] text-[var(--muted)]">These policies are published now. Our governance framework, board charter, code of ethics and annual reports will be added here as they are approved.</p>
      <ul className="grid gap-x-9 md:grid-cols-2">{POLICIES.map(([t, target, meta]) => <li key={t}><button onClick={() => go(target)} className="flex w-full items-center justify-between gap-3 border-b border-[var(--line)] py-4 text-left hover:text-[var(--green)]"><span>{t}<br /><small className="text-[var(--muted)]">{meta}</small></span><span aria-hidden="true">→</span></button></li>)}</ul>
    </div></section>

    <section className="bg-[#0B1F3A] text-center text-white"><div className="section"><h2 className={h2}>Building the Future of Banking Together.</h2><p className="mx-auto mt-5 mb-8 max-w-[58ch] text-[#bccad5]">At Manshya Bank, our leadership is committed to building lasting relationships, strengthening financial confidence and creating opportunities for individuals, businesses and communities.</p><button onClick={() => go('Contact')} className="inline-flex min-h-12 items-center rounded-xl bg-[#14C38E] px-6 font-semibold text-[#0B1F3A] hover:bg-[#42d3a7]">Contact Manshya Bank</button></div></section>

    <dialog ref={dialog} onClose={close} onClick={e => { if (e.target === dialog.current) close() }} aria-labelledby="lead-title" className="m-auto max-h-[90vh] w-[min(760px,94vw)] overflow-auto rounded-2xl bg-[var(--surface)] p-0 text-[var(--text)] backdrop:bg-[#061018]/65">
      <button aria-label="Close" onClick={close} className="absolute right-3 top-2 text-3xl leading-none">×</button>
      {cur && <div className="grid gap-7 p-8 sm:grid-cols-[200px_1fr]"><Portrait p={cur} className="aspect-[4/5] max-w-[200px]" /><div><h3 id="lead-title" className="text-3xl font-semibold">{cur.name}</h3><p className="font-semibold text-[var(--green)]">{cur.role}</p><p className="mt-4 text-[var(--muted)]">{cur.biography || cur.summary}</p>{cur.qualifications && <><h4 className="mt-5 text-sm font-semibold">Academic qualifications</h4><p className="text-sm text-[var(--muted)]">{cur.qualifications}</p></>}{cur.experience && <><h4 className="mt-4 text-sm font-semibold">Professional experience</h4><p className="text-sm text-[var(--muted)]">{cur.experience}</p></>}{cur.expertise.length > 0 && <><h4 className="mt-4 text-sm font-semibold">Areas of expertise</h4><ul className="list-disc pl-5 text-sm text-[var(--muted)]">{cur.expertise.map(t => <li key={t}>{t}</li>)}</ul></>}{open && open.list.length > 1 && <div className="mt-6 flex gap-3"><button className="min-h-10 rounded-xl border border-[var(--line)] px-4 text-sm" onClick={() => nav(-1)}>Previous</button><button className="min-h-10 rounded-xl border border-[var(--line)] px-4 text-sm" onClick={() => nav(1)}>Next</button></div>}</div></div>}
      {committee !== null && <div className="p-8"><h3 id="lead-title" className="text-3xl font-semibold">{COMMITTEES[committee].title}</h3><p className="mt-3 text-[var(--muted)]">{COMMITTEES[committee].text}</p><h4 className="mt-5 text-sm font-semibold">Focus areas</h4><ul className="list-disc pl-5 text-sm text-[var(--muted)]">{COMMITTEES[committee].focus.map(f => <li key={f}>{f}</li>)}</ul><h4 className="mt-5 text-sm font-semibold">Members</h4><p className="text-sm text-[var(--muted)]">Committee members are named once the Board is appointed.</p></div>}
    </dialog>
  </div>
}
