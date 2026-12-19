import { APIError, type Payload } from 'payload'
import { BANK_ADMIN_MANAGES, roleOf, type StaffRole } from '@/collections/banking-access'
import { sendEmail } from './notify'
import { MFA_LOCK_MINUTES, MFA_MAX_FAILURES, isStaffUser, mfaRequired, sessionConfirmed, withConfirmedSession } from './staff-mfa'
import { matchTotp, newRecoveryCodes, newTotpSecret, normaliseRecovery, openSecret, otpauthUri, recoveryHash, sealSecret } from './totp'

/**
 * Server side of staff two-step sign-in: set-up, confirming a session, recovery codes, lockout and reset.
 * Secrets are stored sealed (AES-256-GCM); recovery codes as keyed hashes; every event goes to staff-security-events.
 */
type Admin = {
  id: number | string; email?: string; role?: string | null; collection?: string; _sid?: string
  mfaEnabledAt?: string | null; mfaSecret?: string | null; mfaPendingSecret?: string | null; mfaLastStep?: number | null
  mfaRecovery?: unknown; mfaSessions?: unknown; mfaFailures?: number | null; mfaLockedUntil?: string | null
}
type Event = 'mfa-setup-started' | 'mfa-enrolled' | 'mfa-confirmed' | 'mfa-failed' | 'mfa-locked' | 'recovery-used' | 'mfa-reset'

const secretOf = (payload: Payload) => payload.secret
const fresh = async (payload: Payload, id: Admin['id']) => await payload.findByID({ collection: 'admins', id, depth: 0, overrideAccess: true }) as unknown as Admin
const save = (payload: Payload, id: Admin['id'], data: Record<string, unknown>) => payload.update({ collection: 'admins', id, depth: 0, overrideAccess: true, data: data as never })

async function log(payload: Payload, admin: Admin['id'], event: Event, ip: string | null, detail?: string, actor?: Admin['id']) {
  try {
    await payload.create({ collection: 'staff-security-events', overrideAccess: true, depth: 0, data: { admin: admin as number, event, ip: ip ?? undefined, detail, actor: actor as number | undefined } })
  } catch (error) { console.error('[staff-mfa] event not recorded:', error instanceof Error ? error.message : error) }
}
function tell(to: string | undefined, subject: string, text: string) {
  if (!to) return
  void sendEmail({ to, subject, text }).catch(error => console.error('[staff-mfa] email not sent:', error instanceof Error ? error.message : error))
}
function requireAdmin(user: Admin | null | undefined): asserts user is Admin {
  if (!user || user.collection !== 'admins') throw new APIError('Sign in to the back office first.', 401)
  if (!user._sid) throw new APIError('Sign out and sign in again, then confirm your sign-in.', 401)
}
const recoveryOf = (a: Admin) => (Array.isArray(a.mfaRecovery) ? a.mfaRecovery as string[] : []).filter(h => typeof h === 'string')

export function mfaStatus(user: Admin) {
  return {
    required: mfaRequired(),
    enrolled: Boolean(user.mfaEnabledAt),
    confirmed: sessionConfirmed(user as never),
    hasStaffRights: isStaffUser(user as never),
    lockedUntil: user.mfaLockedUntil && Date.parse(user.mfaLockedUntil) > Date.now() ? user.mfaLockedUntil : null,
    recoveryCodesLeft: recoveryOf(user).length,
    role: roleOf({ user: user as never }),
    email: user.email ?? null,
  }
}

/** First set-up only (trust on first use, recorded). Once set up, only a super admin's reset allows a new one. */
export async function startSetup(payload: Payload, user: Admin | null | undefined, ip: string | null) {
  requireAdmin(user)
  const me = await fresh(payload, user.id)
  if (me.mfaEnabledAt) throw new APIError('Two-step sign-in is already set up. If you lost your authenticator, use a recovery code or ask a super admin to reset it.', 409)
  const secret = newTotpSecret()
  await save(payload, me.id, { mfaPendingSecret: sealSecret(secret, secretOf(payload)) })
  await log(payload, me.id, 'mfa-setup-started', ip)
  return { secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri: otpauthUri(secret, me.email ?? String(me.id)) }
}

export async function confirmSetup(payload: Payload, user: Admin | null | undefined, code: string, ip: string | null) {
  requireAdmin(user)
  const me = await fresh(payload, user.id)
  if (me.mfaEnabledAt) throw new APIError('Two-step sign-in is already set up.', 409)
  if (!me.mfaPendingSecret) throw new APIError('Start the set-up first.', 400)
  const secret = openSecret(me.mfaPendingSecret, secretOf(payload))
  const step = matchTotp(secret, code.trim())
  if (step === null) throw new APIError('That code does not match. Check the time on your phone and enter the newest code.', 400)
  const codes = newRecoveryCodes()
  await save(payload, me.id, {
    mfaSecret: me.mfaPendingSecret, mfaPendingSecret: null, mfaEnabledAt: new Date().toISOString(), mfaLastStep: step,
    mfaRecovery: codes.map(c => recoveryHash(c, secretOf(payload))), mfaSessions: withConfirmedSession(me as never, user._sid!), mfaFailures: 0, mfaLockedUntil: null,
  })
  await log(payload, me.id, 'mfa-enrolled', ip)
  tell(me.email, 'Two-step sign-in set up on your Manshya staff account', `Two-step sign-in was set up on your Manshya back-office account${ip ? ` from ${ip}` : ''}. If this was not you, tell a super admin and security straight away.`)
  return { recoveryCodes: codes }
}

