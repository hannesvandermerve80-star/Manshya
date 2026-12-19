/**
 * Treasury (Phase 9, part 2): moves between the bank's own accounts, foreign exchange deals, liquidity, foreign
 * currency exposure and cash flow. Pure, so the journals and figures can be tested.
 *
 * Treasury transfers never touch a customer account, the ATM cassettes (1020, which change only with notes) or the teller
 * drawers (1011, which change only with drawer events). Each kind names its debit and credit general ledger accounts.
 */
import type { GlCode, JournalLine } from './gl'
import type { LedgerCurrency } from './currency'

export const TREASURY_KINDS = {
  'vault-to-bank': { label: 'Cash from the vault paid into the settlement bank', debit: '1030', credit: '1010' },
  'bank-to-vault': { label: 'Cash drawn from the settlement bank into the vault', debit: '1010', credit: '1030' },
  'bank-to-mobile': { label: 'Mobile money float topped up from the settlement bank', debit: '1040', credit: '1030' },
  'mobile-to-bank': { label: 'Mobile money float swept to the settlement bank', debit: '1030', credit: '1040' },
  'scheme-settlement': { label: 'Card scheme settlement paid from the settlement bank', debit: '2400', credit: '1030' },
  'fx-deal': { label: 'Foreign exchange deal (sell one currency, buy another)', debit: '1970', credit: '1970' },
} as const satisfies Record<string, { label: string; debit: GlCode; credit: GlCode }>
export type TreasuryKind = keyof typeof TREASURY_KINDS
/** Accounts an exchange deal may sell from or buy into: the settlement bank, or the vault for banknotes. */
export const FX_DEAL_ACCOUNTS = ['1030', '1010'] as const
export type FxDealAccount = (typeof FX_DEAL_ACCOUNTS)[number]

export type TreasuryRequest = {
  kind: TreasuryKind; currency?: LedgerCurrency; amount?: number
  sellCurrency?: LedgerCurrency; sellAmount?: number; sellAccount?: FxDealAccount
  buyCurrency?: LedgerCurrency; buyAmount?: number; buyAccount?: FxDealAccount
}
export type TreasuryJournal = { currency: LedgerCurrency; lines: JournalLine[] }

/** The journals a treasury transfer posts (one, or two for an exchange deal). */
export function treasuryJournals(t: TreasuryRequest): TreasuryJournal[] {
  if (t.kind === 'fx-deal') return [
    { currency: t.sellCurrency!, lines: [{ code: '1970', side: 'debit', amount: t.sellAmount! }, { code: t.sellAccount!, side: 'credit', amount: t.sellAmount! }] },
    { currency: t.buyCurrency!, lines: [{ code: t.buyAccount!, side: 'debit', amount: t.buyAmount! }, { code: '1970', side: 'credit', amount: t.buyAmount! }] },
  ]
  const k = TREASURY_KINDS[t.kind]
  return [{ currency: t.currency!, lines: [{ code: k.debit, side: 'debit', amount: t.amount! }, { code: k.credit, side: 'credit', amount: t.amount! }] }]
}

/**
 * Balances each journal draws down, which must cover the move: an asset account credited (the money leaves it) and,
 * for a scheme settlement, the payable debited (cannot pay the scheme more than is owed).
 */
export function drawdowns(t: TreasuryRequest): { code: GlCode; currency: LedgerCurrency; amount: number }[] {
  return treasuryJournals(t).flatMap(j => j.lines.filter(l => (l.side === 'credit' && l.code !== '1970') || (l.side === 'debit' && l.code === '2400')).map(l => ({ code: l.code, currency: j.currency, amount: l.amount })))
}

/** The rate of a deal as text: 1 unit sold = this many units bought (8 decimals). */
export const dealRate = (sellAmount: number, buyAmount: number) => (buyAmount / sellAmount).toFixed(8).replace(/0+$/, '').replace(/\.$/, '')

// ---------------------------------------------------------------------------------------------------------------------
// Liquidity, exposure and cash flow.
// ---------------------------------------------------------------------------------------------------------------------
export const LIQUID: GlCode[] = ['1010', '1011', '1020', '1030', '1040']
export const OBLIGATIONS: GlCode[] = ['2010', '2020', '2030', '2400']
type Balances = Partial<Record<string, number>>

/**
 * Liquidity of one currency: liquid assets against what the bank owes customers and the card scheme. The ratio is liquid
 * ÷ obligations in percent (null when nothing is owed). Below the minimum is a breach for treasury to act on.
 */
export function liquidity(currency: LedgerCurrency, b: Balances, minimumPct: number) {
  const liquid = LIQUID.reduce((s, c) => s + (b[c] ?? 0), 0)
  const obligations = OBLIGATIONS.reduce((s, c) => s + (b[c] ?? 0), 0)
  const ratioPct = obligations > 0 ? Math.round((liquid / obligations) * 1000) / 10 : null
  return { currency, liquid, obligations, ratioPct, minimumPct, breach: obligations > 0 && liquid * 100 < minimumPct * obligations /* exact, not the rounded ratio */, byAccount: Object.fromEntries(LIQUID.map(c => [c, b[c] ?? 0])) as Record<string, number> }
}

/**
 * Open foreign exchange position per currency (the 1970 balance: positive = the bank is long that currency) and its value
 * in kwacha at the latest approved rate (1 ZMW = rate units of the currency). Kwacha itself is valued 1:1.
 */
export function exposure(positions: Partial<Record<LedgerCurrency, number>>, ratesFromZmw: Partial<Record<LedgerCurrency, string>>) {
  return (Object.entries(positions) as [LedgerCurrency, number][]).filter(([, v]) => v !== 0).map(([c, v]) => {
    const rate = c === 'ZMW' ? 1 : Number(ratesFromZmw[c] ?? NaN)
    const inZmw = Number.isFinite(rate) && rate > 0 ? Math.round(v / rate) : null
    return { currency: c, position: v, rate: c === 'ZMW' ? '1' : ratesFromZmw[c] ?? null, inZmw }
  })
}

/** Money into and out of the liquid accounts per day (Lusaka) and currency. */
export function cashFlow(journals: { currency?: string | null; createdAt: string; lines: { code: string; debit?: number | null; credit?: number | null }[] }[]) {
  const by = new Map<string, { day: string; currency: string; inflow: number; outflow: number }>()
  for (const j of journals) {
    const day = new Date(Date.parse(j.createdAt) + 2 * 3_600_000).toISOString().slice(0, 10), currency = j.currency ?? 'ZMW'
    // Per journal, so a move between two liquid accounts (vault to bank) is neither money in nor money out.
    const net = j.lines.filter(l => (LIQUID as string[]).includes(l.code)).reduce((t, l) => t + (l.debit ?? 0) - (l.credit ?? 0), 0)
    if (!net) continue
    const k = `${day}|${currency}`
    const r = by.get(k) ?? { day, currency, inflow: 0, outflow: 0 }
    if (net > 0) r.inflow += net; else r.outflow -= net
    by.set(k, r)
  }
  return [...by.values()].sort((a, b) => a.day.localeCompare(b.day) || a.currency.localeCompare(b.currency)).map(r => ({ ...r, net: r.inflow - r.outflow }))
}
