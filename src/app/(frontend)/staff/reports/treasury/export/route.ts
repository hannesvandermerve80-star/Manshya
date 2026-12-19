import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { exportRange } from '@/lib/compliance-export'
import { loadTreasury, TREASURY_REPORT_ROLES } from '@/lib/treasury-server'
import { toCsv, toPdf, toXlsx, type Cell } from '@/lib/export-formats'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
const TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' } as const

/** Liquidity report (?format=csv|xlsx|pdf&from&to): liquidity per currency, exposure, cash flow. Recorded. */
export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = roleOf({ user })
  if (!role || !(TREASURY_REPORT_ROLES as readonly string[]).includes(role)) return Response.json({ error: 'Not allowed.' }, { status: 403, headers: noStore })
  const url = new URL(request.url)
  const format = url.searchParams.get('format') as keyof typeof TYPES | null
  if (!format || !(format in TYPES)) return Response.json({ error: 'Choose a format (csv, xlsx or pdf).' }, { status: 400, headers: noStore })
  const range = exportRange(url.searchParams.get('from'), url.searchParams.get('to'))
  if (!range || range.end.getTime() - range.start.getTime() > 92 * 86_400_000) return Response.json({ error: 'Choose a range of up to 92 days.' }, { status: 400, headers: noStore })
  const t = await loadTreasury(payload, range.start, range.end)
  if (t.flowTruncated) return Response.json({ error: 'Too many journals in this range. Choose a shorter range.' }, { status: 413, headers: noStore })
  const m = (n: number | null) => (n === null ? null : n / 100)
  const rows: Cell[][] = [
    ...t.liquidity.flatMap(l => [['Liquidity', l.currency, 'Liquid assets', m(l.liquid), ''], ['Liquidity', l.currency, 'Deposits and payables', m(l.obligations), ''], ['Liquidity', l.currency, 'Ratio %', l.ratioPct, l.breach ? `below minimum ${l.minimumPct}%` : `minimum ${l.minimumPct}%`]] as Cell[][]),
    ...t.exposure.map(e => ['Exposure', e.currency, 'Open position (1970)', m(e.position), e.inZmw === null ? 'no approved rate' : `ZMW ${(e.inZmw / 100).toFixed(2)} at ${e.rate}`] as Cell[]),
    ...t.flow.map(f => ['Cash flow', f.currency, f.day, m(f.net), `in ${(f.inflow / 100).toFixed(2)}, out ${(f.outflow / 100).toFixed(2)}`] as Cell[]),
  ]
  const table = { title: `Liquidity ${range.fromDay} to ${range.toDay}`, headers: ['Section', 'Currency', 'Item', 'Amount (major units) or %', 'Note'], rows }
  const body = format === 'csv' ? toCsv(table) : format === 'xlsx' ? toXlsx(table) : toPdf(table, `exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  await payload.create({ collection: 'staff-security-events', overrideAccess: true, depth: 0, data: { admin: (user as { id: number }).id, event: 'report-exported', detail: `Liquidity ${format} ${range.fromDay}..${range.toDay}`, ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) || undefined } })
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), { headers: { 'Content-Type': TYPES[format], 'Content-Disposition': `attachment; filename="manshya-liquidity-${range.fromDay}-to-${range.toDay}.${format}"`, ...noStore } })
}
