'use client'
import { useMarket } from './useMarket'
import { useState, type FormEvent } from 'react'
import { formatMoney } from '@/lib/money'
import { api, ApiError, Banner, card, Field, PasswordField, primary, Row, when } from './banking-ui'

export type Commitment = { feeNgwee: number; termsVersion: string; points: string[]; phrase: string; acceptedAt: string | null; paidAt: string | null; instructions: string | null }

/** Shows the founding commitment fee: accept the non-refundable terms, pay, then a receipt-style summary. It is never shown as a balance. */
export default function CommitmentPanel({ c, accountNumber, onDone }: { c: Commitment; accountNumber: string; onDone: () => Promise<void> }) {
  const { info: m } = useMarket()
  const [agreed, setAgreed] = useState(false), [typed, setTyped] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [fe, setFe] = useState<Record<string, string>>({})
  const fee = formatMoney(c.feeNgwee)
  async function accept(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setFe({})
    try { await api('commitment-accept', { understood: agreed, typed, password }); await onDone() } catch (er) { setError(er instanceof Error ? er.message : 'Please try again.'); setFe(er instanceof ApiError ? er.errors : {}) } finally { setBusy(false) }
  }
  if (c.paidAt) return <div className={card}><p className="eyebrow">FOUNDING MEMBER</p><h2 className="mt-2 text-2xl font-semibold">Fee received</h2>
    <dl className="mt-4 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><Row label="Fee">{fee}</Row><Row label="Received">{when(c.paidAt)}</Row><Row label="Refund">Non-refundable</Row><Row label="Deposit">No</Row></dl></div>
  if (c.acceptedAt) return <div className={card}><p className="eyebrow">FOUNDING COMMITMENT</p><h2 className="mt-2 text-2xl font-semibold">Pay {fee}</h2>
    <dl className="mt-4 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><Row label="Reference"><span className="font-mono">{accountNumber}</span></Row><Row label="Accepted">{when(c.acceptedAt)}</Row><Row label="Refund">Non-refundable</Row></dl>
    <p className="mt-4 text-sm leading-6">{c.instructions ?? `Call ${m.phone} for payment details.`}</p></div>
  return <form onSubmit={accept} noValidate className={`${card} space-y-5`}><p className="eyebrow">FOUNDING COMMITMENT</p><h2 className="text-2xl font-semibold">{fee} · Non-refundable</h2>
    <ul className="list-disc space-y-3 pl-5 text-sm leading-6">{c.points.map(x => <li key={x}>{x}</li>)}</ul>
    <p className="text-xs text-[var(--muted)]"><a className="underline" href="/terms" target="_blank" rel="noreferrer">Terms</a> v{c.termsVersion}</p>
    {error && <Banner tone="error">{error}</Banner>}
    <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I accept: {fee} is non-refundable, not a deposit, and does not activate my account.</label>
    <Field id="cm-typed" label={`Type ${c.phrase}`} value={typed} onChange={setTyped} error={fe.typed} autoComplete="off" />
    <PasswordField id="cm-password" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !agreed || typed.trim().toUpperCase() !== c.phrase || !password}>{busy ? 'Saving…' : 'Accept'}</button></form>
}
