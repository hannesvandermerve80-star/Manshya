import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { exportRange } from '@/lib/compliance-export'
import { forecast, forecastTable, REPORTS, revenueTable, terminalsTable, transactionsTable, type ReportKind } from '@/lib/atm-reports'
import { ATM_REPORT_ROLES, loadAtmReport } from '@/lib/atm-reports-server'
import { toCsv, toPdf, toXlsx } from '@/lib/export-formats'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' } as const

/**
 * Global ATM report export: ?report=terminals|forecast|transactions|revenue&format=csv|xlsx|pdf&from=YYYY-MM-DD&to=YYYY-MM-DD.
 * Operations, finance, treasury, compliance, audit and super admins (staff sign-in with two-step confirmation). No
 * customer names; accounts as their last four digits. Every export is recorded in staff security events.
 */
export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = roleOf({ user })
  if (!role || !ATM_REPORT_ROLES.includes(role)) return Response.json({ error: 'Not allowed.' }, { status: 403, headers: noStore })
  const url = new URL(request.url)
  const report = url.searchParams.get('report') as ReportKind | null, format = url.searchParams.get('format') as keyof typeof TYPES | null
  if (!report || !(report in REPORTS) || !format || !(format in TYPES)) return Response.json({ error: 'Choose a report and a format (csv, xlsx or pdf).' }, { status: 400, headers: noStore })
  const range = exportRange(url.searchParams.get('from'), url.searchParams.get('to'))
  if (!range || range.end.getTime() - range.start.getTime() > 92 * 86_400_000) return Response.json({ error: 'Choose a range of up to 92 days.' }, { status: 400, headers: noStore })
  const { terminals, txs, truncated } = await loadAtmReport(payload, range.start, range.end)
  if (truncated) return Response.json({ error: 'Too many transactions in this range. Choose a shorter range.' }, { status: 413, headers: noStore })
  let table
  if (report === 'terminals') table = terminalsTable(terminals, txs)
  else if (report === 'forecast') table = forecastTable(forecast(terminals, txs, range.start, range.end))
  else if (report === 'revenue') table = revenueTable(txs)
  else {
    const ids = [...new Set(txs.map(t => t.account).filter(Boolean).map(a => (typeof a === 'object' ? a!.id : a)))]
    const last4 = new Map<string, string>()
    for (let i = 0; i < ids.length; i += 500) {
      const docs = (await payload.find({ collection: 'accounts', depth: 0, limit: 500, pagination: false, overrideAccess: true, select: { accountNumber: true }, where: { id: { in: ids.slice(i, i + 500) } } })).docs
      for (const d of docs) last4.set(String(d.id), String(d.accountNumber ?? '').slice(-4))
    }
    table = transactionsTable(txs, new Map(terminals.map(t => [String(t.id), t.terminalId])), last4, t => { const a = (t as { account?: unknown }).account; return String(a && typeof a === 'object' ? (a as { id: unknown }).id : a ?? '') })
  }
  const subtitle = `${range.fromDay} to ${range.toDay} (Lusaka) · exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`
  const body = format === 'csv' ? toCsv(table) : format === 'xlsx' ? toXlsx(table) : toPdf(table, subtitle)
  await payload.create({ collection: 'staff-security-events', overrideAccess: true, depth: 0, data: { admin: (user as { id: number }).id, event: 'report-exported', detail: `${REPORTS[report]} ${format} ${range.fromDay}..${range.toDay} (${table.rows.length} rows)`, ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) || undefined } })
  const name = `manshya-atm-${report}-${range.fromDay}-to-${range.toDay}.${format}`
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="${name}"`, ...noStore } })
}
