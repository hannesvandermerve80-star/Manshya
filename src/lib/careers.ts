/**
 * Shared rules for the Careers portal. No server-only imports, so the forms and the API use the same lists.
 * Document checklists here are only the starting point: HR can change them on each vacancy in the admin panel,
 * and the application form always reads the requirements stored on the vacancy.
 */

export type CareerCategory = 'board' | 'executive' | 'specialist' | 'graduate'
export type DocRequirement = 'mandatory' | 'conditional' | 'optional'
export type DocSpec = { key: string; label: string; description: string; requirement: DocRequirement }

export const CATEGORY_LABELS: Record<CareerCategory, string> = {
  board: 'Board of Directors',
  executive: 'Executive Management',
  specialist: 'Banking and Specialist Staff',
  graduate: 'Graduate Development Programme',
}
export const CATEGORY_OPTIONS = (Object.keys(CATEGORY_LABELS) as CareerCategory[]).map(value => ({ label: CATEGORY_LABELS[value], value }))

export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Graduate programme', 'Board appointment'] as const

export const APPLICATION_STATUSES = [
  'Application Received', 'Under HR Review', 'Documents Required', 'Shortlisted', 'Interview Scheduled',
  'Assessment in Progress', 'Background Verification', 'Regulatory Approval Pending', 'Successful', 'Unsuccessful',
] as const
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]

export const DOC_VERIFICATION = ['Not Reviewed', 'Verified', 'Rejected', 'Replacement Required'] as const

export const WORK_AUTHORISATION = [
  'Zambian citizen',
  'Permanent resident of Zambia',
  'Holds a valid Zambian work permit',
  'Not yet authorised to work in Zambia',
] as const

/** Uploads: what the form accepts and what the server verifies by file signature. */
export const UPLOAD_TYPES = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' } as const
export const UPLOAD_ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png'
export const UPLOAD_FORMATS_TEXT = 'PDF, DOC, DOCX, JPG, JPEG or PNG'
/** Default per-document limit in MB; override with CAREERS_MAX_UPLOAD_MB on the server (hard ceiling 25). */
export const DEFAULT_UPLOAD_MB = 10
export const uploadLimitMB = (raw?: string | null) => { const n = Number(raw); return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 25) : DEFAULT_UPLOAD_MB }

const d = (key: string, label: string, requirement: DocRequirement, description = ''): DocSpec => ({ key, label, requirement, description })

const BOARD_DOCS: DocSpec[] = [
  d('cv', 'Professional CV', 'mandatory', 'A current CV covering your full career.'),
  d('academic-certificates', 'Academic certificates', 'mandatory', 'Certified or clear scans of your degrees and diplomas.'),
  d('professional-certificates', 'Professional qualification certificates', 'mandatory', 'Certificates for each professional qualification you hold.'),
  d('identity', 'National ID or passport', 'mandatory', 'The photo page of your passport, or both sides of your NRC.'),
  d('referees', 'Three professional referees', 'mandatory', 'A letter or document giving the names, positions, organisations and contact details of three referees.'),
  d('employment-history', 'Employment and directorship history', 'mandatory', 'Every position and directorship you have held, with dates.'),
  d('governance-portfolio', 'Board governance experience portfolio', 'mandatory', 'Boards and committees you have served on, and your role on each.'),
  d('conflict-declaration', 'Conflict-of-interest declaration', 'mandatory', 'Your signed declaration of interests, shareholdings and other directorships.'),
  d('financial-integrity', 'Financial integrity declaration', 'mandatory', 'Your signed declaration covering insolvency, judgments and regulatory sanctions.'),
  d('background-consent', 'Consent for background verification', 'mandatory', 'Your signed consent to checks of your qualifications, history and references.'),
  d('boz-directors-questionnaire', "Bank of Zambia Director's Questionnaire", 'conditional', 'Where required for this appointment. The bank will tell you if it applies.'),
  d('boz-vital-statistics', 'Bank of Zambia Vital Statistics Form', 'conditional', 'Where required for this appointment. The bank will tell you if it applies.'),
  d('tax-clearance', 'Tax clearance certificate', 'conditional', 'Where required.'),
  d('police-clearance', 'Police clearance documentation', 'conditional', 'Where required.'),
  d('previous-board-evidence', 'Previous board appointment evidence', 'conditional', 'Appointment letters or minutes showing boards you have served on.'),
]

