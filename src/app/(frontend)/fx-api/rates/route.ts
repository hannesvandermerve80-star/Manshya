import { getFxSnapshot } from '@/lib/fx'
import { rateLimit } from '@/lib/request-security'

export async function GET(request: Request) {
  try { rateLimit(request, 'fx-rates') } catch { return Response.json({ error: 'Too many requests. Please wait a minute and try again.' }, { status: 429, headers: { 'Cache-Control': 'no-store' } }) }
  const snapshot = await getFxSnapshot()
  if (!snapshot) return Response.json({ error: 'Reference rates are not available right now. Please try again shortly.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  return Response.json(snapshot, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300' } })
}
