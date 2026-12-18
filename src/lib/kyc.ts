/**
 * Customer due diligence rules per jurisdiction (FICA in South Africa; the Financial Intelligence Centre Act and AML
 * rules in Zambia). Pure: no database here, so every rule can be tested on its own. Thresholds and weights are a
 * technical starting point for compliance and legal counsel to confirm.
 */
import type { Jurisdiction } from './currency'

export type IdType = 'NRC' | 'SA ID' | 'Passport'

export const KYC_RULES: Record<Jurisdiction, {
  country: string; nationality: string; phonePrefix: string; phonePattern: RegExp; phoneHint: string
  idTypes: IdType[]; provinces: string[]; highIncomeMajor: number
}> = {
  ZM: {
    country: 'Zambia', nationality: 'Zambian', phonePrefix: '+260', phonePattern: /^\+260[0-9]{9}$/, phoneHint: '+260 followed by 9 digits',
    idTypes: ['NRC', 'Passport'],
    provinces: ['Central', 'Copperbelt', 'Eastern', 'Luapula', 'Lusaka', 'Muchinga', 'Northern', 'North-Western', 'Southern', 'Western'],
    highIncomeMajor: 50_000,
  },
  ZA: {
    country: 'South Africa', nationality: 'South African', phonePrefix: '+27', phonePattern: /^\+27[0-9]{9}$/, phoneHint: '+27 followed by 9 digits',
    idTypes: ['SA ID', 'Passport'],
    provinces: ['Eastern Cape', 'Free State', 'Gauteng', 'KwaZulu-Natal', 'Limpopo', 'Mpumalanga', 'Northern Cape', 'North West', 'Western Cape'],
    highIncomeMajor: 100_000,
  },
}

/** Documents an application must carry before it can be submitted. */
export function requiredDocuments(accountType: string): string[] {
  const base = ['identity', 'address', 'selfie']
  return accountType === 'Business' ? [...base, 'business-registration', 'ownership'] : base
}
export const documentLabels: Record<string, string> = {
  identity: 'Identity document', address: 'Proof of address (3 months or newer)', selfie: 'Selfie',
  'business-registration': 'Company registration certificate', ownership: 'Shareholding or beneficial ownership declaration', supporting: 'Supporting document',
}

/** Zambian National Registration Card: 123456/78/9. */
export const validNrc = (v: string) => /^\d{6}\/\d{2}\/\d$/.test(v)
/** Passport number: 6 to 9 letters and digits. */
export const validPassport = (v: string) => /^[A-Z0-9]{6,9}$/i.test(v)

/**
 * South African identity number: YYMMDD SSSS C A Z. The date must be real (and match the date of birth when given),
 * C is 0 (citizen) or 1 (permanent resident), and Z is the Luhn check digit over all 13 digits.
 */
