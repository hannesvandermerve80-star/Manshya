/**
 * The Payments catalogue: one category per kind of bill, in the order shown in the app, with common Zambian billers as
 * suggestions. A customer can type any biller; Manshya staff pay it (the amount is reserved when the payment is made).
 * The older categories (internet, school fees, retail) keep their labels for existing payments.
 */
export type PaymentCategory = { id: string; label: string; hint: string; referenceLabel: string; billers: string[] }

export const paymentCatalogue: PaymentCategory[] = [
  { id: 'electricity', label: 'Electricity', hint: 'Prepaid tokens and accounts', referenceLabel: 'Meter number', billers: ['ZESCO'] },
  { id: 'water', label: 'Water', hint: 'Water and sewerage', referenceLabel: 'Water account number', billers: ['Lusaka Water', 'Nkana Water', 'Kafubu Water', 'Southern Water'] },
  { id: 'airtime', label: 'Airtime', hint: 'Top up a phone', referenceLabel: 'Mobile number', billers: ['MTN Zambia', 'Airtel Zambia', 'Zamtel'] },
  { id: 'data', label: 'Mobile data', hint: 'Data bundles', referenceLabel: 'Mobile number', billers: ['MTN Zambia', 'Airtel Zambia', 'Zamtel'] },
  { id: 'tv', label: 'Television', hint: 'Subscriptions', referenceLabel: 'Smartcard or account number', billers: ['DStv', 'GOtv', 'TopStar'] },
  { id: 'municipal', label: 'Municipal bills', hint: 'Rates and council charges', referenceLabel: 'Council account number', billers: ['Lusaka City Council'] },
  { id: 'other', label: 'Other bills', hint: 'Any other supported biller', referenceLabel: 'Account or reference number', billers: [] },
]

export const categoryLabels: Record<string, string> = {
  ...Object.fromEntries(paymentCatalogue.map(c => [c.id, c.label])),
  internet: 'Internet', 'school-fees': 'School fees', retail: 'Retail payment',
}
