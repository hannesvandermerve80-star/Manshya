export const supportTopics = ['General enquiry', 'Application help', 'Business demo', 'Insurance enquiry', 'Complaint', 'Security concern', 'FX quote'] as const
export type SupportValues = { name: string; email: string; topic: string; message: string; consent: boolean; website?: string }
/** accountName: the name comes from the signed-in customer's own account, so any stored name (1 to 100 characters) is accepted, as at sign-up. */
export function validateSupport(data: Partial<SupportValues>, opts: { accountName?: boolean } = {}) {
  const errors: Record<string, string> = {}
  if (typeof data.name !== 'string' || data.name.trim().length < (opts.accountName ? 1 : 2) || data.name.length > 100) errors.name = 'Enter your name (2–100 characters).'
  if (typeof data.email !== 'string' || data.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.email = 'Enter a valid email address.'
  if (!supportTopics.includes(data.topic as typeof supportTopics[number])) errors.topic = 'Choose an enquiry topic.'
  if (typeof data.message !== 'string' || data.message.trim().length < 10 || data.message.length > 3000) errors.message = 'Use between 10 and 3,000 characters.'
  if (data.consent !== true) errors.consent = 'Confirm that we may store this request.'
  return errors
}

/**
 * For a request sent from the app's signed-in forms: why it cannot be accepted under the current session, or null.
 * No session: it ended. A different customer: another tab signed in as someone else, and the form (or a draft restored
 * into it) belongs to the customer who opened it, so it is never sent under another account.
 */
export function signedInFormProblem(user: { id: number | string } | null | undefined, body: { signedIn?: unknown; customerId?: unknown }): { status: 400 | 401 | 409; error: string; signal: 'sessionEnded' | 'wrongCustomer' | 'reload' } | null {
  if (body.signedIn !== true) return null
  if (!user) return { status: 401, error: 'Your session ended. Sign in again to send this.', signal: 'sessionEnded' }
  if (body.customerId === undefined || body.customerId === null || body.customerId === '') return { status: 400, error: 'This form is out of date. Reload the app and try again.', signal: 'reload' }
  if (String(body.customerId) !== String(user.id)) return { status: 409, error: 'You are signed in as someone else now. Sign out, then sign in to the account that wrote this.', signal: 'wrongCustomer' }
  return null
}
