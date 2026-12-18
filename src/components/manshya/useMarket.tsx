'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { MARKET_INFO, MARKET_STORAGE_KEY, guessMarket, isMarket, type Market, type MarketInfo } from '@/lib/market';

type Ctx = { market: Market; info: MarketInfo; setMarket: (m: Market) => void; chosen: boolean }
const MarketContext = createContext<Ctx | null>(null)

function readStored(): Market | null {
  try { const v = window.localStorage.getItem(MARKET_STORAGE_KEY); return isMarket(v) ? v : null } catch { return null }
}

/**
 * The country whose details a visitor sees. The server renders Zambia; in the browser the visitor's saved choice wins,
 * otherwise a guess from their time zone. A choice is kept on this device only.
 */
export function MarketProvider({ children, initial }: { children: ReactNode; initial?: Market | null }) {
  const [market, setState] = useState<Market>(initial ?? 'ZM')
  const [chosen, setChosen] = useState(false)
  useEffect(() => {
    if (initial) return
    const stored = readStored()
    if (stored) { setState(stored); setChosen(true); return }
    try { setState(guessMarket(Intl.DateTimeFormat().resolvedOptions().timeZone)) } catch { /* keep Zambia */ }
  }, [initial])
  useEffect(() => { try { document.documentElement.dataset.market = market } catch { /* ignore */ } }, [market])
  const setMarket = (m: Market) => { setState(m); setChosen(true); try { window.localStorage.setItem(MARKET_STORAGE_KEY, m) } catch { /* storage unavailable: choice lasts for this visit */ } }
  return <MarketContext.Provider value={{ market, info: MARKET_INFO[market], setMarket, chosen }}>{children}</MarketContext.Provider>
}

/** Outside a provider (e.g. a page rendered on its own) this falls back to Zambia. */
export function useMarket(): Ctx {
  return useContext(MarketContext) ?? { market: 'ZM', info: MARKET_INFO.ZM, setMarket: () => undefined, chosen: false }
}

export function MarketSwitch({ className = '' }: { className?: string }) {
  const { market, setMarket } = useMarket()
  return <label className={`inline-flex items-center gap-2 text-sm ${className}`}>
    <span className="sr-only">Country</span>
    <select aria-label="Choose your country" className="min-h-11 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 text-sm font-medium" value={market} onChange={e => { if (isMarket(e.target.value)) setMarket(e.target.value) }}>
      <option value="ZA">South Africa</option>
      <option value="ZM">Zambia</option>
    </select>
  </label>
}
