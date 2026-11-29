'use client'
import { useState, type FormEvent } from 'react'
import { formatMoney } from '@/lib/money'
import { api, ApiError, Banner, card, Field, PasswordField, primary, Row, when } from './banking-ui'

export type Commitment = { feeNgwee: number; termsVersion: string; points: string[]; phrase: string; acceptedAt: string | null; paidAt: string | null; instructions: string | null }

/** Shows the founding commitment fee: accept the non-refundable terms, pay, then a receipt-style summary. It is never shown as a balance. */
export default function CommitmentPanel({ c, accountNumber, onDone }: { c: Commitment; accountNumber: string; onDone: () => Promise<void> }) {
  const [agreed, setAgreed] = useState(false), [typed, setTyped] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [fe, setFe] = useState<Record<string, string>>({})
  const fee = formatMoney(c.feeNgwee)
  async function accept(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setFe({})
    try { await api('commitment-accept', { understood: agreed, typed, password }); await onDone() } catch (er) { setError(er instanceof Error ? er.message : 'Please try again.'); setFe(er instanceof ApiError ? er.errors : {}) } finally { setBusy(false) }
  }
  if (c.paidAt) return <div className={card}><p className="eyebrow">FOUNDING MEMBER</p><h2 className="mt-2 text-2xl font-semibold">Your founding commitment fee is received</h2>
    <dl className="mt-4 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-5"><Row label="Commitment fee paid">{fee}</Row><Row label="Refund">Non-refundable</Row><Row label="Received">{when(c.paidAt)}</Row><Row label="Account balance">K 0.00. The fee is not a deposit.</Row><Row label="Transactions">Not available until we are licensed</Row></dl>
    <p className="mt-4 text-sm leading-6 text-[var(--muted)]">Thank you for backing Manshya. You cannot deposit, transfer, withdraw or pay until the Bank of Zambia grants our banking licence and our banking system is approved. We will email you when that happens.</p></div>
  if (c.acceptedAt) return <div className={card}><p className="eyebrow">FOUNDING COMMITMENT</p><h2 className="mt-2 text-2xl font-semibold">Pay your {fee} founding commitment fee</h2>
    <p className="mt-3 text-sm leading-6 text-[var(--muted)]">You accepted on {when(c.acceptedAt)}. Pay <b className="text-[var(--text)]">{fee}</b> and use your account number <b className="font-mono text-[var(--text)]">{accountNumber}</b> as the payment reference. The fee is non-refundable.</p>
    <p className="mt-3 text-sm leading-6">{c.instructions ?? 'Call +260 955 548 500 for our payment details and we will confirm them with you.'}</p>
    <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Your account shows the fee here once our staff confirm they have received it. Until we are licensed you cannot transact.</p></div>
  return <form onSubmit={accept} noValidate className={`${card} space-y-5`}><p className="eyebrow">FOUNDING COMMITMENT · {fee} · NON-REFUNDABLE</p><h2 className="text-2xl font-semibold">Read this before you pay anything</h2>
    <ul className="list-disc space-y-3 pl-5 text-sm leading-6">{c.points.map(x => <li key={x}>{x}</li>)}</ul>
    <p className="text-xs text-[var(--muted)]">Terms and Conditions version {c.termsVersion}. Read the full <a className="underline" href="/terms" target="_blank" rel="noreferrer">Terms</a>.</p>
    {error && <Banner tone="error">{error}</Banner>}
    <label className="flex items-start gap-3 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I have read the points above. I understand that {fee} is non-refundable, is not a deposit, and that I cannot transact until Manshya is licensed.</label>
    <Field id="cm-typed" label={<>Type <b>{c.phrase}</b> to confirm</>} value={typed} onChange={setTyped} error={fe.typed} autoComplete="off" />
    <PasswordField id="cm-password" value={password} onChange={setPassword} error={fe.password} />
    <button className={primary} disabled={busy || !agreed || typed.trim().toUpperCase() !== c.phrase || !password}>{busy ? 'Saving…' : 'I accept and want to pay'}</button></form>
}