const EXEC_DOCS: DocSpec[] = [
  d('cv', 'Updated executive CV', 'mandatory', 'A current CV covering your full career.'),
  d('academic-certificates', 'Academic certificates', 'mandatory', 'Certified or clear scans of your degrees and diplomas.'),
  d('professional-certificates', 'Professional certificates', 'mandatory', 'Certificates for each professional qualification you hold.'),
  d('identity', 'National ID or passport', 'mandatory', 'The photo page of your passport, or both sides of your NRC.'),
  d('referees', 'Three professional referees', 'mandatory', 'A letter or document giving the names, positions, organisations and contact details of three referees.'),
  d('employment-history', 'Employment history', 'mandatory', 'Every position you have held, with dates.'),
  d('management-evidence', 'Previous management appointment evidence', 'mandatory', 'Appointment letters or confirmations of senior roles you have held.'),
  d('membership-certificates', 'Professional membership certificates', 'mandatory', 'Current certificates from the professional bodies you belong to.'),
  d('leadership-portfolio', 'Leadership achievements portfolio', 'mandatory', 'Results you have led and the evidence for them.'),
  d('conflict-declaration', 'Conflict-of-interest declaration', 'mandatory', 'Your signed declaration of interests, shareholdings and directorships.'),
  d('financial-integrity', 'Financial integrity declaration', 'mandatory', 'Your signed declaration covering insolvency, judgments and regulatory sanctions.'),
  d('background-consent', 'Background verification consent', 'mandatory', 'Your signed consent to checks of your qualifications, history and references.'),
  d('fit-and-proper', 'Regulatory fit-and-proper documentation', 'conditional', 'Where applicable to this role. The bank will tell you which forms apply.'),
]

const SPECIALIST_DOCS: DocSpec[] = [
  d('cv', 'Updated CV', 'mandatory', 'A current CV.'),
  d('identity', 'National ID or passport', 'mandatory', 'The photo page of your passport, or both sides of your NRC.'),
  d('academic-certificates', 'Academic certificates', 'mandatory', 'Certified or clear scans of your qualifications.'),
  d('transcripts', 'Academic transcripts', 'conditional', 'Where required for this role.'),
  d('professional-qualifications', 'Professional qualifications', 'conditional', 'Where applicable.'),
  d('references', 'Reference letters or referee details', 'mandatory', 'Letters, or a document listing referees and how to reach them.'),
  d('employment-evidence', 'Previous employment evidence', 'optional', 'Reference letters, contracts or payslips showing past employment.'),
  d('professional-certificates', 'Relevant professional certificates', 'optional', 'Any other certificates that support your application.'),
]

const GRADUATE_DOCS: DocSpec[] = [
  d('cv', 'Updated CV', 'mandatory', 'A current CV.'),
  d('identity', 'National ID or passport', 'mandatory', 'The photo page of your passport, or both sides of your NRC.'),
  d('degree', "Bachelor's degree certificate or completion confirmation", 'mandatory', 'Your certificate, or a letter from your institution confirming completion.'),
  d('transcripts', 'Academic transcripts', 'mandatory', 'Your full academic record.'),
  d('internship', 'Internship certificates', 'optional', 'Where available.'),
  d('recommendation', 'Recommendation letter', 'optional', 'Where available.'),
  d('professional-certificates', 'Professional certificates', 'optional', 'Where applicable.'),
]

const BASE: Record<CareerCategory, DocSpec[]> = { board: BOARD_DOCS, executive: EXEC_DOCS, specialist: SPECIALIST_DOCS, graduate: GRADUATE_DOCS }

