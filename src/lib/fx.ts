/** Indicative foreign-exchange reference rates. Mid-market only: not an offer to deal, and no money moves from here. */
export const fxCurrencies = [
  ['ZMW', 'Zambian kwacha'], ['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'British pound'], ['ZAR', 'South African rand'],
  ['CNY', 'Chinese yuan'], ['AED', 'UAE dirham'], ['INR', 'Indian rupee'], ['KES', 'Kenyan shilling'], ['TZS', 'Tanzanian shilling'],
  ['BWP', 'Botswana pula'], ['MWK', 'Malawian kwacha'], ['CDF', 'Congolese franc'], ['NAD', 'Namibian dollar'], ['MZN', 'Mozambican metical'],
] as const
export type FxCode = typeof fxCurrencies[number][0]
export type FxSnapshot = { updatedAt: string; fetchedAt: string; stale: boolean; usdRates: Record<string, number> }

const SOURCE = process.env.FX_RATES_URL || 'https://open.er-api.com/v6/latest/USD'
const FRESH_MS = 30 * 60 * 1000
const MAX_STALE_MS = 6 * 60 * 60 * 1000
let cache: { at: number; updatedAt: string; usdRates: Record<string, number> } | null = null
let inflight: Promise<void> | null = null

async function refresh() {
  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
  if (!response.ok) throw new Error(`Rate source returned ${response.status}`)
  const body = await response.json() as { result?: string; time_last_update_utc?: string; rates?: Record<string, unknown> }
  if (body.result !== 'success' || !body.rates) throw new Error('Rate source returned no rates')
  const usdRates: Record<string, number> = {}
  for (const [code] of fxCurrencies) { const v = body.rates[code]; if (typeof v === 'number' && Number.isFinite(v) && v > 0) usdRates[code] = v }
  if (!usdRates.USD || !usdRates.ZMW) throw new Error('Rate source is missing USD or ZMW')
  const parsed = body.time_last_update_utc ? new Date(body.time_last_update_utc) : null
  cache = { at: Date.now(), updatedAt: (parsed && !Number.isNaN(+parsed) ? parsed : new Date()).toISOString(), usdRates }
}

/** Returns the latest snapshot, refreshing at most every 30 minutes. Falls back to a recent snapshot (marked stale) and never invents rates. */
export async function getFxSnapshot(): Promise<FxSnapshot | null> {
  if (!cache || Date.now() - cache.at > FRESH_MS) {
    inflight ??= refresh().catch(() => undefined).finally(() => { inflight = null })
    await inflight
  }
  if (!cache || Date.now() - cache.at > MAX_STALE_MS) return null
  return { updatedAt: cache.updatedAt, fetchedAt: new Date(cache.at).toISOString(), stale: Date.now() - cache.at > FRESH_MS, usdRates: cache.usdRates }
}

/** Units of `to` per one unit of `from`, from USD-based rates. */
export function crossRate(usdRates: Record<string, number>, from: string, to: string): number | null {
  const f = usdRates[from], t = usdRates[to]
  return f && t ? t / f : null
}
