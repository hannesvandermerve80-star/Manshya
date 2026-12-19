import { headers } from 'next/headers'
import { staffRoleFor } from '@/lib/staff-page'
import { getPayload } from 'payload'
import config from '@payload-config'
import { branchOf, roleOf } from '@/collections/banking-access'
import { formatMoney } from '@/lib/money'
import { tellerApprovalThreshold } from '@/lib/teller'
import { TellerAction } from '@/components/staff/TellerDesk'
import { mayOpen } from '@/lib/staff-access'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Teller', robots: { index: false, follow: false } }

const kinds: [string, string][] = [['cash-deposit', 'Cash deposit (customer)'], ['cash-withdrawal', 'Cash withdrawal (customer)'], ['float-in', 'Float from the vault'], ['float-out', 'Cash back to the vault']]

/** The teller's drawer and counter cash; for operations, the movements and drawer counts waiting for a second person. */
export default async function TellerPage() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = staffRoleFor(user)
  if (!mayOpen('teller', role)) {
    return <main className="mx-auto max-w-3xl px-5 py-20"><h1 className="text-3xl font-semibold">Teller</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin">admin panel</a> with a teller, branch admin, operations or super-admin account, then open this page again.</p></main>
  }
  const mine = role === 'teller' || role === 'super-admin'
    ? (await payload.find({ collection: 'teller-drawers', user, overrideAccess: false, depth: 0, limit: 1, where: { and: [{ teller: { equals: user!.id } }, { status: { in: ['open', 'closing'] } }] } })).docs[0]
    : undefined
  const recent = mine ? (await payload.find({ collection: 'teller-transactions', user, overrideAccess: false, depth: 0, limit: 20, sort: '-createdAt', where: { drawer: { equals: mine.id } } })).docs : []
  // A branch admin sees only drawers at their own branch (collection access), operations and super admins every branch.
  const supervisor = role === 'operations' || role === 'super-admin' || role === 'branch-admin'
  const waiting = supervisor ? (await payload.find({ collection: 'teller-transactions', user, overrideAccess: false, depth: 1, limit: 50, sort: 'createdAt', where: { status: { equals: 'pending-approval' } } })).docs : []
  const closing = supervisor ? (await payload.find({ collection: 'teller-drawers', user, overrideAccess: false, depth: 1, limit: 50, where: { status: { equals: 'closing' } } })).docs : []
  const label = (k: string) => kinds.find(([v]) => v === k)?.[1] ?? k
  const name = (a: unknown) => (a && typeof a === 'object' ? (a as { email?: string }).email : String(a))
  return <main className="mx-auto max-w-5xl px-5 py-14">
    <p className="eyebrow">STAFF · {role.toUpperCase()}</p>
    <h1 className="mt-2 text-4xl font-semibold">Teller</h1>
    <p className="mt-3 text-sm text-[var(--muted)]">Vault floats always need a second person. Customer cash of {formatMoney(tellerApprovalThreshold())} or more needs a second person too. <a className="underline" href="/staff/reports">Back to the operations summary</a></p>

    {(role === 'teller' || role === 'super-admin') && <section className="mt-10 rounded-2xl border border-[var(--line)] p-6">
      <h2 className="text-xl font-semibold">Your drawer</h2>
      {!mine && <><p className="mt-2 text-sm text-[var(--muted)]">No drawer open.</p><TellerAction operation="open" label={branchOf(user) ? `Open drawer at ${branchOf(user)}` : 'Open drawer'} fields={branchOf(user) ? [] : [{ name: 'branch', label: 'Branch', placeholder: 'Lusaka Cairo Road' }]} /></>}
      {mine && <>
        <p className="mt-2 text-sm">{mine.reference} · {mine.branch} · <b>{mine.status === 'open' ? 'Open' : 'Count waiting for approval'}</b> · cash expected <b className="tabular-nums">{formatMoney(mine.expectedCash ?? 0)}</b></p>
        {mine.status === 'open' && <>
          <h3 className="mt-6 font-semibold">Record cash</h3>
          <TellerAction operation="record" label="Record" fields={[
            { name: 'kind', label: 'What', type: 'select', options: kinds }, { name: 'amount', label: 'Amount (K)', placeholder: '500.00' },
            { name: 'accountNumber', label: 'Customer account', placeholder: 'For deposits and withdrawals' },
            { name: 'identityChecked', label: 'ID checked (withdrawals)', type: 'select', options: [['', 'Not applicable'], ['nrc', 'NRC'], ['passport', 'Passport'], ['driving-licence', 'Driving licence']] },
            { name: 'note', label: 'Note', placeholder: 'Optional' },
          ]} />
          <h3 className="mt-6 font-semibold">Close drawer</h3>
          <TellerAction operation="close" label="Submit count" fields={[{ name: 'countedCash', label: 'Cash counted (K)', placeholder: '0.00' }]} />
        </>}
        <ul className="mt-6 divide-y divide-[var(--line)] rounded-2xl border border-[var(--line)]">
          {recent.length === 0 && <li className="px-5 py-3 text-sm text-[var(--muted)]">No cash recorded yet.</li>}
          {recent.map(t => <li key={t.id} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm"><span>{t.reference} · {label(t.kind)}</span><span className="tabular-nums text-[var(--muted)]">{formatMoney(t.amount)} · {t.status}</span></li>)}
        </ul>
      </>}
    </section>}

    <section className="mt-10 rounded-2xl border border-[var(--line)] p-6">
      <h2 className="text-xl font-semibold">Confirm a received deposit</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">For money already received, with its bank, mobile money or receipt reference. Each reference credits once.</p>
      <TellerAction base="/staff/queue" operation="deposit" label="Credit" fields={[
        { name: 'accountNumber', label: 'Account number' }, { name: 'amountKwacha', label: 'Amount (K)', placeholder: '1250.50' },
        { name: 'method', label: 'Received by', type: 'select', options: [['bank-transfer', 'Bank transfer'], ['mobile-money', 'Mobile money'], ['cheque', 'Cheque'], ['cash', 'Cash (with a receipt number)']] },
        { name: 'externalReference', label: 'Bank, mobile money or receipt reference' }, { name: 'receivedAt', label: 'Date received', placeholder: 'YYYY-MM-DD' }, { name: 'note', label: 'Note', placeholder: 'Optional' },
      ]} />
    </section>

    {supervisor && <section className="mt-10">
      <h2 className="text-xl font-semibold">Waiting for a second person</h2>
      {waiting.length === 0 && closing.length === 0 && <p className="mt-2 text-sm text-[var(--muted)]">Nothing waiting.</p>}
      {waiting.map(t => <div key={t.id} className="mt-4 rounded-2xl border border-[var(--line)] p-5">
        <p className="text-sm"><b>{label(t.kind)}</b> · {formatMoney(t.amount)} · {t.reference} · recorded by {name(t.teller)}{t.note ? ` · ${t.note}` : ''}</p>
        <TellerAction operation="decide" label="Decide" extra={{ id: String(t.id) }} fields={[{ name: 'decision', label: 'Decision', type: 'select', options: [['approve', 'Approve'], ['reject', 'Reject']] }, { name: 'note', label: 'Note', placeholder: 'Optional' }]} />
      </div>)}
      {closing.map(d => <div key={d.id} className="mt-4 rounded-2xl border border-[var(--line)] p-5">
        <p className="text-sm"><b>Drawer count</b> · {d.reference} · {d.branch} · {name(d.teller)} · expected {formatMoney(d.expectedCash ?? 0)} · counted {formatMoney(d.countedCash ?? 0)} · <b className={(d.difference ?? 0) === 0 ? '' : 'text-[var(--danger)]'}>{(d.difference ?? 0) === 0 ? 'balanced' : `${(d.difference ?? 0) < 0 ? 'short' : 'over'} ${formatMoney(Math.abs(d.difference ?? 0))}`}</b></p>
        <TellerAction operation="decide-close" label="Decide" extra={{ id: String(d.id) }} fields={[{ name: 'decision', label: 'Decision', type: 'select', options: [['approve', 'Approve count and close'], ['reject', 'Reject: recount']] }, { name: 'note', label: 'Note', placeholder: 'Required for a difference' }]} />
      </div>)}
    </section>}
  </main>
}
