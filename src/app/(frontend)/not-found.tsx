import Link from "next/link"

/**
 * Custom not-found page for the frontend.
 * This renders when `notFound()` is called from any page in the (frontend) route group.
 *
 * Customize this component to match your app's design and provide helpful navigation.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-2xl flex-col items-center justify-center px-8 py-16 text-center text-[#0B1F3A]">
      <p className="mb-5 text-sm font-semibold tracking-widest text-[#087453]">MANSHYA · 404</p>
      <h1 className="text-3xl font-semibold tracking-tight">A little off the beaten path.</h1>
      <p className="mt-4 text-[#52616c]">
        The page you&apos;re looking for doesn&apos;t exist or has been moved.
      </p>
      <Link
        className="mt-6 min-h-12 rounded-xl bg-[#14C38E] px-6 py-3 font-semibold text-[#0B1F3A]"
        href="/"
      >
        &larr; Back to Home
      </Link>
    </main>
  )
}
