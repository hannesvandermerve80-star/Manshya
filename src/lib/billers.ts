/** Common Zambian billers offered as suggestions. A customer can type any biller. We do not integrate with them directly. */
export const billerSuggestions: Record<string, string[]> = {
  electricity: ['ZESCO'],
  water: ['Lusaka Water', 'Nkana Water', 'Kafubu Water', 'Southern Water'],
  internet: ['MTN Zambia', 'Airtel Zambia', 'Zamtel', 'Liquid Zambia', 'DStv', 'GOtv', 'TopStar'],
  'school-fees': ['School or college'],
  retail: ['Shop or merchant'],
  other: ['Other biller'],
}
export const categoryLabels: Record<string, string> = { electricity: 'Electricity', water: 'Water and municipal', internet: 'Internet, airtime and subscriptions', 'school-fees': 'School fees', retail: 'Retail payment', other: 'Other' }
