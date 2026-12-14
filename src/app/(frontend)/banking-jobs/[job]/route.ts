import { timingSafeEqual } from 'node:crypto'
import { getPayload } from 'payload'
import config from '@payload-config'
import { isBankingLive } from '@/lib/ledger'
import { runDueSchedules } from '@/lib/scheduled-transfers'
import { runInterest } from '@/lib/interest'
import { syncStipBalances } from '@/lib/stip-sync'

export const dynamic = 'force-dynamic'

/** Called by a scheduler (for example a Railway cron job) every 15 minutes with `Authorization: Bearer $CRON_SECRET`. */
export async function POST(request: Request, { params }: { params: Promise<{ job: string }> }) {
  const secret = process.env.CRON_SECRET ?? ''
  const given = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '')
  const a = Buffer.from(given), b = Buffer.from(secret)
  if (secret.length < 24 || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ error: 'Not found.' }, { status: 404 })
  const job = (await params).job
  if (job !== 'run-scheduled' && job !== 'run-interest' && job !== 'sync-stip') return Response.json({ error: 'Not found.' }, { status: 404 })
  if (!isBankingLive()) return Response.json({ ok: true, skipped: 'Banking is not live.' })
  const payload = await getPayload({ config })
  return Response.json({ ok: true, ...(job === 'run-interest' ? await runInterest(payload) : job === 'sync-stip' ? await syncStipBalances(payload) : await runDueSchedules(payload)) }, { headers: { 'Cache-Control': 'no-store' } })
}
