import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import { roleOf } from '@/collections/banking-access'
import { complianceCsv } from '@/lib/compliance-export'

export const dynamic = 'force-dynamic'

/** Compliance audit export (CSV) for a date range, ?from=YYYY-MM-DD&to=YYYY-MM-DD (to inclusive). Compliance and super-admins only. */
export async function GET(request: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  const role = user?.collection === 'admins' ? roleOf({ user }) : null
  if (role !== 'super-admin' && role !== 'compliance') return Response.json({ error: 'Not allowed.' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const url = new URL(request.url)
  const day = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00+02:00`) : null)
  const to = day(url.searchParams.get('to')) ?? new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00+02:00')
  const from = day(url.searchParams.get('from')) ?? new Date(to.getTime() - 30 * 86_400_000)
  const end = new Date(to.getTime() + 86_400_000)
  if (!(from < end) || end.getTime() - from.getTime() > 366 * 86_400_000) return Response.json({ error: 'Choose a range of up to one year.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  const csv = await complianceCsv(payload, from, end)
  const name = `manshya-compliance-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv`
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } })
}