/** Documents that depend on the particular role, keyed by vacancy slug. */
const EXTRAS: Record<string, DocSpec[]> = {
  'chief-financial-officer': [d('accounting-qualification', 'ACCA, CIMA, CA or equivalent evidence', 'mandatory', 'Your membership certificate or evidence of the qualification.')],
  'chief-risk-officer': [d('risk-certification', 'FRM, PRM or relevant risk management certification', 'mandatory', 'Your certificate or evidence of the qualification.')],
  'chief-technology-officer': [d('technology-portfolio', 'Technology leadership and systems portfolio', 'mandatory', 'Systems and programmes you have led, and their results.')],
  'chief-information-security-officer': [d('security-certification', 'CISSP, CISM or relevant cybersecurity certificates', 'mandatory', 'Your certificates.')],
  'chief-compliance-officer': [d('compliance-certification', 'CAMS, ICA or equivalent', 'mandatory', 'Your certificate or evidence of the qualification.')],
  'group-chief-executive-officer': [d('leadership-strategy-portfolio', 'Executive leadership and strategic management portfolio', 'mandatory', 'Organisations you have led, strategies you set and the results.')],
  'general-counsel': [d('legal-qualification', 'Legal qualification', 'mandatory', 'Your law degree and admission certificates.'), d('practising-certificate', 'Practising certificate', 'mandatory', 'A current practising certificate, where applicable.')],
  'company-secretary': [d('legal-qualification', 'Company secretarial or legal qualification', 'mandatory', 'Your certificate, for example ICSA or a law degree.')],
  accountant: [d('accounting-qualification', 'Accounting qualification', 'mandatory', 'ACCA, ZICA, CIMA, CA or a relevant degree.')],
  'head-of-treasury': [d('accounting-qualification', 'Finance or accounting qualification', 'mandatory', 'Your relevant certificate.')],
  'head-of-anti-money-laundering': [d('aml-certification', 'CAMS or equivalent certificate', 'conditional', 'Where you hold one.')],
  'software-developer': [d('technical-certifications', 'Technical certifications', 'conditional', 'Relevant certifications you hold.'), d('project-portfolio', 'Project portfolio', 'optional', 'Links or documents showing systems you have built.')],
  'it-support-officer': [d('technical-certifications', 'Technical certifications', 'conditional', 'Relevant certifications you hold.'), d('project-portfolio', 'Project portfolio', 'optional', 'Work you have done.')],
  'cybersecurity-analyst': [d('technical-certifications', 'Security certifications', 'conditional', 'For example Security+, CEH or CISSP.'), d('project-portfolio', 'Project portfolio', 'optional', 'Work you have done.')],
  'head-of-data-analytics': [d('technical-certifications', 'Technical certifications', 'conditional', 'Relevant certifications you hold.'), d('project-portfolio', 'Project portfolio', 'optional', 'Work you have done.')],
  'graduate-it-trainee': [d('technical-certifications', 'Technical certifications', 'optional', 'Where you hold any.'), d('project-portfolio', 'Project portfolio', 'optional', 'Coursework or personal projects.')],
  'graduate-finance-trainee': [d('accounting-progress', 'Professional examination progress', 'optional', 'For example ACCA or ZICA results to date.')],
}

export function defaultDocuments(category: CareerCategory, slug = ''): DocSpec[] {
  const extras = EXTRAS[slug] ?? []
  const base = BASE[category]
  const keys = new Set(extras.map(x => x.key))
  return [...base.filter(x => !keys.has(x.key)), ...extras]
}

/** Board seats and heads of regulated functions go through a separate regulatory verification workflow. */
export const isRegulatedByDefault = (category: CareerCategory) => category === 'board' || category === 'executive'

type Seed = { title: string; category: CareerCategory; department: string; slug?: string; regulated?: boolean; years: number; summary: string }
const board = (title: string, summary: string, years = 10): Seed => ({ title, category: 'board', department: 'Board of Directors', years, summary })
const exec = (title: string, department: string, summary: string, years = 12, slug?: string): Seed => ({ title, category: 'executive', department, years, summary, slug })
const spec = (title: string, department: string, summary: string, years: number, regulated = false): Seed => ({ title, category: 'specialist', department, years, summary, regulated })
const grad = (title: string, department: string, summary: string): Seed => ({ title, category: 'graduate', department, years: 0, summary })

