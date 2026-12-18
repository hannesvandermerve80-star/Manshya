'use client'
import { useCallback, useState } from 'react'
import dynamic from 'next/dynamic'
import { RateStrip } from '../FxExchange'

const Globe3D = dynamic(() => import('./Globe3D'), { ssr: false })
export default function PaymentsVisual() {
  const [failed, setFailed] = useState(false), fail = useCallback(() => setFailed(true), [])
  return <div className="space-y-5">
    <div className="relative h-[340px] overflow-hidden rounded-3xl bg-[#0B1F3A] sm:h-[420px]" role="img" aria-label="Illustration of a globe with payment routes from South Africa and Zambia to cities around the world. Request a quote to send money abroad.">
      <div className="mx-grid-bg pointer-events-none absolute inset-0 opacity-40" />
      {failed ? <div className="absolute inset-0 grid place-items-center text-6xl text-[#35d6a2]/60">◍</div> : <Globe3D onFail={fail} />}
      
    </div>
    <RateStrip />
  </div>
}
