import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { exportRange } from '@/lib/compliance-export'
import { operationsSummary, operationsTable } from '@/lib/operations-report'
import { loadOperations, OPS_REPORT_ROLES } from '@/lib/operations-report-server'
import { toCsv, toPdf, toXlsx } from '@/lib/export-formats'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' } as const

/** Operations dashboard export (?format=csv|xlsx|pdf&from&to, up to 92 days). Totals only, no customer details. Recorded. */
export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = roleOf({ user })
  if (!role || !(OPS_REPORT_ROLES as readonly string[]).includes(role)) return Response.json({ error: 'Not allowed.' }, { status: 403, headers: noStore })
  const url = new URL(request.url)
  const format = url.searchParams.get('format') as keyof typeof TYPES | null
  if (!format || !(format in TYPES)) return Response.json({ error: 'Choose a format (csv, xlsx or pdf).' }, { status: 400, headers: noStore })
  const range = exportRange(url.searchParams.get('from'), url.searchParams.get('to'))
  if (!range || range.end.getTime() - range.start.getTime() > 92 * 86_400_000) return Response.json({ error: 'Choose a range of up to 92 days.' }, { status: 400, headers: noStore })
  const { input, truncated } = await loadOperations(payload, range.start, range.end)
  if (truncated) return Response.json({ error: 'Too many records in this range. Choose a shorter range.' }, { status: 413, headers: noStore })
  const table = operationsTable(operationsSummary(input), range.fromDay, range.toDay)
  const body = format === 'csv' ? toCsv(table) : format === 'xlsx' ? toXlsx(table) : toPdf(table, `${range.fromDay} to ${range.toDay} (Lusaka) · exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  await payload.create({ collection: 'staff-security-events', overrideAccess: true, depth: 0, data: { admin: (user as { id: number }).id, event: 'report-exported', detail: `Operations ${format} ${range.fromDay}..${range.toDay}`, ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) || undefined } })
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="manshya-operations-${range.fromDay}-to-${range.toDay}.${format}"`, ...noStore } })
}
