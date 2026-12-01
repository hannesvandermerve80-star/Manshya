'use client'
import { useState, type FormEvent } from 'react'
import { api, ApiError, Banner, card, Field, PasswordField, primary, secondary, when } from './banking-ui'
import { formatMoney } from '@/lib/money'
import { useLoad } from './BankingExtras'

type Code = { id: number; reference: string; amount: number; status: 'ready' | 'collected' | 'cancelled' | 'expired'; expiresAt: string; createdAt: string; collectedAt: string | null }
const label: Record<Code['status'], string> = { ready: 'Ready to use', collected: 'Collected', cancelled: 'Cancelled', expired: 'Expired' }

export default function CashCode({ accountNumber, onDone }: { accountNumber: string; onDone: () => Promise<void> }) {
  const { data, error, reload } = useLoad<{ limit: number; hours: number; codes: Code[] }>('cashouts')
  const [amount, setAmount] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false)
  const [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [shown, setShown] = useState<{ code: string; reference: string; amount: number; hours: number } | null>(null)
  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(''); setFe({}); setShown(null)
    try { const r = await api<{ code: string; reference: string; amount: number; expiresHours: number }>('cashout-request', { accountNumber, amount, password }); setShown({ code: r.code, reference: r.reference, amount: r.amount, hours: r.expiresHours }); setAmount(''); setPassword(''); await reload(); await onDone() }
    catch (er) { setErr(er instanceof Error ? er.message : 'Request failed.'); setFe(er instanceof ApiError ? er.errors : {}) } finally { setBusy(false) }
  }
  async function cancel(id: number) { setErr(''); try { await api('cashout-cancel', { id }); await reload() } catch (er) { setErr(er instanceof Error ? er.message : 'Could not cancel.') } }
  return <div className="space-y-6">
    <form onSubmit={create} className={`${card} space-y-5`} noValidate>
      <h2 className="text-2xl font-semibold">Cash code</h2>
      <p className="text-sm leading-6 text-[var(--muted)]">Take cash out without a card. We give you a one-time 8-digit code. Show your ID and read the code to a Manshya counter or agent, who pays you the cash. The same code is what an ATM will accept once we connect to an ATM network. Your balance is reduced only when the cash is handed over, and the code works for {data?.hours ?? 24} hours.</p>
      {(error || err) && <Banner tone="error">{error || err}</Banner>}
      {shown && <div role="status" className="rounded-xl border border-[#59b494] bg-[var(--mint)] p-5 text-center"><p className="text-sm">Your cash code for {formatMoney(shown.amount)} ({shown.reference})</p><p className="my-2 font-mono text-4xl font-bold tracking-[0.3em]">{shown.code}</p><p className="text-sm">Write it down now. For your safety it is shown only once and never by email or SMS. Valid for {shown.hours} hours. Never share it with anyone except the person paying you.</p></div>}
      <div className="grid gap-5 sm:grid-cols-2"><Field id="cc-amount" label="Amount (K)" value={amount} onChange={setAmount} error={fe.amount} inputMode="decimal" placeholder="0.00" hint={data ? `Up to ${formatMoney(data.limit)} per code.` : undefined} /></div>
      <PasswordField id="cc-password" value={password} onChange={setPassword} error={fe.password} />
      <button type="submit" className={primary} disabled={busy || !amount || !password}>{busy ? 'Creating…' : 'Create cash code'}</button>
    </form>
    {!!data?.codes.length && <div className={card}><h3 className="text-lg font-semibold">Your cash codes</h3><ul className="mt-3 divide-y divide-[var(--line)]">{data.codes.map(c => <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div><p className="font-medium">{formatMoney(c.amount)} <span className="font-mono text-xs text-[var(--muted)]">{c.reference}</span></p><p className="text-[var(--muted)]">{c.status === 'ready' ? `Expires ${when(c.expiresAt)}` : c.status === 'collected' && c.collectedAt ? `Collected ${when(c.collectedAt)}` : `Created ${when(c.createdAt)}`}</p></div><div className="flex items-center gap-3"><span className="rounded-full bg-[var(--soft)] px-3 py-1 text-xs font-semibold">{label[c.status]}</span>{c.status === 'ready' && <button type="button" className={`${secondary} !min-h-9 !px-4`} onClick={() => void cancel(c.id)}>Cancel</button>}</div></li>)}</ul></div>}
  </div>
}
