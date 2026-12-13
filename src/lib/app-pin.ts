import { APIError, type Payload, type PayloadRequest } from 'payload'
import { inLedgerTransaction } from './ledger'
import { checkPin } from './pin-hash'

/** Wrong App PINs allowed before the PIN is removed (the same limit as unlocking the app). */
export const MAX_APP_PIN_FAILS = 5

/** What the customer is told at the wrong-PIN limit: how to get back in and restore the protection. */
export const APP_PIN_LOCKED_MESSAGE = 'Too many wrong App PINs. You were signed out and your App PIN was removed. Sign in with your password, then set a new App PIN under Security.'
/** The error returned when a transaction's App PIN reached the limit (401: the session has ended). */
export const appPinLockedError = () => new APIError(APP_PIN_LOCKED_MESSAGE, 401)

/**
 * Check the App PIN that authorises a transaction. Wrong PINs count toward the same limit as unlocking the app.
 * Returns 'ok', or 'locked' when this wrong PIN reached the limit (the PIN has been removed; the caller signs the
 * customer out). Any other wrong PIN throws with the attempts left.
 */
export async function verifyAppPin(payload: Payload, userId: number | string, pin: unknown): Promise<'ok' | 'locked'> {
  // Decided under the ledger lock from a fresh read: concurrent attempts are serialised, each wrong PIN counts exactly
  // once, and a correct PIN cannot authorise after another attempt removed the PIN. Errors are raised after the commit.
  const outcome = await inLedgerTransaction(payload, undefined, async req => {
    const r = req as PayloadRequest
    const u = await payload.findByID({ collection: 'users', id: userId, req: r, depth: 0, overrideAccess: true, showHiddenFields: true } as never) as unknown as { appPinHash?: string | null; appPinFails?: number | null }
    if (!u.appPinHash) return { noPin: true as const }
    if (typeof pin === 'string' && /^\d{6}$/.test(pin) && checkPin(pin, u.appPinHash)) {
      if (u.appPinFails) await payload.update({ collection: 'users', id: userId, req: r, overrideAccess: true, depth: 0, data: { appPinFails: 0 } as never })
      return { ok: true as const }
    }
    const fails = (u.appPinFails ?? 0) + 1
    if (fails >= MAX_APP_PIN_FAILS) {
      // The PIN removal and the end of every signed-in session commit together: an interrupted request can never leave
      // the session that reached the limit signed in.
      await payload.update({ collection: 'users', id: userId, req: r, overrideAccess: true, depth: 0, data: { appPinHash: null, appPinFails: 0, sessions: [] } as never })
      return { locked: true as const }
    }
    await payload.update({ collection: 'users', id: userId, req: r, overrideAccess: true, depth: 0, data: { appPinFails: fails } as never })
    return { left: MAX_APP_PIN_FAILS - fails }
  })
  if ('ok' in outcome) return 'ok'
  if ('locked' in outcome) return 'locked'
  if ('noPin' in outcome) throw new APIError('Set an App PIN first: open Profile and security, then App lock. You confirm Cash Send with it.', 409)
  throw new APIError(`Your App PIN is not correct. ${outcome.left} attempt${outcome.left === 1 ? '' : 's'} left.`, 401)
}