/** Every suggested position. They are created as DRAFTS and stay hidden until an HR administrator activates them. */
export const SEED_POSITIONS: Seed[] = [
  board('Board Chairperson', 'Leads the Board of Manshya Bank, sets the standard for governance and holds executive management to account.', 15),
  board('Deputy Chairperson', 'Supports the Chairperson, chairs meetings in the Chairperson’s absence and helps lead Board effectiveness.', 15),
  board('Non-Executive Director', 'Contributes independent judgment to strategy, risk and oversight of management.'),
  board('Independent Non-Executive Director', 'Provides independent oversight and challenge, free of any relationship that could affect objectivity.'),
  board('Executive Director – Finance', 'Sits on the Board and is accountable for the bank’s financial strategy, reporting and controls.', 12),
  board('Executive Director – Banking Operations', 'Sits on the Board and is accountable for banking operations, service delivery and operational resilience.', 12),

  exec('Group Chief Executive Officer', 'Executive Management', 'Leads the bank, sets and delivers its strategy and answers to the Board.', 15, 'group-chief-executive-officer'),
  exec('Chief Operating Officer', 'Operations', 'Runs the day-to-day operations of the bank.'),
  exec('Chief Financial Officer', 'Finance', 'Leads finance, financial reporting, planning and capital management.'),
  exec('Chief Risk Officer', 'Risk', 'Leads enterprise risk management and the bank’s risk framework.'),
  exec('Chief Technology Officer', 'Technology', 'Leads technology strategy, engineering and the bank’s digital platforms.'),
  exec('Chief Information Security Officer', 'Technology', 'Leads information security, cyber defence and data protection.'),
  exec('Chief Digital Banking Officer', 'Digital Banking', 'Leads the digital banking channels and the customer journeys on them.'),
  exec('Chief Credit Officer', 'Credit', 'Leads credit policy, credit risk assessment and portfolio quality.'),
  exec('Chief Commercial Banking Officer', 'Commercial Banking', 'Leads business and commercial banking.'),
  exec('Chief Retail Banking Officer', 'Retail Banking', 'Leads personal banking, savings and customer growth.'),
  exec('Chief Compliance Officer', 'Compliance', 'Leads regulatory compliance and the bank’s relationship with its regulators.'),
  exec('Chief Human Resources Officer', 'Human Resources', 'Leads people strategy, talent, culture and employment practice.'),
  exec('Chief Marketing Officer', 'Marketing', 'Leads brand, marketing and customer communications.'),
  exec('Chief Customer Experience Officer', 'Customer Experience', 'Leads service quality and how customers experience the bank.'),

  spec('Head of Internal Audit', 'Internal Audit', 'Leads independent assurance over governance, risk and controls.', 10, true),
  spec('General Counsel', 'Legal', 'Leads the legal function and advises the Board and management.', 10, true),
  spec('Company Secretary', 'Governance', 'Supports the Board and its committees and keeps the bank’s statutory records.', 8, true),
  spec('Head of Treasury', 'Treasury', 'Leads liquidity, funding and treasury operations.', 10, true),
  spec('Head of Anti-Money Laundering', 'Compliance', 'Leads the programme that prevents money laundering and terrorist financing.', 8, true),
  spec('Head of Fraud Prevention', 'Risk', 'Leads fraud detection, investigation and prevention.', 8),
  spec('Head of Procurement', 'Procurement', 'Leads purchasing and supplier management.', 8),
  spec('Head of Branch Operations', 'Operations', 'Leads branch and agent operations.', 8),
  spec('Head of Payments', 'Operations', 'Leads payment products, settlement and partner integrations.', 8),
  spec('Head of Data Analytics', 'Technology', 'Leads data, reporting and analytics.', 8),
  spec('Relationship Manager', 'Commercial Banking', 'Looks after a portfolio of business and individual clients.', 3),
  spec('Credit Analyst', 'Credit', 'Analyses credit applications and prepares recommendations.', 2),
  spec('Loan Officer', 'Credit', 'Takes loan applications and guides customers through them.', 2),
  spec('Bank Teller', 'Branch Operations', 'Serves customers at the counter with deposits, withdrawals and enquiries.', 0),
  spec('Accountant', 'Finance', 'Keeps the books, prepares accounts and supports reporting.', 3),
  spec('IT Support Officer', 'Technology', 'Supports staff and systems.', 1),
  spec('Software Developer', 'Technology', 'Builds and maintains the bank’s software.', 3),
  spec('Cybersecurity Analyst', 'Technology', 'Monitors, investigates and responds to security events.', 2),
  spec('Customer Service Officer', 'Customer Experience', 'Helps customers by phone, email and chat.', 1),
  spec('Human Resources Officer', 'Human Resources', 'Supports recruitment, employee records and HR administration.', 2),
  spec('Marketing Officer', 'Marketing', 'Supports campaigns, content and brand activity.', 2),
  spec('Administrative Officer', 'Administration', 'Supports office administration and coordination.', 1),

  grad('Graduate Trainee', 'Graduate Development Programme', 'A structured start in banking, rotating through departments.'),
  grad('Graduate Finance Trainee', 'Finance', 'A graduate development placement in finance.'),
  grad('Graduate IT Trainee', 'Technology', 'A graduate development placement in technology.'),
  grad('Graduate Risk and Compliance Trainee', 'Risk and Compliance', 'A graduate development placement in risk and compliance.'),
  grad('Graduate Banking Operations Trainee', 'Operations', 'A graduate development placement in banking operations.'),
]