export function saIdProblem(id: string, birthDate?: string): string | null {
  if (!/^\d{13}$/.test(id)) return 'An SA ID number has 13 digits.'
  const yy = Number(id.slice(0, 2)), mm = Number(id.slice(2, 4)), dd = Number(id.slice(4, 6))
  if (birthDate && /^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
    if (birthDate.slice(2, 4) !== id.slice(0, 2) || birthDate.slice(5, 7) !== id.slice(2, 4) || birthDate.slice(8, 10) !== id.slice(4, 6)) return 'The ID number does not match your date of birth.'
  } else {
    const d = new Date(Date.UTC(2000 + yy, mm - 1, dd))
    if (d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) return 'The ID number does not contain a valid date of birth.'
  }
  if (id[10] !== '0' && id[10] !== '1') return 'Check the ID number.'
  let sum = 0
  for (let i = 0; i < 13; i++) {
    let n = Number(id[12 - i])
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return sum % 10 === 0 ? null : 'Check the ID number. It does not look right.'
}

/** The problem with an identity number for its type, or null. */
export function idNumberProblem(idType: string, idNumber: string, birthDate?: string): string | null {
  if (idType === 'NRC') return validNrc(idNumber) ? null : 'Use NRC format: 123456/78/9.'
  if (idType === 'SA ID') return saIdProblem(idNumber, birthDate)
  if (idType === 'Passport') return validPassport(idNumber) ? null : 'A passport number is 6 to 9 letters and digits.'
  return 'Choose an identity document.'
}

export type RiskInput = { jurisdiction: Jurisdiction; accountType?: string; nationality?: string; politicallyExposed?: boolean; sourceOfFunds?: string; employment?: string; monthlyIncome?: number; beneficialOwners?: BeneficialOwner[] | null }
export type RiskProfile = { score: number; rating: 'low' | 'medium' | 'high'; factors: string[] }

/**
 * Customer risk rating at onboarding. A politically exposed person (or beneficial owner) is always high risk. Otherwise points add up:
 * foreign national 2, business account 1, source of funds "Other" 1, unusually high income 1 (2 when not employed or
 * self-employed). 0-1 low, 2-3 medium, 4 or more high. High risk needs enhanced due diligence by compliance.
 */
export function riskProfile(input: RiskInput): RiskProfile {
  const rules = KYC_RULES[input.jurisdiction]
  const factors: string[] = []
  let score = 0
  const add = (points: number, why: string) => { score += points; factors.push(`${why} (+${points})`) }
  if (input.politicallyExposed) add(5, 'Politically exposed person')
  const pepOwners = (input.beneficialOwners ?? []).filter(o => o?.politicallyExposed).length
  if (pepOwners) add(5, `Politically exposed beneficial owner${pepOwners > 1 ? 's' : ''}`)
  const nationality = (input.nationality ?? '').trim().toLowerCase()
  if (nationality && !nationality.startsWith(rules.nationality.toLowerCase().slice(0, 6))) add(2, `Not a ${rules.nationality} national`)
  if (input.accountType === 'Business') add(1, 'Business account')
  if (input.sourceOfFunds === 'Other') add(1, 'Source of funds: other')
  if ((input.monthlyIncome ?? 0) >= rules.highIncomeMajor) add(['Employed', 'Self-employed'].includes(String(input.employment)) ? 1 : 2, 'High declared income')
  const rating = input.politicallyExposed || pepOwners > 0 || score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low'
  return { score, rating, factors }
}

// --- Beneficial owners (Business applications) ---------------------------------------------------------------------
export type BeneficialOwner = { fullName?: string; nationality?: string; idType?: string; idNumber?: string; birthDate?: string; ownershipPercent?: number; control?: string; politicallyExposed?: boolean }
export const ownerControls = ['shareholder', 'director', 'other-control'] as const
export const MAX_OWNERS = 10
/** Threshold for listing an owner: everyone with this share or more, and everyone who controls the business otherwise. */
export const OWNERSHIP_THRESHOLD = 25

/**
 * Problems with a business's declared beneficial owners, keyed `beneficialOwners` or `beneficialOwners.N.field`.
 * At least one owner or controller; each identified with a valid document; shares 0-100 and no more than 100 in total.
 */
export function ownersProblems(owners: unknown, complete: boolean): Record<string, string> {
  const errors: Record<string, string> = {}
  if (owners === undefined || owners === null) { if (complete) errors.beneficialOwners = 'List everyone who owns 25% or more, or controls the business.'; return errors }
  if (!Array.isArray(owners)) return { beneficialOwners: 'List the owners.' }
  if (owners.length > MAX_OWNERS) return { beneficialOwners: `List at most ${MAX_OWNERS} owners.` }
  if (complete && owners.length === 0) return { beneficialOwners: 'List everyone who owns 25% or more, or controls the business.' }
  let total = 0
  owners.forEach((raw, i) => {
    const o = (raw ?? {}) as BeneficialOwner
    const at = (f: string) => `beneficialOwners.${i}.${f}`
    for (const f of ['fullName', 'nationality', 'idNumber'] as const) {
      const v = o[f]
      if (v !== undefined && v !== null && (typeof v !== 'string' || v.length > 120)) errors[at(f)] = 'Use no more than 120 characters.'
      else if (complete && !String(v ?? '').trim()) errors[at(f)] = 'This field is required.'
    }
    if (o.idType && o.idNumber) { const p = idNumberProblem(o.idType, String(o.idNumber).trim(), o.birthDate); if (p) errors[at('idNumber')] = p }
    else if (complete && !o.idType) errors[at('idType')] = 'Choose an identity document.'
    const pct = o.ownershipPercent ?? 0
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct < 0 || pct > 100) errors[at('ownershipPercent')] = 'Enter a share from 0 to 100.'
    else total += pct
    if (o.control !== undefined && o.control !== null && !(ownerControls as readonly string[]).includes(String(o.control))) errors[at('control')] = 'Choose shareholder, director or other control.'
  })
  if (total > 100) errors.beneficialOwners = 'The shares add up to more than 100%.'
  return errors
}

// --- Periodic review ------------------------------------------------------------------------------------------------
/** Months between KYC reviews by risk rating: KYC_REVIEW_MONTHS_HIGH / _MEDIUM / _LOW (defaults 12 / 24 / 36). */
export function reviewMonths(rating: string | null | undefined, env: Record<string, string | undefined> = process.env) {
  const key = rating === 'high' ? 'HIGH' : rating === 'medium' ? 'MEDIUM' : 'LOW'
  const fallback = { HIGH: 12, MEDIUM: 24, LOW: 36 }[key]
  const n = Number(env[`KYC_REVIEW_MONTHS_${key}`])
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : fallback
}
/** The date the next review falls due: `months` after `from` (same day of month, clamped to the month's end). */
export function nextReviewDue(rating: string | null | undefined, from = new Date(), env?: Record<string, string | undefined>) {
  const months = reviewMonths(rating, env)
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, 1))
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(from.getUTCDate(), lastDay))
  return d.toISOString().slice(0, 10)
}

// --- Proof of address age ---------------------------------------------------------------------------------------------
/** A proof of address is current when dated within PROOF_OF_ADDRESS_DAYS (default 92) before `on`, and not in the future. */
export function addressProofProblem(documentDate: string | null | undefined, on = new Date(), env: Record<string, string | undefined> = process.env): string | null {
  if (!documentDate || !/^\d{4}-\d{2}-\d{2}/.test(documentDate)) return 'Record the date on the proof of address.'
  const days = Number(env.PROOF_OF_ADDRESS_DAYS)
  const limit = Number.isInteger(days) && days >= 30 && days <= 366 ? days : 92
  const dated = Date.parse(`${documentDate.slice(0, 10)}T00:00:00Z`), today = Date.parse(`${on.toISOString().slice(0, 10)}T00:00:00Z`)
  if (dated > today) return 'The proof of address is dated in the future.'
  if (today - dated > limit * 86_400_000) return `The proof of address is older than ${limit} days. Ask for a newer one.`
  return null
}
