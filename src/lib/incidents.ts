/**
 * Security incident register: which reports an incident needs, and by when. Pure, so the rules can be tested.
 *
 * The deadlines below follow the published law and guidance as at December 2026. They are defaults for the register
 * to track, not legal advice: compliance must confirm them, and the bank's licence conditions may set others.
 * - Zambia, personal data: Data Protection Act No. 3 of 2021, section 49: notify the Data Protection Commissioner within
 *   24 hours of a security breach affecting personal data; data subjects as soon as practicable.
 * - Zambia, cyber security incident: Bank of Zambia Cyber and Information Risk Management Guidelines, 2023. The register
 *   uses 24 hours (the period BoZ sets for ZIPSS participants' major breaches); confirm the period that applies.
 * - South Africa, personal data: POPIA section 22: the Information Regulator (through its eServices portal) and data
 *   subjects as soon as reasonably possible. The register sets 72 hours as the internal target.
 * - South Africa, cyber offence: Cybercrimes Act 19 of 2020, section 54: financial institutions report to the South
 *   African Police Service within 72 hours of becoming aware.
 */
export type Country = 'ZM' | 'ZA'
export type Authority = 'zm-dpc' | 'zm-data-subjects' | 'zm-boz' | 'za-regulator' | 'za-data-subjects' | 'za-saps'
export const AUTHORITIES: Record<Authority, { label: string; hours: number; basis: string }> = {
  'zm-dpc': { label: 'Zambia: Data Protection Commissioner', hours: 24, basis: 'Data Protection Act 2021, s49' },
  'zm-data-subjects': { label: 'Zambia: affected customers', hours: 72, basis: 'Data Protection Act 2021, s49 (as soon as practicable)' },
  'zm-boz': { label: 'Zambia: Bank of Zambia', hours: 24, basis: 'BoZ Cyber and Information Risk Management Guidelines 2023 (confirm period)' },
  'za-regulator': { label: 'South Africa: Information Regulator (eServices portal)', hours: 72, basis: 'POPIA s22 (as soon as reasonably possible)' },
  'za-data-subjects': { label: 'South Africa: affected customers', hours: 72, basis: 'POPIA s22 (as soon as reasonably possible)' },
  'za-saps': { label: 'South Africa: South African Police Service', hours: 72, basis: 'Cybercrimes Act 2020, s54' },
}

export type IncidentFacts = { countries?: (string | null)[] | null; personalData?: boolean | null; cyber?: boolean | null; detectedAt?: string | null }
export type NotificationRow = { id?: string | null; authority: Authority; dueAt: string; notifiedAt?: string | null; reference?: string | null; notRequired?: boolean | null; reason?: string | null; by?: unknown }

/** The reports an incident needs, from where it happened and what it involved. */
export function requiredAuthorities(f: IncidentFacts): Authority[] {
  const c = new Set((f.countries ?? []).filter(Boolean))
  const out: Authority[] = []
  if (c.has('ZM')) { if (f.personalData) out.push('zm-dpc', 'zm-data-subjects'); if (f.cyber) out.push('zm-boz') }
  if (c.has('ZA')) { if (f.personalData) out.push('za-regulator', 'za-data-subjects'); if (f.cyber) out.push('za-saps') }
  return out
}

/**
 * The notification rows after a change: required ones are added with their deadline from detection; rows already
 * there are kept as they are (a recorded notification is never removed, even if the facts change later).
 */
export function mergeNotifications(existing: NotificationRow[], f: IncidentFacts): NotificationRow[] {
  const detected = Date.parse(f.detectedAt ?? '')
  if (!Number.isFinite(detected)) return existing
  const have = new Set(existing.map(r => r.authority))
  const added = requiredAuthorities(f).filter(a => !have.has(a)).map(a => ({ authority: a, dueAt: new Date(detected + AUTHORITIES[a].hours * 3_600_000).toISOString() }))
  return [...existing, ...added]
}

export const isOpenNotification = (r: NotificationRow) => !r.notifiedAt && !r.notRequired
/** Reports past their deadline and not yet made (or marked not required with a reason). */
export const overdue = (rows: NotificationRow[], now = Date.now()) => rows.filter(r => isOpenNotification(r) && Date.parse(r.dueAt) < now)

export const STATUSES = ['open', 'investigating', 'contained', 'resolved', 'closed'] as const
export type Status = (typeof STATUSES)[number]
/** Status moves forward only, except investigating ↔ contained ↔ resolved back to investigating if it flares up. Closed is final. */
export function statusChangeProblem(from: Status, to: Status): string | null {
  if (from === to) return null
  if (from === 'closed') return 'A closed incident cannot be reopened. Record a new incident and link this one.'
  if (to === 'open') return 'An incident cannot go back to open.'
  return null
}
/** What must be in place before an incident is closed. */
export function closeProblems(doc: { rootCause?: string | null; resolution?: string | null; notifications?: NotificationRow[] | null }): string[] {
  const out: string[] = []
  if (!doc.rootCause?.trim()) out.push('Record the root cause.')
  if (!doc.resolution?.trim()) out.push('Record how it was resolved.')
  const open = (doc.notifications ?? []).filter(isOpenNotification)
  if (open.length) out.push(`Record or mark as not required: ${open.map(r => AUTHORITIES[r.authority]?.label ?? r.authority).join('; ')}.`)
  for (const r of doc.notifications ?? []) if (r.notRequired && !r.reason?.trim()) out.push(`Give the reason no report is required: ${AUTHORITIES[r.authority]?.label ?? r.authority}.`)
  return out
}
