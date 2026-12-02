import type { Payload } from 'payload'
import { SEED_POSITIONS, seedContent, seedSlug } from './careers'

/**
 * Creates every suggested position as a DRAFT vacancy the first time the system starts with no vacancies.
 * Nothing here is visible to the public: an authorised HR administrator reviews each draft and opens it.
 * Runs only when the vacancies list is empty, so positions HR has edited or deleted are never recreated.
 */
export async function seedDraftVacancies(payload: Payload) {
  try {
    const existing = await payload.count({ collection: 'vacancies', overrideAccess: true })
    if (existing.totalDocs > 0) return
    for (const s of SEED_POSITIONS) {
      const c = seedContent(s)
      await payload.create({
        collection: 'vacancies', overrideAccess: true,
        data: {
          title: s.title, slug: seedSlug(s), status: 'draft', category: s.category, department: s.department, employmentType: s.category === 'board' ? 'Board appointment' : s.category === 'graduate' ? 'Graduate programme' : 'Full-time',
          location: 'Zambia', minExperienceYears: s.years, minExperience: c.minExperience, regulated: c.regulated, summary: s.summary, about: c.about, responsibilities: c.responsibilities,
          academic: c.academic, professional: c.professional, experienceRequirements: s.years > 0 ? `At least ${s.years} years of relevant experience.` : 'No work experience is required.', skills: c.skills, additional: c.additional,
        },
      })
    }
    payload.logger.info(`[careers] ${SEED_POSITIONS.length} draft vacancies created for HR review`)
  } catch (error) { payload.logger.error(`[careers] could not create draft vacancies: ${error instanceof Error ? error.message : 'unknown error'}`) }
}

/**
 * One-time bulk opening. Set CAREERS_OPEN_ALL_UNTIL=YYYY-MM-DD and every draft (non-demonstration) vacancy opens with that
 * closing date. It runs once per value, recorded in the audit log, so HR closing or drafting a vacancy later is never undone by a restart.
 */
export async function openAllIfRequested(payload: Payload) {
  const until = (process.env.CAREERS_OPEN_ALL_UNTIL ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || new Date(until).getTime() < Date.now()) return
  try {
    const done = await payload.count({ collection: 'careers-audit', overrideAccess: true, where: { and: [{ action: { equals: 'vacancies.bulk-open' } }, { target: { equals: until } }] } })
    if (done.totalDocs) return
    const drafts = await payload.find({ collection: 'vacancies', overrideAccess: true, depth: 0, limit: 500, where: { and: [{ status: { equals: 'draft' } }, { demonstration: { not_equals: true } }] } })
    for (const v of drafts.docs) await payload.update({ collection: 'vacancies', id: v.id, overrideAccess: true, data: { status: 'open', closingDate: `${until}T00:00:00.000Z` } })
    await payload.create({ collection: 'careers-audit', overrideAccess: true, data: { action: 'vacancies.bulk-open', actor: 'system', target: until, detail: `${drafts.docs.length} vacancies opened` } })
    payload.logger.info(`[careers] ${drafts.docs.length} vacancies opened until ${until}`)
  } catch (error) { payload.logger.error(`[careers] could not open vacancies: ${error instanceof Error ? error.message : 'unknown error'}`) }
}
