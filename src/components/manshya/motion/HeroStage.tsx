'use client'
import { useMarket } from '../useMarket'
import { useCallback, useState } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import visaArt from '../assets/hero-visa.png'

const Hero3D = dynamic(() => import('./Hero3D'), { ssr: false })

/** Static CSS card shown when WebGL is unavailable, so the hero never looks empty. */
function FallbackCard() {
  return <div className="absolute inset-0 grid place-items-center"><Image src={visaArt} alt="" width={1100} height={695} priority className="h-auto w-[92%] max-w-[560px]" /></div>
}

export default function HeroStage() {
  const { info: m } = useMarket()
  const [failed, setFailed] = useState(false), fail = useCallback(() => setFailed(true), [])
  return <div data-hero-stage className="relative mx-auto h-[400px] w-full max-w-[640px] sm:h-[520px] lg:h-[560px]" role="img" aria-label="Illustration of a floating Manshya banking card. The card is not yet issued.">
    <div className="mx-halo absolute left-1/2 top-1/2 h-[78%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full" />
    {failed ? <FallbackCard /> : <Hero3D onFail={fail} />}
    <div data-parallax="-40" className="mx-chip absolute right-0 top-[10%] flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)]/90 px-4 py-3 shadow-xl backdrop-blur sm:right-3"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#e2f8ed] text-[#067554]">✓</span><div className="text-[11px] leading-4"><b className="block text-xs">Payment received</b><span className="text-[var(--muted)]">+{m.symbol} 1,250.00</span></div></div>
    <div data-parallax="30" className="mx-chip absolute bottom-[8%] left-0 flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)]/90 px-4 py-3 shadow-xl backdrop-blur sm:left-3" style={{ animationDelay: '1.4s' }}><span className="h-2 w-2 rounded-full bg-[#14C38E]" /><div className="text-[11px] leading-4"><b className="block text-xs">Applications are open</b><span className="text-[var(--muted)]">South Africa and Zambia</span></div></div>
  </div>
}
