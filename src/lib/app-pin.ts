import { APIError, type Payload } from 'payload'
import { checkPin } from './pin-hash'

/** Wrong App PINs allowed before the PIN is removed (the same limit as unlocking the app). */
export const MAX_APP_PIN_FAILS = 5

/**
 * Check the App PIN that authorises a transaction. Wrong PINs count toward the same limit as unlocking the app.
 * Returns 'ok', or 'locked' when this wrong PIN reached the limit (the PIN has been removed; the caller signs the
 * customer out). Any other wrong PIN throws with the attempts left.
 */
export async function verifyAppPin(payload: Payload, userId: number | string, pin: unknown): Promise<'ok' | 'locked'> {
  const u = await payload.findByID({ collection: 'users', id: userId, depth: 0, overrideAccess: true, showHiddenFields: true } as never) as unknown as { appPinHash?: string | null; appPinFails?: number | null }
  if (!u.appPinHash) throw new APIError('Set an App PIN first: open Profile and security, then App lock. You confirm Cash Send with it.', 409)
  if (typeof pin === 'string' && /^\d{6}$/.test(pin) && checkPin(pin, u.appPinHash)) {
    if (u.appPinFails) await payload.update({ collection: 'users', id: userId, overrideAccess: true, depth: 0, data: { appPinFails: 0 } as never })
    return 'ok'
  }
  const fails = (u.appPinFails ?? 0) + 1
  if (fails >= MAX_APP_PIN_FAILS) {
    await payload.update({ collection: 'users', id: userId, overrideAccess: true, depth: 0, data: { appPinHash: null, appPinFails: 0 } as never })
    return 'locked'
  }
  await payload.update({ collection: 'users', id: userId, overrideAccess: true, depth: 0, data: { appPinFails: fails } as never })
  const left = MAX_APP_PIN_FAILS - fails
  throw new APIError(`Your App PIN is not correct. ${left} attempt${left === 1 ? '' : 's'} left.`, 401)
}
