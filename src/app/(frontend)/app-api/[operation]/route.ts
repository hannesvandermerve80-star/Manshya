import { APIError, getPayload } from 'payload'
import config from '@payload-config'
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from '@simplewebauthn/server'
import { appAuth } from '@/lib/app-auth'
import { verifyAppPin, APP_PIN_LOCKED_MESSAGE } from '@/lib/app-pin'
import { clearLocked, hashPin, isLocked, pinProblem, setChallenge, setLocked, takeChallenge } from '@/lib/app-lock'
import { pushPublicKey, pushReady } from '@/lib/push'
import { checkOrigin, rateLimit, readJsonObject } from '@/lib/request-security'
import { cookies } from 'next/headers'
import { DEVICE_COOKIE, NEW_DEVICE_MESSAGE, requireTrustedDevice } from '@/lib/devices'

export const dynamic = 'force-dynamic'
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
type Passkey = { id: string; publicKey: string; counter: number; transports?: string[]; label: string; createdAt: string }
type Context = { params: Promise<{ operation: string }> }
const RP_NAME = 'Manshya Bank'

const rp = (request: Request) => {
  const origin = request.headers.get('origin') ?? ''
  return { origin, id: new URL(origin || request.url).hostname }
}
async function load(userId: number) {
  const payload = await getPayload({ config })
  const user = await payload.findByID({ collection: 'users', id: userId, depth: 0, overrideAccess: true, showHiddenFields: true } as never) as unknown as { id: number; email: string; name: string; appPinHash?: string | null; appPinFails?: number | null; passkeys?: Passkey[] | null; pushEnabled?: boolean | null }
  return { payload, user, passkeys: (Array.isArray(user.passkeys) ? user.passkeys : []) as Passkey[] }
}
const patch = (payload: Awaited<ReturnType<typeof getPayload>>, id: number, data: Record<string, unknown>) => payload.update({ collection: 'users', id, overrideAccess: true, depth: 0, data: data as never })

export async function GET(_request: Request, { params }: Context) {
  try {
    const { operation } = await params
    if (operation === 'push-key') return json({ publicKey: pushPublicKey() })
    if (operation !== 'status') return json({ error: 'Not found.' }, 404)
    const user = await appAuth.currentUser({ allowLocked: true })
    if (!user) return json({ signedIn: false }, 401)
    const { user: u, passkeys } = await load(user.id as number)
    return json({ signedIn: true, locked: await isLocked(user.id), pin: Boolean(u.appPinHash), passkeys: passkeys.map(p => ({ id: p.id, label: p.label, createdAt: p.createdAt })), push: { available: pushReady(), enabled: Boolean(u.pushEnabled) } })
  } catch (error) { console.error('[app-api]', error instanceof Error ? error.message : error); return json({ error: 'Something went wrong.' }, 500) }
}

