import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { lineLabel } from '@/lib/settlement-recon'
import { findReconciliation, RECON_REPORT_ROLES } from '@/lib/settlement-recon-server'
import { toCsv, toPdf, toXlsx, type Cell } from '@/lib/export-formats'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' } as const

/** One reconciliation as CSV, Excel or PDF (?format=): summary, unmatched lines and items with explanations, matches. Recorded. */
export async function GET(request: Request, { params }: { params: Promise<{ reference: string }> }) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = roleOf({ user })
  if (!role || !(RECON_REPORT_ROLES as readonly string[]).includes(role)) return Response.json({ error: 'Not allowed.' }, { status: 403, headers: noStore })
  const format = new URL(request.url).searchParams.get('format') as keyof typeof TYPES | null
  if (!format || !(format in TYPES)) return Response.json({ error: 'Choose a format (csv, xlsx or pdf).' }, { status: 400, headers: noStore })
  const { reference } = await params
  const x = await findReconciliation(payload, reference)
  if (!x) return Response.json({ error: 'Not found.' }, { status: 404, headers: noStore })
  const m = (n: number) => n / 100, ex = x.explanations ?? {}, r = x.result, s = r?.summary
  const rows: Cell[][] = [
    ...(s ? [['Summary', '', '', 'Statement closing', m(s.statementClosing), ''], ['Summary', '', '', 'Our books at period end', m(s.ledgerClosing), ''], ['Summary', '', '', 'Difference', m(s.difference), ''],
      ['Summary', '', '', 'In our books, not on the statement', m(s.inTransit), ''], ['Summary', '', '', 'On the statement, not in our books', m(s.notInLedger), ''], ['Summary', '', '', 'Unexplained difference', m(s.unexplainedDifference), x.differenceNote ?? '']] as Cell[][] : []),
    ...(r?.unmatchedLines ?? []).map(l => ['Not in our books', lineLabel(l.line), l.date, `${l.reference} ${l.description}`.trim(), m(l.amount), ex[lineLabel(l.line)] ?? 'needs an explanation'] as Cell[]),
    ...(r?.unmatchedItems ?? []).map(i => ['Not on the statement', i.journalReference, i.date, i.narrative, m(i.amount), ex[i.journalReference] ?? 'needs an explanation'] as Cell[]),
    ...(r?.matches ?? []).map(t => ['Matched', t.lines.map(lineLabel).join(' '), '', t.journals.join(' '), m(t.amount), t.rule] as Cell[]),
  ]
  const table = { title: `${x.reference} ${x.account} ${x.currency} ${x.periodFrom} to ${x.periodTo} (${x.status})`, headers: ['Section', 'Line or journal', 'Date', 'Detail', `Amount (${x.currency})`, 'Note'], rows }
  const body = format === 'csv' ? toCsv(table) : format === 'xlsx' ? toXlsx(table) : toPdf(table, `${x.counterparty} statement ${x.statementReference}; exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  await payload.create({ collection: 'staff-security-events', overrideAccess: true, depth: 0, data: { admin: (user as { id: number }).id, event: 'report-exported', detail: `Settlement reconciliation ${x.reference} ${format}`, ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) || undefined } })
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="manshya-${x.reference.toLowerCase()}.${format}"`, ...noStore } })
}
