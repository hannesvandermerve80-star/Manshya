import { getPayloadClient } from '@/lib/payload'

/** Public list of published leaders for the /leadership page. Read on every request so admin edits show straight away. */
export const dynamic = 'force-dynamic'
export async function GET() {
  const payload = await getPayloadClient()
  const rows = await payload.find({ collection: 'leaders', overrideAccess: false, depth: 1, limit: 100, sort: 'order', where: { published: { equals: true } } })
  const leaders = rows.docs.map(l => {
    const photo = l.photo && typeof l.photo === 'object' ? l.photo : null
    return { id: l.id, slot: l.slot ?? null, name: l.name, role: l.role, team: l.team, category: l.category ?? 'non-executive', summary: l.summary, biography: l.biography ?? '', qualifications: l.qualifications ?? '', experience: l.experience ?? '', expertise: (l.expertise ?? []).map(e => e.area), linkedin: l.linkedin ?? '', photo: photo?.url ? { url: photo.url, width: photo.width ?? 400, height: photo.height ?? 500, alt: photo.alt } : null }
  })
  return Response.json({ leaders }, { headers: { 'Cache-Control': 'no-store' } })
}