export const slugify = (value: string) => value.toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)
export const seedSlug = (s: Seed) => s.slug ?? slugify(s.title)

const CATEGORY_CODE: Record<CareerCategory, string> = { board: 'BRD', executive: 'EXE', specialist: 'SPC', graduate: 'GRD' }
/** Job reference, for example MB-EXE-003. Assigned in order of creation within a category. */
export const jobReference = (category: CareerCategory, n: number) => `MB-${CATEGORY_CODE[category]}-${String(n).padStart(3, '0')}`

/** Text lists are stored as one item per line. */
export const lines = (value?: string | null) => (value ?? '').split(/\r?\n/).map(x => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean)

export function seedContent(s: Seed) {
  const years = s.years > 0 ? `${s.years} years` : 'No work experience required'
  const regulated = s.regulated ?? isRegulatedByDefault(s.category)
  const common = {
    about: `Manshya Bank is a digital bank being built for Zambia by VINK Group Pty Ltd. Our banking licence application with the Bank of Zambia is in process. This role is part of building the bank and its team.`,
    academic: s.category === 'graduate' ? "A bachelor's degree, completed or awaiting confirmation, in a field relevant to the programme." : s.category === 'board' ? "A bachelor's degree. A postgraduate qualification in finance, law, business, risk or a related field is an advantage." : s.category === 'executive' ? "A bachelor's degree and a relevant postgraduate qualification such as an MBA or a master's degree." : "A diploma or bachelor's degree in a field relevant to the role.",
    professional: s.category === 'graduate' ? 'Progress towards a professional qualification is an advantage but not required.' : 'Membership of a relevant professional body where one applies to the role.',
    skills: s.category === 'board' ? 'Sound judgment\nIndependence of thought\nGovernance and oversight\nFinancial literacy\nIntegrity' : s.category === 'executive' ? 'Strategic leadership\nPeople leadership\nDecision-making under uncertainty\nRegulatory awareness\nIntegrity' : s.category === 'graduate' ? 'Willingness to learn\nNumeracy\nCommunication\nTeamwork\nIntegrity' : 'Accuracy\nCommunication\nTeamwork\nCustomer focus\nIntegrity',
    responsibilities: `${s.summary}\nWork to the bank’s policies, values and the laws and regulations that apply to it.\nReport clearly and honestly on your area.`,
    additional: regulated ? 'Meet the Bank of Zambia fit-and-proper requirements that apply to this position.\nConsent to background, reference and qualification verification.\nDisclose any conflict of interest.' : 'Consent to background, reference and qualification verification.\nDisclose any conflict of interest.',
  }
  return { ...common, regulated, minExperience: years }
}

/** Every application includes a live selfie. It is built in, so vacancies created earlier get it too. */
export const SELFIE_SPEC: DocSpec = { key: 'selfie', label: 'Live selfie', requirement: 'mandatory', description: 'Taken with your camera while you apply. HR compares it with your identity document.' }
export const withSelfie = <T extends { key: string }>(docs: T[]): (T | DocSpec)[] => docs.some(x => x.key === 'selfie') ? docs : [...docs, SELFIE_SPEC]
/** Board and executive appointees appear on the Leadership page, so they must agree to their photograph being published. */
export const publishesPhoto = (category: string) => category === 'board' || category === 'executive'
