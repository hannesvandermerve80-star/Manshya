import type { Metadata } from 'next'
import { phonesText } from '@/lib/market'

export const metadata: Metadata = { title: 'Offline · Manshya Bank', robots: { index: false, follow: false } }
export default function Page() {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#0B1F3A] px-6 text-center text-white">
      <div className="max-w-sm">
        <h1 className="text-3xl font-semibold tracking-[-0.5px]">You are offline</h1>
        <p className="mt-3 text-base leading-7 text-[#c3d2de]">Manshya needs an internet connection to show your balance and keep your money safe. Nothing is stored on this phone. Check your connection and try again.</p>
        <p className="mt-3 text-sm text-[#c3d2de]">Need help? Call {phonesText()}.</p>
        <a href="/app" className="mt-7 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#14C38E] px-6 py-3 text-sm font-semibold text-[#0B1F3A]">Try again</a>
      </div>
    </main>
  )
}