export async function POST(request: Request, { params }: Context) {
  try {
    checkOrigin(request)
    const { operation } = await params
    rateLimit(request, ['unlock-pin', 'passkey-unlock'].includes(operation) ? 'app-unlock' : 'app-lock')
    const lockedOps = ['unlock-pin', 'passkey-auth-options', 'passkey-unlock']
    const user = await appAuth.currentUser({ allowLocked: lockedOps.includes(operation) })
    if (!user) return json({ error: 'Please sign in again.' }, 401)
    const { payload, user: u, passkeys } = await load(user.id as number)
    const body = await readJsonObject(request)
    const password = typeof body.password === 'string' ? body.password : ''
    const confirm = async () => { try { await appAuth.confirmPassword(u.email, password) } catch { throw new APIError('Your password is not correct.', 403) } }

    if (operation === 'lock') {
      if (!u.appPinHash && !passkeys.length) return json({ error: 'Set a PIN or fingerprint first.' }, 400)
      await setLocked(user.id); return json({ ok: true })
    }
    if (operation === 'pin-set') {
      const problem = pinProblem(body.pin); if (problem) return json({ error: problem }, 400)
      // A new App PIN or fingerprint only from a device the customer has confirmed (account takeover protection).
      await requireTrustedDevice(payload, u.id, (await cookies()).get(DEVICE_COOKIE)?.value)
      await confirm()
      await patch(payload, u.id, { appPinHash: hashPin(body.pin as string), appPinFails: 0 }); return json({ ok: true })
    }
    if (operation === 'pin-remove') { await confirm(); await patch(payload, u.id, { appPinHash: null, appPinFails: 0 }); await clearLocked(); return json({ ok: true }) }

    if (operation === 'unlock-pin') {
      const pin = typeof body.pin === 'string' ? body.pin : ''
      if (!u.appPinHash) return json({ error: 'No PIN is set. Sign in with your password.' }, 400)
      // One serialised attempt budget for unlocking and for authorising Cash Send (src/lib/app-pin.ts).
      try {
        if ((await verifyAppPin(payload, u.id, pin)) === 'ok') { await clearLocked(); return json({ ok: true }) }
      } catch (e) {
        if (e instanceof APIError && e.status === 409) return json({ error: 'No PIN is set. Sign in with your password.' }, 400)
        if (e instanceof APIError) return json({ error: e.message.replace('Your App PIN is not correct.', 'That PIN is not correct.') }, 400)
        throw e
      }
      // Too many guesses: the PIN was removed. The session ends; only the password gets back in.
      await appAuth.logout()
      return json({ error: APP_PIN_LOCKED_MESSAGE, signedOut: true }, 401)
    }

    // ---- passkeys: the phone's own fingerprint or face check ----
    const { origin, id: rpID } = rp(request)
    if (operation === 'passkey-register-options') {
      await requireTrustedDevice(payload, u.id, (await cookies()).get(DEVICE_COOKIE)?.value)
      await confirm()
      const options = await generateRegistrationOptions({ rpName: RP_NAME, rpID, userName: u.email, userDisplayName: u.name, userID: new TextEncoder().encode(String(u.id)), attestationType: 'none', authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' }, excludeCredentials: passkeys.map(p => ({ id: p.id, transports: p.transports as never })) })
      await setChallenge(options.challenge, 'register', u.id); return json(options)
    }
    if (operation === 'passkey-register') {
      const expectedChallenge = await takeChallenge('register', u.id)
      if (!expectedChallenge) return json({ error: 'That took too long. Please try again.' }, 400)
      const result = await verifyRegistrationResponse({ response: body.response as unknown as RegistrationResponseJSON, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true })
      if (!result.verified || !result.registrationInfo) return json({ error: 'Your phone could not confirm that. Please try again.' }, 400)
      const c = result.registrationInfo.credential
      const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 40) : 'This phone'
      await patch(payload, u.id, { passkeys: [...passkeys, { id: c.id, publicKey: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports, label, createdAt: new Date().toISOString() }].slice(-5) })
      return json({ ok: true })
    }
    if (operation === 'passkey-remove') {
      await confirm(); await patch(payload, u.id, { passkeys: passkeys.filter(p => p.id !== body.id) }); return json({ ok: true })
    }
    if (operation === 'passkey-auth-options') {
      if (!passkeys.length) return json({ error: 'No fingerprint or face unlock is set up.' }, 400)
      const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: passkeys.map(p => ({ id: p.id, transports: p.transports as never })) })
      await setChallenge(options.challenge, 'unlock', u.id); return json(options)
    }
    if (operation === 'passkey-unlock') {
      const expectedChallenge = await takeChallenge('unlock', u.id)
      const response = body.response as unknown as AuthenticationResponseJSON
      const key = passkeys.find(p => p.id === response?.id)
      if (!expectedChallenge || !key) return json({ error: 'Could not unlock. Use your PIN instead.' }, 400)
      const result = await verifyAuthenticationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true, credential: { id: key.id, publicKey: Buffer.from(key.publicKey, 'base64url'), counter: key.counter, transports: key.transports as never } })
      if (!result.verified) return json({ error: 'Could not unlock. Use your PIN instead.' }, 400)
      await patch(payload, u.id, { passkeys: passkeys.map(p => (p.id === key.id ? { ...p, counter: result.authenticationInfo.newCounter } : p)) })
      await clearLocked(); return json({ ok: true })
    }

    // ---- push alerts ----
    if (operation === 'push-subscribe') {
      if (!pushReady()) return json({ error: 'Phone alerts are not available yet.' }, 503)
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '', keys = (body.keys ?? {}) as { p256dh?: string; auth?: string }
      if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint) || !keys.p256dh || !keys.auth || keys.p256dh.length > 200 || keys.auth.length > 100) return json({ error: 'That device could not be registered.' }, 400)
      await payload.delete({ collection: 'push-subscriptions', overrideAccess: true, where: { endpoint: { equals: endpoint } } })
      await payload.create({ collection: 'push-subscriptions', overrideAccess: true, depth: 0, data: { owner: u.id, endpoint, p256dh: keys.p256dh, auth: keys.auth } })
      await patch(payload, u.id, { pushEnabled: true }); return json({ ok: true })
    }
    if (operation === 'push-unsubscribe') {
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint : ''
      if (endpoint) await payload.delete({ collection: 'push-subscriptions', overrideAccess: true, where: { and: [{ endpoint: { equals: endpoint } }, { owner: { equals: u.id } }] } })
      const left = await payload.count({ collection: 'push-subscriptions', overrideAccess: true, where: { owner: { equals: u.id } } })
      if (!left.totalDocs) await patch(payload, u.id, { pushEnabled: false })
      return json({ ok: true })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    if (error instanceof APIError) return json({ error: error.message, ...(error.message === NEW_DEVICE_MESSAGE ? { newDevice: true } : {}) }, error.status)
    console.error('[app-api]', error instanceof Error ? error.message : error)
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
}
