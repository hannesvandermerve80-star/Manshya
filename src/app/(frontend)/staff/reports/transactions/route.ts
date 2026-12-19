import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { mayOpen } from '@/lib/staff-access'

export const dynamic = 'force-dynamic'
const cell = (value: unknown) => { const t = String(value ?? ''); return /^[=+\-@]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }

export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = roleOf({ user })
  // Every transaction with its account number: only roles that read customer money records (not HR, support, treasury).
  if (!mayOpen('transactionsExport', role)) return new Response('Forbidden', { status: 403 })
  const url = new URL(request.url)
  const ok = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
  const from = ok(url.searchParams.get('from')) ?? '1970-01-01', to = ok(url.searchParams.get('to')) ?? '2999-12-31'
  const rows = await payload.find({ collection: 'transactions', overrideAccess: true, depth: 1, limit: 20000, pagination: false, sort: 'createdAt', where: { and: [{ createdAt: { greater_than_equal: `${from}T00:00:00+02:00` } }, { createdAt: { less_than_equal: `${to}T23:59:59+02:00` } }] } })
  const lines = ['Date,Reference,Account,Type,Direction,Amount (K),Balance after (K),Narrative', ...rows.docs.map(r => [new Date(r.createdAt).toISOString(), r.reference, typeof r.account === 'object' ? r.account.accountNumber : r.account, r.type, r.direction, (r.amount / 100).toFixed(2), (r.balanceAfter / 100).toFixed(2), r.narrative].map(cell).join(','))]
  return new Response(lines.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="manshya-ledger-${from}-to-${to}.csv"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
}
