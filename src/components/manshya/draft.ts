'use client'
/**
 * Keeps a form's draft for one sign-in: when the session ends while a signed-in form is open, its text is held in this
 * tab's session storage with the id of the customer who wrote it. After signing in again, the form restores it only for
 * that same customer, once, and clears it; a different customer never sees it, and it stays for the writer. Nothing is kept beyond this browser tab.
 * Never used for passwords, PINs or card details.
 */
type Stored = { customerId: string; value: unknown }
/** True when the draft was saved. */
export function saveDraft(key: string, customerId: number | string, value: object): boolean {
  try { window.sessionStorage.setItem(`manshya.draft.${key}`, JSON.stringify({ customerId: String(customerId), value } satisfies Stored)); return true } catch { return false }
}
/** The draft for this customer, once. A draft written by someone else is not shown and is kept for them. */
export function takeDraft<T extends object>(key: string, customerId: number | string): Partial<T> | null {
  try {
    const raw = window.sessionStorage.getItem(`manshya.draft.${key}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Stored>
    if (parsed.customerId !== String(customerId)) return null // another customer's draft: left for them
    window.sessionStorage.removeItem(`manshya.draft.${key}`)
    return parsed.value && typeof parsed.value === 'object' ? parsed.value as Partial<T> : null
  } catch { return null }
}
/** Save the draft, then reopen the app on the same screen (sign-in shows first). Returns false, staying put, if it could not be saved. */
export function signInAgain(key: string, customerId: number | string, value: object, tab: string): boolean {
  if (!saveDraft(key, customerId, value)) return false
  window.location.assign(`/app?tab=${encodeURIComponent(tab)}`)
  return true
}

/** Another customer is signed in: keep the draft for the one who wrote it, sign out, and reopen the app to sign in. */
export async function signOutAndBack(key: string, customerId: number | string, value: object, tab: string): Promise<boolean> {
  if (!saveDraft(key, customerId, value)) return false
  // Only reopen once the sign-out has worked; otherwise the caller keeps the form open and says so.
  try { const r = await fetch('/banking/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }); if (!r.ok) return false } catch { return false }
  window.location.assign(`/app?tab=${encodeURIComponent(tab)}`)
  return true
}
