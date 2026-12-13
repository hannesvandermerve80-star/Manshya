/** Shortcut labels on the home screen, and where older labels went, so saved favourites keep working. */
export const shortcutLabels = ['Accounts', 'Cash Send', 'Transfers', 'Payments', 'Cards', 'Receive', 'Use an ATM', 'Beneficiaries', 'Scheduled', 'Savings', 'Loans', 'Insurance', 'Exchange', 'Notifications', 'Security', 'Call us']
export const renamedShortcuts: Record<string, string> = { Transact: 'Transfers', 'Bills and people': 'Payments', 'Airtime and power': 'Payments', 'Scan to pay': 'Transfers', Spending: 'Accounts', 'Cash code': 'Cash Send', Save: 'Savings' }
/** Saved favourites, with renamed labels mapped and unknown ones dropped before the four-item limit applies. */
export function migrateFavourites(saved: unknown): string[] {
  if (!Array.isArray(saved)) return []
  const out: string[] = []
  for (const v of saved) {
    if (typeof v !== 'string') continue
    const label = renamedShortcuts[v] ?? v
    if (shortcutLabels.includes(label) && !out.includes(label)) out.push(label)
  }
  return out.slice(0, 4)
}

