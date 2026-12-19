import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { exportRange } from '@/lib/compliance-export'
import { incidentsTable, type IncidentDoc } from '@/lib/incidents-report'
import { toCsv, toPdf, toXlsx } from '@/lib/export-formats'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' } as const

/** Incident register export (?format=csv|xlsx|pdf&from&to by detection date). Compliance, operations, audit, super admins. Recorded. */
export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = roleOf({ user })
  if (!role || !['super-admin', 'compliance', 'operations', 'audit'].includes(role)) return Response.json({ error: 'Not allowed.' }, { status: 403, headers: noStore })
  const url = new URL(request.url)
  const format = url.searchParams.get('format') as keyof typeof TYPES | null
  if (!format || !(format in TYPES)) return Response.json({ error: 'Choose a format (csv, xlsx or pdf).' }, { status: 400, headers: noStore })
  const range = exportRange(url.searchParams.get('from'), url.searchParams.get('to'))
  if (!range || range.end.getTime() - range.start.getTime() > 366 * 86_400_000) return Response.json({ error: 'Choose a range of up to a year.' }, { status: 400, headers: noStore })
  const docs = (await payload.find({ collection: 'security-incidents', depth: 1, limit: 5000, pagination: false, overrideAccess: true, sort: 'detectedAt', where: { and: [{ detectedAt: { greater_than_equal: range.start.toISOString() } }, { detectedAt: { less_than: range.end.toISOString() } }] } })).docs as unknown as IncidentDoc[]
  const table = incidentsTable(docs, d => { const o = d.owner as { name?: string; email?: string } | null; return o && typeof o === 'object' ? o.name ?? o.email ?? '' : '' })
  const body = format === 'csv' ? toCsv(table) : format === 'xlsx' ? toXlsx(table) : toPdf(table, `${range.fromDay} to ${range.toDay} (Lusaka) · exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  await payload.create({ collection: 'staff-security-events', overrideAccess: true, depth: 0, data: { admin: (user as { id: number }).id, event: 'report-exported', detail: `Security incidents ${format} ${range.fromDay}..${range.toDay} (${table.rows.length} rows)`, ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) || undefined } })
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="manshya-security-incidents-${range.fromDay}-to-${range.toDay}.${format}"`, ...noStore } })
}
