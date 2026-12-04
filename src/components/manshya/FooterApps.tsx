import type { ReactNode } from 'react'

/** Simple drawn marks for the card networks. Shown to say which networks we are working towards, never to say a card exists. */
export function VisaMark() {
  return <svg viewBox="0 0 64 22" width="64" height="22" role="img" aria-label="Visa"><text x="32" y="18" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="800" fontStyle="italic" fontSize="21" letterSpacing="-0.5" fill="currentColor">VISA</text></svg>
}
export function MastercardMark() {
  return <svg viewBox="0 0 40 26" width="40" height="26" role="img" aria-label="Mastercard"><circle cx="14" cy="13" r="12" fill="#EB001B" /><circle cx="26" cy="13" r="12" fill="#F79E1B" /><path d="M20 3.6a12 12 0 0 1 0 18.8 12 12 0 0 1 0-18.8z" fill="#FF5F00" /></svg>
}

const PhoneGlyph = ({ children }: { children: ReactNode }) => <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#14C38E]/15 text-[var(--green)]" aria-hidden="true">{children}</span>
const apple = <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></svg>
const android = <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="3" width="12" height="18" rx="2" /><path d="M10 6h4M11 18h2" /></svg>

const steps: [string, string, 'done' | 'next' | 'later'][] = [
  ['Sandbox integration', 'Complete. Our card integration works in the card networks\u2019 test (sandbox) environments, with no real money or real cards.', 'done'],
  ['Banking licence', 'In the process of registration. Production access follows our licence.', 'next'],
  ['Production approval', 'Once the licence is approved, we move the integration to production with Visa and Mastercard. Their approval is theirs to give.', 'later'],
  ['Cards go live', 'Only then do we issue cards. We will announce it here and write to people with an account.', 'later'],
]

export default function FooterApps({ onInstall }: { onInstall: () => void }) {
  const button = 'group flex min-h-14 items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-start transition-colors hover:border-[var(--green)]'
  return (
    <section aria-label="Mobile app and card networks" className="grid gap-10 border-t border-[var(--line)] py-10 lg:grid-cols-2 lg:gap-14">
      <div>
        <h3 className="text-lg font-semibold">Get the Manshya app</h3>
        <p className="mt-2 max-w-[460px] text-sm leading-6 text-[var(--muted)]">Add Manshya to your phone in seconds. It opens full screen like any app, with PIN or fingerprint lock and phone alerts. No store account needed.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" onClick={onInstall} className={button}><PhoneGlyph>{apple}</PhoneGlyph><span><span className="block text-[11px] tracking-wide text-[var(--muted)]">ON</span><span className="block text-base leading-5 font-semibold">iPhone</span><span className="block text-xs text-[var(--muted)]">Add to Home Screen</span></span></button>
          <button type="button" onClick={onInstall} className={button}><PhoneGlyph>{android}</PhoneGlyph><span><span className="block text-[11px] tracking-wide text-[var(--muted)]">ON</span><span className="block text-base leading-5 font-semibold">Android</span><span className="block text-xs text-[var(--muted)]">Install the app</span></span></button>
        </div>
        <p className="mt-3 text-xs leading-5 text-[var(--muted)]">App Store and Google Play listings will follow once our banking licence is granted. <a className="font-medium underline" href="/app">Open the app</a></p>
      </div>
      <div>
        <h3 className="text-lg font-semibold">Cards: Visa and Mastercard</h3>
        <div className="mt-3 flex items-center gap-4 text-[var(--text)]"><span className="grid h-11 min-w-[92px] place-items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3"><VisaMark /></span><span className="grid h-11 min-w-[92px] place-items-center rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3"><MastercardMark /></span><span className="rounded-full border border-[var(--line)] px-3 py-1 text-xs font-semibold text-[var(--muted)]">Sandbox integration complete</span></div>
        <p className="mt-3 max-w-[520px] text-sm leading-6 text-[var(--muted)]">We plan to offer Visa and Mastercard cards. Our integration is built and tested in sandbox. It is not live in production, so we cannot issue real cards today. Here is the process:</p>
        <ol className="mt-3 max-w-[520px] space-y-2.5">{steps.map(([t, d, state], i) => <li key={t} className="flex gap-3 text-sm leading-6"><span aria-hidden="true" className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${state === 'done' ? 'bg-[#14C38E] text-[#0B1F3A]' : 'bg-[#14C38E]/15 text-[var(--green)]'}`}>{state === 'done' ? '\u2713' : i + 1}</span><span><b className="font-semibold">{t}.{state === 'done' && <span className="sr-only"> (done)</span>}</b> <span className="text-[var(--muted)]">{d}</span></span></li>)}</ol>
        <p className="mt-3 text-xs leading-5 text-[var(--muted)]">Visa and Mastercard are trademarks of their owners. Their marks are shown only to name the networks we are working towards; they do not mean we are approved for production or affiliated.</p>
      </div>
    </section>
  )
}
