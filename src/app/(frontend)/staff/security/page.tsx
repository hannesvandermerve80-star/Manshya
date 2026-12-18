import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import StaffSecurity from '@/components/staff/StaffSecurity'
import { mfaStatus } from '@/lib/staff-mfa-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Staff sign-in security', robots: { index: false, follow: false } }

/** Set up and confirm two-step sign-in for staff; super admins can reset another staff member's set-up. */
export default async function StaffSecurityPage() {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (!user || user.collection !== 'admins') {
    return <main className="mx-auto max-w-2xl px-5 py-20"><h1 className="text-3xl font-semibold">Staff sign-in security</h1><p className="mt-4 text-[var(--muted)]">Sign in to the <a className="underline" href="/admin/login?redirect=%2Fstaff%2Fsecurity">back office</a> first, then return to this page.</p></main>
  }
  return <StaffSecurity initial={mfaStatus(user as never)} />
}
