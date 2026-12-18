/**
 * Two-step sign-in for staff (Phase 8, privileged access). A staff member signs in with a password, then confirms the
 * session with a code from an authenticator app (or a one-time recovery code). Until the current session is confirmed,
 * the account is treated as having no staff rights at all: every access rule, staff page and staff API refuses it,
 * except the page that enrols or confirms the second step.
 *
 * Confirmation is per session (the Payload session id in the sign-in token), and lasts STAFF_MFA_SESSION_HOURS
 * (default 12, between 1 and 24). Signing out or a new sign-in needs a new code.
 *
 * STAFF_MFA_REQUIRED=false switches the requirement off. It is a break-glass setting for when every super admin has
 * lost their authenticator and recovery codes; leaving it off is a critical finding.
 *
 * This file has no Node-only imports, so access rules can use it anywhere.
 */
type StaffLike = { collection?: string; _sid?: string; mfaEnabledAt?: string | null; mfaSessions?: unknown } | null | undefined

export const mfaRequired = (env: Record<string, string | undefined> = process.env) => env.STAFF_MFA_REQUIRED !== 'false'
export const mfaSessionHours = (env: Record<string, string | undefined> = process.env) => { const n = Number(env.STAFF_MFA_SESSION_HOURS); return Number.isInteger(n) && n >= 1 && n <= 24 ? n : 12 }
export const MFA_MAX_FAILURES = 5
export const MFA_LOCK_MINUTES = 15

export type MfaSession = { sid: string; at: string }
export const sessionsOf = (user: StaffLike): MfaSession[] => (Array.isArray(user?.mfaSessions) ? (user!.mfaSessions as MfaSession[]) : []).filter(s => s && typeof s.sid === 'string' && typeof s.at === 'string')

/** Has this signed-in session been confirmed with a second step (recently enough)? */
export function sessionConfirmed(user: StaffLike, now = Date.now(), env: Record<string, string | undefined> = process.env): boolean {
  if (!user?.mfaEnabledAt || !user._sid) return false
  const since = now - mfaSessionHours(env) * 3_600_000
  return sessionsOf(user).some(s => s.sid === user._sid && Date.parse(s.at) > since && Date.parse(s.at) <= now + 60_000)
}

/** A staff member with full staff rights for this request: an admin whose session passed the second step. */
export function isStaffUser(user: StaffLike, now = Date.now(), env: Record<string, string | undefined> = process.env): boolean {
  if (user?.collection !== 'admins') return false
  return !mfaRequired(env) || sessionConfirmed(user, now, env)
}

/** Signed in as staff, but the second step is still to do (enrol or confirm). */
export const staffPendingMfa = (user: StaffLike, now = Date.now(), env: Record<string, string | undefined> = process.env) =>
  user?.collection === 'admins' && !isStaffUser(user, now, env)

/** Keep the confirmed sessions that are still live, plus this one; at most 20. */
export function withConfirmedSession(user: StaffLike, sid: string, now = Date.now(), env: Record<string, string | undefined> = process.env): MfaSession[] {
  const since = now - mfaSessionHours(env) * 3_600_000
  return [...sessionsOf(user).filter(s => s.sid !== sid && Date.parse(s.at) > since), { sid, at: new Date(now).toISOString() }].slice(-20)
}

export const STAFF_MFA_PAGE = '/staff/security'
export const MFA_PENDING_MESSAGE = 'Confirm your sign-in with your authenticator code first, at /staff/security.'
