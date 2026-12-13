/**
 * Banks a customer can pay through a saved beneficiary, by country. One list for the app, the server and staff payouts:
 * a bank can only be chosen in its own country, and each bank's account-number format is checked before a beneficiary is
 * saved. This is a format check only: it does not confirm who holds the account. Add a bank here once it is verified as
 * a participating bank (its routing code is what staff use to pay out).
 */
export type CountryCode = 'ZM' | 'ZA'
export type Bank = {
  code: string
  name: string
  country: CountryCode
  /** Allowed account-number lengths, digits only. */
  digits: [min: number, max: number]
  /** Routing for payouts: universal branch code (South Africa) or SWIFT/BIC (Zambia). */
  routing: string
}

export const countries: { code: CountryCode; name: string; currency: string }[] = [
  { code: 'ZM', name: 'Zambia', currency: 'ZMW' },
  { code: 'ZA', name: 'South Africa', currency: 'ZAR' },
]

export const banks: Bank[] = [
  // Zambia: account numbers are 8 to 16 digits depending on the bank and account type.
  { code: 'zm-zanaco', name: 'Zanaco', country: 'ZM', digits: [8, 16], routing: 'ZNCOZMLU' },
  { code: 'zm-absa', name: 'Absa Bank Zambia', country: 'ZM', digits: [8, 16], routing: 'BARCZMLX' },
  { code: 'zm-stanchart', name: 'Standard Chartered Zambia', country: 'ZM', digits: [8, 16], routing: 'SCBLZMLX' },
  { code: 'zm-stanbic', name: 'Stanbic Bank Zambia', country: 'ZM', digits: [8, 16], routing: 'SBICZMLX' },
  { code: 'zm-fnb', name: 'FNB Zambia', country: 'ZM', digits: [8, 16], routing: 'FIRNZMLX' },
  { code: 'zm-indo', name: 'Indo Zambia Bank', country: 'ZM', digits: [8, 16], routing: 'INZAZMLX' },
  // South Africa: account numbers are up to 11 digits; payouts use each bank's universal branch code.
  { code: 'za-standard', name: 'Standard Bank', country: 'ZA', digits: [7, 11], routing: '051001' },
  { code: 'za-absa', name: 'Absa', country: 'ZA', digits: [7, 11], routing: '632005' },
  { code: 'za-fnb', name: 'FNB', country: 'ZA', digits: [7, 11], routing: '250655' },
  { code: 'za-nedbank', name: 'Nedbank', country: 'ZA', digits: [10, 10], routing: '198765' },
  { code: 'za-capitec', name: 'Capitec', country: 'ZA', digits: [10, 10], routing: '470010' },
  { code: 'za-african-bank', name: 'African Bank', country: 'ZA', digits: [7, 11], routing: '430000' },
  { code: 'za-tymebank', name: 'TymeBank', country: 'ZA', digits: [7, 11], routing: '678910' },
  { code: 'za-investec', name: 'Investec', country: 'ZA', digits: [7, 11], routing: '580105' },
]

export const isCountry = (v: unknown): v is CountryCode => countries.some(c => c.code === v)
export const banksIn = (country: CountryCode) => banks.filter(b => b.country === country)
export const bankByCode = (code: unknown) => banks.find(b => b.code === code) ?? null
export const countryName = (code: string) => countries.find(c => c.code === code)?.name ?? code

/**
 * Checks a beneficiary's bank details. Returns field errors, or the cleaned values. A bank from another country is
 * refused, never silently moved.
 */
export function checkBankDetails(input: { country: unknown; bankCode: unknown; accountNumber: unknown }) {
  const errors: Record<string, string> = {}
  const country = isCountry(input.country) ? input.country : null
  if (!country) errors.country = 'Choose Zambia or South Africa.'
  const bank = bankByCode(input.bankCode)
  if (!bank) errors.bankCode = 'Choose the bank.'
  else if (country && bank.country !== country) errors.bankCode = `${bank.name} is not a bank in ${countryName(country)}. Choose a bank in ${countryName(country)}.`
  const accountNumber = typeof input.accountNumber === 'string' ? input.accountNumber.replace(/[\s-]/g, '') : ''
  if (!/^\d+$/.test(accountNumber)) errors.accountNumber = 'Enter the account number using digits only.'
  else if (bank) {
    const [min, max] = bank.digits
    if (accountNumber.length < min || accountNumber.length > max) errors.accountNumber = min === max ? `${bank.name} account numbers have ${min} digits.` : `${bank.name} account numbers have ${min} to ${max} digits.`
  }
  if (Object.keys(errors).length || !country || !bank) return { ok: false as const, errors }
  return { ok: true as const, country, bank, accountNumber }
}