/** Confirm this session with an authenticator code or a one-time recovery code. */
export async function confirmSession(payload: Payload, user: Admin | null | undefined, code: string, ip: string | null) {
  requireAdmin(user)
  const me = await fresh(payload, user.id)
  if (!me.mfaEnabledAt || !me.mfaSecret) throw new APIError('Set up two-step sign-in first.', 400)
  if (me.mfaLockedUntil && Date.parse(me.mfaLockedUntil) > Date.now()) throw new APIError(`Too many wrong codes. Try again after ${new Date(me.mfaLockedUntil).toLocaleTimeString('en-GB', { timeZone: 'Africa/Lusaka', hour: '2-digit', minute: '2-digit' })}.`, 429)
  const entered = code.trim()
  const step = /^\d{6}$/.test(entered) ? matchTotp(openSecret(me.mfaSecret, secretOf(payload)), entered, Date.now(), me.mfaLastStep ?? null) : null
  let usedRecovery = false
  let recovery = recoveryOf(me)
  if (step === null && normaliseRecovery(entered).length === 12) {
    const h = recoveryHash(entered, secretOf(payload))
    if (recovery.includes(h)) { recovery = recovery.filter(x => x !== h); usedRecovery = true }
  }
  if (step === null && !usedRecovery) {
    const failures = (me.mfaFailures ?? 0) + 1
    if (failures >= MFA_MAX_FAILURES) {
      const until = new Date(Date.now() + MFA_LOCK_MINUTES * 60_000).toISOString()
      await save(payload, me.id, { mfaFailures: 0, mfaLockedUntil: until })
      await log(payload, me.id, 'mfa-locked', ip, `${MFA_MAX_FAILURES} wrong codes`)
      tell(me.email, 'Your Manshya staff sign-in is locked for 15 minutes', `${MFA_MAX_FAILURES} wrong sign-in codes were entered for your Manshya back-office account${ip ? ` from ${ip}` : ''}. If this was not you, change your password and tell security.`)
      throw new APIError(`Too many wrong codes. Two-step sign-in is locked for ${MFA_LOCK_MINUTES} minutes.`, 429)
    }
    await save(payload, me.id, { mfaFailures: failures })
    await log(payload, me.id, 'mfa-failed', ip)
    throw new APIError('That code does not match. Enter the newest code from your authenticator app.', 400)
  }
  await save(payload, me.id, {
    mfaSessions: withConfirmedSession(me as never, user._sid!), mfaFailures: 0, mfaLockedUntil: null,
    ...(step !== null ? { mfaLastStep: step } : { mfaRecovery: recovery }),
  })
  await log(payload, me.id, usedRecovery ? 'recovery-used' : 'mfa-confirmed', ip, usedRecovery ? `${recovery.length} recovery codes left` : undefined)
  if (usedRecovery) tell(me.email, 'A recovery code was used on your Manshya staff account', `A recovery code was used to sign in to your Manshya back-office account${ip ? ` from ${ip}` : ''}. ${recovery.length} codes are left. If this was not you, tell security straight away.`)
  return { ok: true, recoveryCodesLeft: recovery.length }
}

/** A super admin (with a confirmed session) clears another staff member's set-up, so they set it up again. */
export async function resetMfa(payload: Payload, actor: Admin | null | undefined, targetEmail: string, reason: string, ip: string | null) {
  const actorRole = actor ? roleOf({ user: actor as never }) : null
  if (!actor || (actorRole !== 'super-admin' && actorRole !== 'bank-admin')) throw new APIError('Only a super admin or a bank admin with a confirmed sign-in can reset two-step sign-in.', 403)
  if (reason.trim().length < 10) throw new APIError('Record why (at least 10 characters).', 400)
  const target = (await payload.find({ collection: 'admins', depth: 0, limit: 1, overrideAccess: true, where: { email: { equals: targetEmail.trim().toLowerCase() } } })).docs[0] as unknown as Admin | undefined
  if (!target) throw new APIError('No staff account has that email.', 404)
  if (String(target.id) === String(actor.id)) throw new APIError('Another super admin must reset your own two-step sign-in.', 403)
  // A bank admin resets staff it manages; super admins and bank admins are reset only by a super admin.
  if (actorRole === 'bank-admin' && !BANK_ADMIN_MANAGES.includes(((target as { role?: StaffRole | null }).role ?? 'super-admin') as StaffRole)) throw new APIError('Only a super admin resets the two-step sign-in of a super admin or bank admin.', 403)
  await save(payload, target.id, { mfaEnabledAt: null, mfaSecret: null, mfaPendingSecret: null, mfaLastStep: null, mfaRecovery: [], mfaSessions: [], mfaFailures: 0, mfaLockedUntil: null })
  await log(payload, target.id, 'mfa-reset', ip, reason.trim().slice(0, 300), actor.id)
  tell(target.email, 'Your Manshya staff two-step sign-in was reset', `${actorRole === 'bank-admin' ? 'A bank admin' : 'A super admin'} reset two-step sign-in on your Manshya back-office account. Sign in and set it up again at /staff/security. If you did not ask for this, tell security straight away.`)
  return { ok: true }
}
