import fs from 'node:fs/promises'
import path from 'node:path'
import type { Payload } from 'payload'
import { POSITIONS } from './positions'

const norm = (t: string) => t.toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').replace(/[–-]/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Shows an appointed person on the Leadership page. Runs only when an HR administrator sets a Board or executive
 * application to "Successful" and the applicant agreed to publication. The photograph is the selfie taken while applying.
 * Unpublishes again if HR moves the application away from Successful. Never overwrites a leader HR entered by hand.
 */
export async function syncLeaderFromApplication(payload: Payload, app: Record<string, any>, previousStatus?: string | null) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const vacancyId = typeof app.vacancy === 'object' ? app.vacancy.id : app.vacancy
  const vacancy = await payload.findByID({ collection: 'vacancies', id: vacancyId, overrideAccess: true, depth: 0 })
  if (vacancy.category !== 'board' && vacancy.category !== 'executive') return null
  const linked = typeof app.publishedLeader === 'object' ? app.publishedLeader?.id : app.publishedLeader

  if (app.status !== 'Successful') {
    if (previousStatus === 'Successful' && linked) await payload.update({ collection: 'leaders', id: linked, overrideAccess: true, data: { published: false } })
    return linked ? 'unpublished' : null
  }
  if (!app.declarations?.photoPublication) return 'no consent to publish'
  if (linked) { await payload.update({ collection: 'leaders', id: linked, overrideAccess: true, data: { published: true } }); return 'republished' }

  const team = vacancy.category as 'board' | 'executive'
  const taken = new Set<string>((await payload.find({ collection: 'leaders', overrideAccess: true, depth: 0, limit: 200 })).docs.map(l => l.slot as string).filter(Boolean))
  const wanted = norm(vacancy.title)
  const slot = POSITIONS.find(p => p.team === team && norm(p.role) === wanted && !taken.has(p.value))
  if (!slot && POSITIONS.some(p => p.team === team && norm(p.role) === wanted)) return 'every matching position is already filled'

  const selfie = (await payload.find({ collection: 'job-application-documents', overrideAccess: true, depth: 0, limit: 5, sort: '-createdAt', where: { and: [{ application: { equals: app.id } }, { docKey: { equals: 'selfie' } }] } })).docs[0]
  let photo: number | string | undefined
  if (selfie?.filename) {
    const dir = (payload.collections['job-application-documents'].config.upload as { staticDir?: string }).staticDir ?? 'job-application-documents'
    const bytes = await fs.readFile(path.resolve(dir, selfie.filename))
    const media = await payload.create({ collection: 'media', overrideAccess: true, data: { alt: `Photograph of ${app.fullName}` }, file: { data: bytes, mimetype: selfie.mimeType ?? 'image/jpeg', name: `leader-${app.reference}.${(selfie.filename.split('.').pop() ?? 'jpg')}`, size: bytes.length } })
    photo = media.id
  }
  const category = team === 'board' ? (slot && (POSITIONS.find(p => p.value === slot.value)?.category) || 'non-executive') : undefined
  const leader = await payload.create({
    collection: 'leaders', overrideAccess: true,
    data: { name: app.fullName, role: vacancy.title, team, slot: slot?.value as never, ...(category ? { category } : {}), summary: `${app.fullName} has been appointed ${vacancy.title} of Manshya Bank.`, ...(photo ? { photo: photo as number } : {}), published: true, order: 100 },
  })
  await payload.update({ collection: 'job-applications', id: app.id, overrideAccess: true, data: { publishedLeader: leader.id } as never })
  return 'published'
}
