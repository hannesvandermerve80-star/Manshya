import type { ReactNode } from 'react'

/** Simple drawn marks for the card networks. Shown to say which networks we are working towards, never to say a card exists. */
export function VisaMark() {
  return <img src="/visa-logo.png" alt="Visa" width={562} height={184} className="h-8 w-auto" />
}
export function MastercardMark() {
  return <svg viewBox="0 0 40 26" width="46" height="30" role="img" aria-label="Mastercard"><circle cx="14" cy="13" r="12" fill="#EB001B" /><circle cx="26" cy="13" r="12" fill="#F79E1B" /><path d="M20 3.6a12 12 0 0 1 0 18.8 12 12 0 0 1 0-18.8z" fill="#FF5F00" /></svg>
}

export function AmexMark() {
  return <img src="/amex-logo.png" alt="American Express" width={256} height={256} className="h-10 w-10 rounded-[3px]" />
}

/** The top of the footer: logo, card networks and app install on one row, so the footer stays short. The process sits behind a disclosure. */
export default function FooterTop({ brand, onInstall }: { brand: ReactNode; onInstall: () => void }) {
      return (
    <div className="grid items-start gap-6 border-b border-[var(--line)] pb-6 md:grid-cols-[1fr_auto_auto] md:gap-12">
      <div>{brand}<p className="mt-3 text-base text-[var(--muted)]">Banking that begins with you.</p></div>
      <div className="flex flex-col items-center md:px-4">
        <div className="flex w-full items-center gap-3 text-xs font-medium text-[var(--muted)]"><span aria-hidden="true" className="h-px flex-1 bg-[var(--line)]" />Cards<span aria-hidden="true" className="h-px flex-1 bg-[var(--line)]" /></div>
        <div className="mt-4 flex items-center justify-center gap-6 text-[var(--text)]"><VisaMark /><span aria-hidden="true" className="h-8 w-px bg-[var(--line)]" /><MastercardMark /><span aria-hidden="true" className="h-8 w-px bg-[var(--line)]" /><AmexMark /></div>
      </div>
      <div>
        <p className="text-sm font-semibold">Get the app</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={onInstall} aria-label="Install on iPhone: add Manshya to your Home Screen" className="min-h-11 rounded-xl transition-opacity hover:opacity-80"><img src="/store-app-store.png" alt="" width={307} height={100} className="store-badge h-11 w-auto" /></button>
          <button type="button" onClick={onInstall} aria-label="Install on Android: add the Manshya app from your browser" className="min-h-11 rounded-xl transition-opacity hover:opacity-80"><img src="/store-google-play.png" alt="" width={307} height={100} className="store-badge h-11 w-auto" /></button>
        </div>
              </div>
    </div>
  )
}
