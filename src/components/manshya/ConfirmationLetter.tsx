'use client'
import { useEffect, useState } from 'react'
import logo from './assets/manshya-logo.png'
import { api, Banner, card, primary, secondary } from './banking-ui'

type Letter = { address: string; accountNumber: string; type: string; currency: string; status: string; holderName: string; openedAt: string; commitmentPaidAt: string | null; reference: string }
type Result = { live: boolean; issuedAt: string; letters: Letter[] }
/** Print only the letter: copy it, with the page's stylesheets only (no scripts), into an off-screen A4 frame and print that. */
function printLetter() {
  const letter = document.getElementById('account-letter'); if (!letter) return
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(n => n.outerHTML).join('')
  const frame = document.createElement('iframe'); frame.setAttribute('title', 'Account letter for printing'); frame.setAttribute('data-letter-print', 'true')
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;background:#fff'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!; doc.open()
  doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="${location.href}"><title>Manshya account confirmation letter</title>${styles}<style>@page{size:A4;margin:10mm}html,body{background:#fff!important;margin:0;color:#10202f}body{padding:0}#account-letter{max-width:none!important;border:0!important;padding:0!important;margin:0!important;font-size:12.5px!important;line-height:1.45!important}#account-letter dl>div{padding-top:3px!important;padding-bottom:3px!important}#account-letter .mt-6{margin-top:14px!important}#account-letter .mt-5{margin-top:12px!important}</style></head><body>${letter.outerHTML}</body></html>`)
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
const day = (iso: string) => new Date(iso).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'long', year: 'numeric' })

export default function ConfirmationLetter() {
  const [data, setData] = useState<Result | null>(null), [error, setError] = useState(''), [pick, setPick] = useState(0)
  useEffect(() => { api<Result>('confirmation-letter').then(setData).catch(e => setError(e instanceof Error ? e.message : 'Could not load your letter.')) }, [])
  if (error) return <Banner tone="error">{error}</Banner>
  if (!data) return <div role="status" className={card}>Preparing your letter…</div>
  const l = data.letters[pick]
  if (!l) return <Banner>Your confirmation letter is available once your application is approved.</Banner>
  return <div className="space-y-5">
    <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
      <div><h2 className="text-2xl font-semibold">Account confirmation letter</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">A letter confirming your account details. Print it or choose “Save as PDF” in the print window.</p></div>
      <div className="flex flex-wrap gap-3">{data.letters.length > 1 && <select aria-label="Account" className="field !w-auto" value={pick} onChange={e => setPick(Number(e.target.value))}>{data.letters.map((x, i) => <option key={x.accountNumber} value={i}>{x.type} · {x.accountNumber}</option>)}</select>}
        <button type="button" className={primary} onClick={printLetter}>Print or save as PDF</button></div>
    </div>
    <article id="account-letter" className="mx-auto max-w-[760px] rounded-2xl border border-[var(--line)] bg-white p-8 text-[15px] leading-7 text-[#10202f] sm:p-12">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#d7e0e7] pb-5">
        <div>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={logo.src} alt="Manshya" width={190} height={43} className="h-auto w-[190px]" /><p className="mt-2 text-xs text-[#4b5d6b]">Manshya Bank Ltd, a division of VINK Group Pty Ltd</p></div>
        <div className="text-right text-xs leading-5 text-[#4b5d6b]">iMpandala Farmhouse, Shiwa Ng’andu Estate<br />Off Great North Road, Shiwa Ng’andu District<br />Muchinga Province, Zambia<br />+260 955 548 500</div>
      </header>
      <p className="mt-6 text-sm">Date: <b>{day(data.issuedAt)}</b><br />Reference: <b className="font-mono">{l.reference}</b></p>
      <p className="mt-6 font-semibold">To whom it may concern</p>
      <h3 className="mt-2 text-lg font-bold tracking-wide text-[#0B1F3A]">CONFIRMATION OF ACCOUNT</h3>
      <p className="mt-3">We confirm that <b>{l.holderName}</b> has been approved to hold an account with Manshya, with the following details.</p>
      <dl className="mt-4 divide-y divide-[#d7e0e7] rounded-lg border border-[#d7e0e7] px-4 text-sm">
        {[['Account holder', l.holderName], ...(l.address ? [['Residential address', l.address]] : []), ['Account number', l.accountNumber], ['Account type', l.type], ['Currency', l.currency === 'ZMW' ? 'Zambian kwacha (ZMW)' : l.currency], ['Account opened', day(l.openedAt)], ['Status', l.status === 'active' ? 'Active' : 'Approved']].map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-[#4b5d6b]">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
      </dl>
      {!data.live && <div className="mt-5 rounded-lg border border-[#d7e0e7] bg-[#f4f7f9] p-4 text-sm leading-6">
        <p className="font-semibold">Important</p>
        <p className="mt-1">Manshya’s banking licence registration is in progress and we do not yet hold a banking licence. Until the Bank of Zambia grants our licence and our banking system is approved, this account cannot receive deposits or make transfers, withdrawals or payments, and its balance is K 0.00.{l.commitmentPaidAt ? ` The holder paid a non-refundable founding commitment fee on ${day(l.commitmentPaidAt)}. That fee is not a deposit and is not part of any balance.` : ''}</p>
        <p className="mt-2">This letter is not a bank reference, a statement of funds, income or creditworthiness, or confirmation that Manshya is licensed.</p></div>}
      <p className="mt-5 text-sm">This letter confirms the account details above as at the date shown. To check that it is genuine, call +260 955 548 500 and quote the reference within 90 days of the date.</p>
      <p className="mt-6 text-sm">Yours faithfully,<br /><b>Customer Operations</b><br />Manshya Bank Ltd, a division of VINK Group Pty Ltd</p>
      <p className="mt-6 border-t border-[#d7e0e7] pt-3 text-xs text-[#4b5d6b]">Issued electronically. Valid without a signature when the reference is confirmed with us.</p>
    </article>
    <p className="text-center text-xs text-[var(--muted)]"><button type="button" className={`${secondary} !min-h-9 !px-4`} onClick={printLetter}>Print again</button></p>
  </div>
}
