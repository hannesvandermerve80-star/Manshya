import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { addNotification } from './alerts'
import { messages } from './customer-messages'
import { checkDirectors } from './directors'
import { generateAccountNumber } from './ledger'
import { allowedCurrencies, currencyOf, isCurrency, jurisdictionOf } from './currency'

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/**
 * A signed-in customer requests another Everyday or Business account. Their existing, verified details are reused:
 * only the password is asked (confirmPassword), plus the business name, registration number and other directors for
 * a Business account. The request must come from the customer who opened the form (customerId), so a form left open
 * while another customer signs in can never attach its details to them.
 */
export async function openAccount(payload: Payload, user: User, body: Record<string, unknown>, confirmPassword: () => Promise<void>): Promise<{ status: number; body: Record<string, unknown> }> {
  const type = String(body.type)
  if (type !== 'Everyday' && type !== 'Business') return { status: 400, body: { error: 'Choose Everyday or Business. Open a Savings plan from the Save screen.' } }
  const errors: Record<string, string> = {}
  // Currency: the customer's home currency unless they choose another their country allows. Fixed for the account's life.
  const allowed = allowedCurrencies(jurisdictionOf(user.jurisdiction))
  const currency = body.currency === undefined || body.currency === '' ? allowed[0] : body.currency
  if (!isCurrency(currency) || !allowed.includes(currency)) return { status: 400, body: { error: 'Choose a currency.', errors: { currency: 'Not available for your country.' } } }
  const businessName = text(body.businessName, 120), registrationNumber = text(body.registrationNumber, 30)
  if (type === 'Business') {
    if (businessName.length < 2) errors.businessName = 'Enter your business name.'
    if (!/^[A-Za-z0-9][A-Za-z0-9 /-]{3,29}$/.test(registrationNumber)) errors.registrationNumber = 'Enter the registration number from your registration certificate (4 to 30 letters, numbers, spaces, / or -).'
    Object.assign(errors, checkDirectors(body.directors).errors)
    if (Object.keys(errors).length) return { status: 400, body: { error: 'Check the highlighted fields.', errors } }
  }
  // A form opened by one customer is never sent under another (another tab may have signed in as someone else). A form
  // from an older app version carries no customer id: it is refused, so it cannot bypass this check.
  if (body.customerId === undefined || body.customerId === null || body.customerId === '') return { status: 400, body: { error: 'This form is out of date. Reload the app and try again.', reload: true } }
  if (String(body.customerId) !== String(user.id)) return { status: 409, body: { error: 'You are signed in as someone else now. Sign out, then sign in to the account that opened this form.', wrongCustomer: true } }
  await confirmPassword()
  const all = await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 20, sort: 'createdAt', where: { and: [{ owner: { equals: user.id } }, { status: { not_in: ['closed', 'declined'] } }] } })
  const primary = all.docs.find(a => ['approved', 'active'].includes(a.status ?? ''))
  if (!primary) return { status: 409, body: { error: 'Your first account must be approved before you can open another.' } }
  const same = all.docs.filter(a => currencyOf(a.currency) === currency)
  const inCurrency = currency === 'ZMW' ? '' : ` in ${currency}`
  if (same.some(a => a.type === type)) return { status: 409, body: { error: `You already have ${type === 'Business' ? 'a Business' : 'an Everyday'} account${inCurrency}.` } }
  if (same.length >= 3) return { status: 409, body: { error: `You already have three accounts${inCurrency}. That is the most we offer.` } }
  const created = await payload.create({ collection: 'accounts', overrideAccess: true, depth: 0, context: { ledger: true }, data: { accountNumber: await generateAccountNumber(payload), owner: user.id, currency, application: typeof primary.application === 'number' ? primary.application : undefined, type, status: 'pending-approval', openedInApp: true, ...(type === 'Business' ? { businessName, registrationNumber, nickname: businessName.slice(0, 60), directors: checkDirectors(body.directors).directors.map(d => ({ fullName: d.fullName, idNumber: d.idNumber, phone: d.phone || undefined })) } : {}) } })
  await addNotification(payload, undefined, user.id, `${type} account requested`, `Your ${type.toLowerCase()} account ${created.accountNumber} is with our team. We will tell you here and by email when it is approved.`, 'account')
  // The number of directors saved, so the app can confirm none were lost.
  const savedDirectors = Array.isArray((created as { directors?: unknown[] }).directors) ? (created as { directors: unknown[] }).directors.length : 0
  return { status: 200, body: { ok: true, accountNumber: created.accountNumber, directors: savedDirectors, message: messages.accountRequested(type) } }
}
