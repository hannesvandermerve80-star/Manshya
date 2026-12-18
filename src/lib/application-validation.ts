import { idNumberProblem, KYC_RULES, ownersProblems, type BeneficialOwner } from './kyc'
import { isJurisdiction, type Jurisdiction } from './currency'
export const accountOptions = ['Everyday', 'Savings', 'Business'] as const
export const provinces = KYC_RULES.ZM.provinces
export const provincesFor = (j: unknown) => KYC_RULES[isJurisdiction(j) ? j : 'ZM'].provinces
export const applicationFields = ['jurisdiction', 'sourceOfWealth', 'beneficialOwners', 'accountType', 'fullName', 'phone', 'birthDate', 'nationality', 'idType', 'idNumber', 'address', 'city', 'province', 'employment', 'sourceOfFunds', 'monthlyIncome', 'politicallyExposed', 'termsAccepted', 'privacyAccepted'] as const
export type ApplicationValues = {
  jurisdiction: Jurisdiction; sourceOfWealth: string; beneficialOwners: BeneficialOwner[];
  accountType: string; fullName: string; phone: string; birthDate: string; nationality: string;
  idType: string; idNumber: string; address: string; city: string; province: string;
  employment: string; sourceOfFunds: string; monthlyIncome: number; politicallyExposed: boolean;
  termsAccepted: boolean; privacyAccepted: boolean;
}
export const emptyApplication: ApplicationValues = {
  jurisdiction: 'ZM', sourceOfWealth: '', beneficialOwners: [],
  accountType: 'Everyday', fullName: '', phone: '', birthDate: '', nationality: 'Zambian',
  idType: 'NRC', idNumber: '', address: '', city: '', province: 'Lusaka',
  employment: 'Employed', sourceOfFunds: 'Salary', monthlyIncome: 0, politicallyExposed: false,
  termsAccepted: false, privacyAccepted: false,
}
export function validateApplication(input: Partial<ApplicationValues>, complete = false) {
  // Stored documents return null for fields that were never filled in. Treat
  // those as "not provided" so a partial save (or a staff status change) of a
  // draft is not rejected for fields the applicant has not reached yet.
  const data = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== null)) as Partial<ApplicationValues>
  const errors: Record<string, string> = {}
  const textFields = ['fullName', 'phone', 'birthDate', 'nationality', 'idType', 'idNumber', 'address', 'city', 'province', 'employment', 'sourceOfFunds'] as const
  for (const field of textFields) {
    const value = data[field]
    if (value !== undefined && (typeof value !== 'string' || value.length > 250)) errors[field] = 'Use no more than 250 characters.'
    if (complete && (!value || !String(value).trim())) errors[field] = 'This field is required.'
  }
  if (data.accountType !== undefined && !accountOptions.includes(data.accountType as typeof accountOptions[number])) errors.accountType = 'Choose a valid account.'
  // Country rules: phone, provinces and identity documents follow the applicant's country (Zambia unless chosen otherwise).
  if (data.jurisdiction !== undefined && !isJurisdiction(data.jurisdiction)) errors.jurisdiction = 'Choose Zambia or South Africa.'
  const rules = KYC_RULES[isJurisdiction(data.jurisdiction) ? data.jurisdiction : 'ZM']
  if (data.phone && !rules.phonePattern.test(data.phone.replace(/[ ()-]/g, ''))) errors.phone = `Enter ${rules.phoneHint}.`
  if (data.birthDate) {
    const dob = new Date(data.birthDate)
    const cutoff = new Date()
    cutoff.setFullYear(cutoff.getFullYear() - 18)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.birthDate) || Number.isNaN(dob.getTime()) || dob.toISOString().slice(0, 10) !== data.birthDate || dob > cutoff || dob.getFullYear() < 1900) errors.birthDate = 'Enter a valid date of birth. You must be at least 18 for this application.'
  }
  if (data.province && !rules.provinces.includes(data.province)) errors.province = 'Choose a province.'
  if (data.idType && !(rules.idTypes as string[]).includes(data.idType)) errors.idType = `Choose ${rules.idTypes.join(' or ')}.`
  else if (data.idNumber && data.idType) { const problem = idNumberProblem(data.idType, data.idNumber.trim(), data.birthDate); if (problem) errors.idNumber = problem }
  // Enhanced due diligence: a politically exposed person explains where their wealth comes from.
  if (data.sourceOfWealth !== undefined && (typeof data.sourceOfWealth !== 'string' || data.sourceOfWealth.length > 500)) errors.sourceOfWealth = 'Use no more than 500 characters.'
  // Business applications: everyone owning 25% or more, or controlling the business, identified.
  if (data.accountType === 'Business' || (data.beneficialOwners !== undefined && (data.beneficialOwners as unknown[] | null)?.length)) Object.assign(errors, ownersProblems(data.beneficialOwners, complete && data.accountType === 'Business'))
  if (complete && data.politicallyExposed === true && String(data.sourceOfWealth ?? '').trim().length < 10) errors.sourceOfWealth = 'Tell us where your wealth comes from (at least 10 characters).'
  if (data.employment && !['Employed', 'Self-employed', 'Student', 'Retired', 'Other'].includes(data.employment)) errors.employment = 'Choose an employment status.'
  if (data.sourceOfFunds && !['Salary', 'Business income', 'Savings', 'Pension', 'Family support', 'Other'].includes(data.sourceOfFunds)) errors.sourceOfFunds = 'Choose a source of funds.'
  if (data.monthlyIncome !== undefined && (typeof data.monthlyIncome !== 'number' || !Number.isFinite(data.monthlyIncome) || data.monthlyIncome < 0 || data.monthlyIncome > 1e10)) errors.monthlyIncome = 'Enter a valid non-negative amount in ZMW.'
  for (const field of ['termsAccepted', 'privacyAccepted', 'politicallyExposed'] as const) if (data[field] !== undefined && typeof data[field] !== 'boolean') errors[field] = 'Choose a valid option.'
  if (complete && data.termsAccepted !== true) errors.termsAccepted = 'Accept the application terms to continue.'
  if (complete && data.privacyAccepted !== true) errors.privacyAccepted = 'Confirm the privacy notice to continue.'
  return errors
}
