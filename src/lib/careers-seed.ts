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
