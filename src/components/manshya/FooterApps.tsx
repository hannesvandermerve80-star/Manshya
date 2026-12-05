import type { ReactNode } from 'react'

/** Simple drawn marks for the card networks. Shown to say which networks we are working towards, never to say a card exists. */
export function VisaMark() {
  return <svg viewBox="0 0 64 22" width="52" height="18" role="img" aria-label="Visa"><text x="32" y="18" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="800" fontStyle="italic" fontSize="21" letterSpacing="-0.5" fill="currentColor">VISA</text></svg>
}
export function MastercardMark() {
  return <svg viewBox="0 0 40 26" width="34" height="22" role="img" aria-label="Mastercard"><circle cx="14" cy="13" r="12" fill="#EB001B" /><circle cx="26" cy="13" r="12" fill="#F79E1B" /><path d="M20 3.6a12 12 0 0 1 0 18.8 12 12 0 0 1 0-18.8z" fill="#FF5F00" /></svg>
}

const phone = (extra: ReactNode) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />{extra}</svg>

const steps: [string, string, boolean][] = [
  ['Sandbox integration', 'Complete. It works in the card networks’ test environments, with no real money or cards.', true],
  ['Banking licence', 'In the process of registration. Production access follows our licence.', false],
  ['Production approval', 'Once the licence is approved we move to production. Visa and Mastercard’s approval is theirs to give.', false],
  ['Cards go live', 'Only then do we issue cards. We will announce it here.', false],
]

/** The top of the footer: logo, card networks and app install on one row, so the footer stays short. The process sits behind a disclosure. */
export default function FooterTop({ brand, onInstall }: { brand: ReactNode; onInstall: () => void }) {
  const chip = 'grid h-10 min-w-[72px] place-items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-[var(--text)]'
  const button = 'flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold transition-colors hover:border-[var(--green)]'
  return (
    <div className="grid items-start gap-7 border-b border-[var(--line)] pb-8 md:grid-cols-[1fr_auto_auto] md:gap-12">
      <div>{brand}<p className="mt-3 text-base text-[var(--muted)]">Banking that begins with you.</p></div>
      <div>
        <p className="text-sm font-semibold">Cards</p>
        <div className="mt-2 flex items-center gap-2"><span className={chip}><VisaMark /></span><span className={chip}><MastercardMark /></span></div>
        <details className="group mt-2 max-w-[340px]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs text-[var(--muted)] underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">Sandbox integration complete. How cards will launch <span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span></summary>
          <ol className="mt-1 space-y-2 pb-1">{steps.map(([t, d, done], i) => <li key={t} className="flex gap-2.5 text-xs leading-5"><span aria-hidden="true" className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${done ? 'bg-[#14C38E] text-[#0B1F3A]' : 'bg-[#14C38E]/15 text-[var(--green)]'}`}>{done ? '✓' : i + 1}</span><span><b className="font-semibold">{t}.{done && <span className="sr-only"> (done)</span>}</b> <span className="text-[var(--muted)]">{d}</span></span></li>)}</ol>
          <p className="pb-1 text-[11px] leading-4 text-[var(--muted)]">We cannot issue real cards today. Visa and Mastercard are trademarks of their owners, shown only to name the networks we are working towards.</p>
        </details>
      </div>
      <div>
        <p className="text-sm font-semibold">Get the app</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={onInstall} className={button}>{phone(<path d="M10.5 18.5h3" />)}<span className="text-start leading-4"><span className="block text-[10px] font-normal text-[var(--muted)]">Add to Home Screen</span>iPhone</span></button>
          <button type="button" onClick={onInstall} className={button}>{phone(<path d="M10 5.5h4M11 18.5h2" />)}<span className="text-start leading-4"><span className="block text-[10px] font-normal text-[var(--muted)]">Install the app</span>Android</span></button>
        </div>
      </div>
    </div>
  )
}
