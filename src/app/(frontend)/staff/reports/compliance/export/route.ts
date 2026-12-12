import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { complianceCsv, exportRange } from '@/lib/compliance-export'

export const dynamic = 'force-dynamic'

/** Compliance audit export (CSV) for a date range, ?from=YYYY-MM-DD&to=YYYY-MM-DD (to inclusive). Compliance and super-admins only. */
export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = user?.collection === 'admins' ? roleOf({ user }) : null
  if (role !== 'super-admin' && role !== 'compliance') return Response.json({ error: 'Not allowed.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const url = new URL(request.url)
  const range = exportRange(url.searchParams.get('from'), url.searchParams.get('to'))
  if (!range) return Response.json({ error: 'Choose a range of up to one year.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  const csv = await complianceCsv(payload, range.start, range.end, user)
  const name = `manshya-compliance-${range.fromDay}-to-${range.toDay}.csv`
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } })
}
