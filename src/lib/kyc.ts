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

export type RiskInput = { jurisdiction: Jurisdiction; accountType?: string; nationality?: string; politicallyExposed?: boolean; sourceOfFunds?: string; employment?: string; monthlyIncome?: number }
export type RiskProfile = { score: number; rating: 'low' | 'medium' | 'high'; factors: string[] }

/**
 * Customer risk rating at onboarding. A politically exposed person is always high risk. Otherwise points add up:
 * foreign national 2, business account 1, source of funds "Other" 1, unusually high income 1 (2 when not employed or
 * self-employed). 0-1 low, 2-3 medium, 4 or more high. High risk needs enhanced due diligence by compliance.
 */
export function riskProfile(input: RiskInput): RiskProfile {
  const rules = KYC_RULES[input.jurisdiction]
  const factors: string[] = []
  let score = 0
  const add = (points: number, why: string) => { score += points; factors.push(`${why} (+${points})`) }
  if (input.politicallyExposed) add(5, 'Politically exposed person')
  const nationality = (input.nationality ?? '').trim().toLowerCase()
  if (nationality && !nationality.startsWith(rules.nationality.toLowerCase().slice(0, 6))) add(2, `Not a ${rules.nationality} national`)
  if (input.accountType === 'Business') add(1, 'Business account')
  if (input.sourceOfFunds === 'Other') add(1, 'Source of funds: other')
  if ((input.monthlyIncome ?? 0) >= rules.highIncomeMajor) add(['Employed', 'Self-employed'].includes(String(input.employment)) ? 1 : 2, 'High declared income')
  const rating = input.politicallyExposed || score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low'
  return { score, rating, factors }
}
