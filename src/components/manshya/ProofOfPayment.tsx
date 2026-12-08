'use client'
import { useEffect, useState } from 'react'
import logo from './assets/manshya-logo.png'
import { api, Banner, card, primary, secondary } from './banking-ui'
import { formatMoney } from '@/lib/money'

type Proof = { reference: string; issuedAt: string; paidAt: string; amount: number; kind: string; fromHolder: string; fromAccount: string; toName: string | null; toAccount: string | null; narrative: string; currency: string }
/** Print only the proof: copy it, with the page's stylesheets only (no scripts), into an off-screen A4 frame and print that. */
function printProof() {
  const el = document.getElementById('proof-of-payment'); if (!el) return
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(n => n.outerHTML).join('')
  const frame = document.createElement('iframe'); frame.setAttribute('title', 'Proof of payment for printing')
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;background:#fff'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!; doc.open()
  doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="${location.href}"><title>Manshya proof of payment</title>${styles}<style>@page{size:A4;margin:10mm}html,body{background:#fff!important;margin:0;color:#10202f}body{padding:0}#proof-of-payment{max-width:none!important;border:0!important;padding:0!important;margin:0!important;font-size:12.5px!important;line-height:1.45!important}#proof-of-payment dl>div{padding-top:3px!important;padding-bottom:3px!important}#proof-of-payment .mt-6{margin-top:14px!important}#proof-of-payment .mt-5{margin-top:12px!important}</style></head><body>${el.outerHTML}</body></html>`)
  doc.close()
  let tries = 0
  const ready = () => {
    const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[]
    const loaded = links.every(l => l.sheet !== null) && Array.from(doc.images).every(i => i.complete)
    if (!loaded && tries++ < 30) { window.setTimeout(ready, 100); return }
    window.setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); window.setTimeout(() => frame.remove(), 60_000) }, 300)
  }
  window.setTimeout(ready, 100)
}
const when = (iso: string) => new Date(iso).toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Shown only when the customer asks for it, or straight after they make a payment. The details come from the ledger, not from the screen. */
export default function ProofOfPayment({ reference, onClose }: { reference: string; onClose?: () => void }) {
  const [p, setP] = useState<Proof | null>(null), [error, setError] = useState('')
  useEffect(() => { setP(null); setError(''); api<{ proof: Proof }>('proof-of-payment', { reference }).then(r => setP(r.proof)).catch(e => setError(e instanceof Error ? e.message : 'Could not load your proof of payment.')) }, [reference])
  if (error) return <Banner tone="error">{error}</Banner>
  if (!p) return <div role="status" className={card}>Preparing your proof of payment…</div>
  const rows: [string, string][] = [['Payment reference', p.reference], ['Date and time', when(p.paidAt)], ['Amount paid', formatMoney(p.amount)], ['Type', p.kind], ['Paid from', `${p.fromHolder}, account ${p.fromAccount}`], ...(p.toAccount || p.toName ? [['Paid to', [p.toName, p.toAccount ? `account ${p.toAccount}` : ''].filter(Boolean).join(', ')] as [string, string]] : []), ['Description', p.narrative], ['Status', 'Successful']]
  return <div className="space-y-5">
    <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
      <div><h2 className="text-2xl font-semibold">Proof of payment</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Print it or choose “Save as PDF” in the print window.</p></div>
      <div className="flex flex-wrap gap-3"><button type="button" className={primary} onClick={printProof}>Print or save as PDF</button>{onClose && <button type="button" className={secondary} onClick={onClose}>Close</button>}</div>
    </div>
    <article id="proof-of-payment" className="mx-auto max-w-[760px] rounded-2xl border border-[var(--line)] bg-white p-8 text-[15px] leading-7 text-[#10202f] sm:p-12">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#d7e0e7] pb-5">
        <div>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={logo.src} alt="Manshya" width={190} height={43} className="h-auto w-[190px]" /><p className="mt-2 text-xs text-[#4b5d6b]">Manshya Bank Ltd, a division of VINK Group Pty Ltd</p></div>
        <div className="text-right text-xs leading-5 text-[#4b5d6b]">iMpandala Farmhouse, Shiwa Ng’andu Estate<br />Off Great North Road, Shiwa Ng’andu District<br />Muchinga Province, Zambia<br />+260 955 548 500</div>
      </header>
      <h3 className="mt-6 text-lg font-bold tracking-wide text-[#0B1F3A]">PROOF OF PAYMENT</h3>
      <p className="mt-1 text-sm">Issued: <b>{when(p.issuedAt)}</b></p>
      <dl className="mt-4 divide-y divide-[#d7e0e7] rounded-lg border border-[#d7e0e7] px-4 text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-2"><dt className="text-[#4b5d6b]">{k}</dt><dd className="font-medium sm:text-right">{v}</dd></div>)}
      </dl>
      <p className="mt-5 text-sm">This confirms that the payment above left the account shown. To check that it is genuine, call +260 955 548 500 and quote the payment reference.</p>
      <p className="mt-6 border-t border-[#d7e0e7] pt-3 text-xs text-[#4b5d6b]">Issued electronically. It does not show whether the receiving bank or wallet has credited the money.</p>
    </article>
  </div>
}
