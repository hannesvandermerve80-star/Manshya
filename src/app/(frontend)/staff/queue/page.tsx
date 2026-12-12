import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { formatMoney } from '@/lib/money'
import { kycLevels } from '@/lib/compliance'
import { TellerAction } from '@/components/staff/TellerDesk'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Staff queue', robots: { index: false, follow: false } }

/**
 * Decisions waiting for staff: withdrawal requests and bill payments (operations: approve, then a different person
 * pays; or reject), sanctions matches and KYC levels (compliance). Each decision is one ledger transaction.
 */
export default async function StaffQueue() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = user?.collection === 'admins' ? roleOf({ user }) : null
  if (role !== 'super-admin' && role !== 'operations' && role !== 'compliance') {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Staff queue</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with an operations, compliance or super-admin account, then open this page again.</p></main>
  }
  const isOps = role === 'operations' || role === 'super-admin', isCompliance = role === 'compliance' || role === 'super-admin'
  const open = { status: { in: ['pending', 'approved'] } }
  // On behalf of the signed-in staff member: collection access applies as well as the role check above. Every open
  // item is shown (no page cut-off): the queue is the only place they can be decided.
  const [withdrawals, bills, hits] = await Promise.all([
    isOps ? payload.find({ collection: 'withdrawal-requests', user, overrideAccess: false, depth: 0, limit: 0, pagination: false, sort: 'createdAt', where: open as never }).then(r => r.docs) : [],
    isOps ? payload.find({ collection: 'bill-payments', user, overrideAccess: false, depth: 0, limit: 0, pagination: false, sort: 'createdAt', where: open as never }).then(r => r.docs) : [],
    isCompliance ? payload.find({ collection: 'screening-hits', user, overrideAccess: false, depth: 0, limit: 0, pagination: false, sort: 'createdAt', where: { status: { equals: 'open' } } }).then(r => r.docs) : [],
  ])
  const decisionFor = (status: string | null | undefined): [string, string][] => status === 'approved' ? [['pay', 'Pay (second person)'], ['reject', 'Reject']] : [['approve', 'Approve'], ['reject', 'Reject']]
  const card = 'mt-4 rounded-2xl border border-[var(--line)] p-5'
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Staff queue</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Every decision here is made in one transaction with its money and its audit record. The person who approved a payment cannot also pay it. <a className="underline" href="/staff/reports">Back to the operations summary</a></p>

    {isOps && <section className="mt-10">
      <h2 className="text-xl font-semibold">Withdrawal requests</h2>
      {withdrawals.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Nothing waiting.</p>}
      {withdrawals.map(w => <div key={w.id} className={card}>
        <p className="text-sm"><b>{w.reference}</b> · {formatMoney(w.amount)} · {w.payoutMethod} · {w.payoutDetails} · <b>{w.status}</b></p>
        <TellerAction base="/staff/queue" operation="request" label="Decide" extra={{ collection: 'withdrawal-requests', id: String(w.id) }} fields={[{ name: 'decision', label: 'Decision', type: 'select', options: decisionFor(w.status) }, { name: 'note', label: 'Note to the customer', placeholder: 'Required to reject' }]} />
      </div>)}
      <h2 className="mt-10 text-xl font-semibold">Bill payments</h2>
      {bills.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Nothing waiting.</p>}
      {bills.map(b => <div key={b.id} className={card}>
        <p className="text-sm"><b>{b.reference}</b> · {formatMoney(b.amount)} · {b.biller} ({b.customerReference}) · <b>{b.status}</b></p>
        <TellerAction base="/staff/queue" operation="request" label="Decide" extra={{ collection: 'bill-payments', id: String(b.id) }} fields={[{ name: 'decision', label: 'Decision', type: 'select', options: decisionFor(b.status).map(([v, l]) => [v, v === 'reject' ? 'Mark failed' : l]) }, { name: 'note', label: 'Note to the customer', placeholder: 'Required to mark failed' }]} />
      </div>)}
    </section>}

    {isCompliance && <section className="mt-10">
      <h2 className="text-xl font-semibold">Possible sanctions matches</h2>
      {hits.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Nothing waiting.</p>}
      {hits.map(h => <div key={h.id} className={card}>
        <p className="text-sm"><b>{h.screenedName}</b> against listed <b>{h.listedName}</b> · outflows blocked while open</p>
        <TellerAction base="/staff/queue" operation="match" label="Decide" extra={{ id: String(h.id) }} fields={[{ name: 'decision', label: 'Decision', type: 'select', options: [['clear', 'Clear (different person)'], ['confirm', 'Confirm match']] }, { name: 'note', label: 'What you checked', placeholder: 'Date of birth, NRC, nationality...' }]} />
      </div>)}
      <h2 className="mt-10 text-xl font-semibold">Change a KYC level</h2>
      <TellerAction base="/staff/queue" operation="kyc" label="Change level" fields={[{ name: 'email', label: 'Customer email' }, { name: 'level', label: 'Level', type: 'select', options: kycLevels.map(l => [l, l[0].toUpperCase() + l.slice(1)]) }, { name: 'note', label: 'Reason', placeholder: 'Documents verified...' }]} />
    </section>}
  </main>
}
