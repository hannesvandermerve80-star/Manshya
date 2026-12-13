'use client'
/**
 * Keeps a form's draft for one sign-in: when the session ends while a signed-in form is open, its text is held in this
 * tab's session storage, the customer signs in again, and the form restores the draft once and clears it. Nothing is
 * kept beyond this browser tab. Never used for passwords, PINs or card details.
 */
export function saveDraft(key: string, value: object) {
  try { window.sessionStorage.setItem(`manshya.draft.${key}`, JSON.stringify(value)) } catch { /* storage unavailable */ }
}
export function takeDraft<T extends object>(key: string): Partial<T> | null {
  try {
    const raw = window.sessionStorage.getItem(`manshya.draft.${key}`)
    if (!raw) return null
    window.sessionStorage.removeItem(`manshya.draft.${key}`)
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed as Partial<T> : null
  } catch { return null }
}
/** Save the draft, then reopen the app on the same screen (the sign-in screen shows first when the session has ended). */
export function signInAgain(key: string, value: object, tab: string) { saveDraft(key, value); window.location.assign(`/app?tab=${encodeURIComponent(tab)}`) }
