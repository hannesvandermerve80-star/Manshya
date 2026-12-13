import 'server-only'
import { cancelCashCode, createCashSend } from './staff-money'
import { createHmac, randomUUID } from 'node:crypto'
import { cashOutLimitNgwee, cashSendHours, withdrawalPinProblem } from './cash-code'
import { rateLimitSubject } from './rate-limit'
import { cardNetworks, cardProgramme } from './card-processor'
import { atmHash } from './atm'
import { APIError, type Payload } from 'payload'
import type { User } from '@/payload-types'
import { appAuth } from './app-auth'
import { readJsonObject } from './request-security'
import { addNotification, emailAlert } from './alerts'
import { checkOtp, otpRequired, sendOtp, verifyOtp } from './otp'
import { createHeldRequest, generateAccountNumber, heldAmountFor, isBankingLive, limits, loanOutstanding, postLoanRepayment, raiseFlag, requireBankingLive, riskLimits } from './ledger'
import { formatMoney, isValidAccountNumber, maskName, parseKwacha } from './money'
import { checkBankDetails } from './banks'
import { payoutInstruction, replaceBeneficiary, retireBeneficiary, savedBeneficiary, transferTarget } from './beneficiaries'
import { verifyAppPin } from './app-pin'
export { payoutInstruction, savedBeneficiary, transferTarget }
import { COMMITMENT_PHRASE, COMMITMENT_TERMS_VERSION, commitmentFeeNgwee } from './commitment'
import { paymentCategories } from '../collections/BillPayments'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const ZM_PHONE = /^\+260[0-9]{9}$/

async function confirm(user: User, body: Record<string, unknown>) {
  const password = typeof body.password === 'string' ? body.password : ''
  if (!password || password.length > 128) throw new APIError('Enter your password to confirm.', 400)
  try { await appAuth.confirmPassword(user.email, password) } catch { throw new APIError('Your password could not be verified.', 401) }
}
/** Authorise a transaction with the App PIN; at the wrong-PIN limit the PIN is removed and the customer signed out. */
async function confirmAppPin(payload: Payload, user: User, pin: unknown) {
  if ((await verifyAppPin(payload, user.id, pin)) === 'locked') {
    await appAuth.logout()
    throw new APIError('Too many wrong App PINs. Your App PIN was removed and you were signed out. Sign in with your password and set a new App PIN.', 401)
  }
}

async function activeAccounts(payload: Payload, user: User) {
  return (await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 20, sort: 'createdAt', where: { and: [{ owner: { equals: user.id } }, { status: { equals: 'active' } }] } })).docs
}
/** The account money leaves from: the one named, or the customer's first non-savings account. */
export async function spendingAccount(payload: Payload, user: User, accountNumber?: unknown) {
  const accounts = await activeAccounts(payload, user)
  const chosen = typeof accountNumber === 'string' && accountNumber ? accounts.find(a => a.accountNumber === accountNumber.replace(/\s/g, '')) : accounts.find(a => a.type !== 'Savings')
  if (!chosen) throw new APIError('Your account must be active to do this. Make your first deposit to activate it.', 409)
  return chosen
}

export const readOperations = ['beneficiaries', 'cards', 'notifications', 'bills', 'schedules', 'loans', 'profile-info', 'confirmation-letter', 'cashouts']
export const postOperations = ['reset-request', 'reset-confirm', 'open-savings', 'savings-update', 'savings-lock', 'beneficiary-save', 'beneficiary-delete', 'bill-pay', 'loan-apply', 'schedule-create', 'schedule-cancel', 'card-request', 'card-action', 'notifications-read', 'prefs-save', 'address-save', 'contact-change-send', 'contact-change-verify', 'commitment-accept', 'cash-send', 'atm-lookup', 'atm-approve', 'cashout-cancel', 'loan-repay', 'proof-of-payment', 'account-open']

export async function handleRead(operation: string, payload: Payload, user: User) {
  const own = { owner: { equals: user.id } }
  if (operation === 'beneficiaries') {
    const rows = await payload.find({ collection: 'beneficiaries', overrideAccess: false, user, depth: 0, limit: 100, sort: 'name', where: { and: [own, { removedAt: { exists: false } }] } })
    return json({ beneficiaries: rows.docs.map(b => ({ id: b.id, name: b.name, nickname: b.nickname ?? null, kind: b.kind, accountNumber: b.accountNumber ?? null, holderName: b.holderName ?? null, details: b.details ?? null, country: b.country ?? null, bankCode: b.bankCode ?? null, bankName: b.bankName ?? null, bankAccountNumber: b.bankAccountNumber ?? null, createdAt: b.createdAt })) })
  }
  if (operation === 'loans') {
    const rows = await payload.find({ collection: 'loan-applications', overrideAccess: false, user, depth: 0, limit: 20, sort: '-createdAt', where: own })
    const loans = await Promise.all(rows.docs.map(async l => {
      const live = l.status === 'disbursed' || l.status === 'repaid'
      const outstanding = live && l.totalRepayable ? await loanOutstanding(payload, undefined, l.reference ?? '', l.totalRepayable) : null
      return { id: l.id, reference: l.reference, amount: l.amount, termMonths: l.termMonths, purpose: l.purpose, status: l.status, staffNote: l.staffNote ?? null, createdAt: l.createdAt, interestRatePct: live ? l.interestRatePct ?? null : null, monthlyInstalment: live ? l.monthlyInstalment ?? null : null, totalRepayable: live ? l.totalRepayable ?? null : null, outstanding, disbursedAt: live ? l.disbursedAt ?? null : null }
    }))
    return json({ loans })
  }
  if (operation === 'schedules') {
    const rows = await payload.find({ collection: 'scheduled-transfers', overrideAccess: false, user, depth: 1, limit: 50, sort: '-createdAt', where: own })
    return json({ schedules: rows.docs.map(r => ({ id: r.id, toAccountNumber: r.toAccountNumber, amount: r.amount, narrative: r.narrative ?? null, frequency: r.frequency, nextRunAt: r.nextRunAt, endsAt: r.endsAt ?? null, status: r.status, lastRunAt: r.lastRunAt ?? null, lastResult: r.lastResult ?? null, fromAccountNumber: typeof r.account === 'object' ? r.account.accountNumber : null })) })
  }
  if (operation === 'cards') {
    const rows = await payload.find({ collection: 'cards', overrideAccess: false, user, depth: 1, limit: 10, sort: '-createdAt', where: own })
    return json({ cards: rows.docs.map(c => ({ id: c.id, reference: c.reference, status: c.status, network: c.network ?? 'visa', last4: c.last4 ?? null, expiry: c.expiry ?? null, onlineEnabled: c.onlineEnabled !== false, internationalEnabled: c.internationalEnabled === true, contactlessEnabled: c.contactlessEnabled !== false, dailyLimit: c.dailyLimit ?? null, deliveryNote: c.deliveryNote ?? null, accountNumber: typeof c.account === 'object' ? c.account.accountNumber : null })), programmeConnected: cardProgramme().connected, networks: cardNetworks })
  }
  if (operation === 'cashouts') {
    const rows = await payload.find({ collection: 'cash-out-codes', overrideAccess: false, user, depth: 0, limit: 20, sort: '-createdAt', where: own })
    return json({ limit: cashOutLimitNgwee(), hours: cashSendHours(), codes: rows.docs.map(r => ({ id: r.id, reference: r.reference, amount: r.amount, status: r.status === 'ready' && new Date(r.expiresAt).getTime() < Date.now() ? 'expired' : r.status, expiresAt: r.expiresAt, createdAt: r.createdAt, collectedAt: r.collectedAt ?? null })) })
  }
  if (operation === 'confirmation-letter') {
    const issuedAt = new Date().toISOString()
    const rows = await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 10, sort: 'createdAt', where: { and: [own, { status: { in: ['approved', 'active'] } }] } })
    const live = isBankingLive()
    const joinAddress = (...p: (string | null | undefined)[]) => p.map(x => (x ?? '').trim()).filter(Boolean).join(', ')
    const profileAddress = joinAddress(user.contactAddress, user.contactCity, user.contactProvince)
    const addressFor = async (a: (typeof rows.docs)[number]) => {
      if (profileAddress) return profileAddress
      const id = typeof a.application === 'object' ? a.application?.id : a.application
      if (!id) return ''
      const app = await payload.findByID({ collection: 'applications', id, overrideAccess: true, depth: 0 }).catch(() => null)
      return app ? joinAddress(app.address, app.city, app.province) : ''
    }
    const addresses = await Promise.all(rows.docs.map(addressFor))
    return json({ live, issuedAt, letters: rows.docs.map((a, i) => ({ address: addresses[i],  accountNumber: a.accountNumber, type: a.type, currency: a.currency ?? 'ZMW', status: a.status, holderName: user.name, openedAt: a.createdAt, commitmentPaidAt: a.commitmentPaidAt ?? null, reference: `MSH-CL-${createHmac('sha256', payload.secret).update(`letter:${a.accountNumber}:${issuedAt.slice(0, 10)}`).digest('hex').slice(0, 10).toUpperCase()}` })) })
  }
  if (operation === 'notifications') {
    const [rows, unread] = await Promise.all([
      payload.find({ collection: 'notifications', overrideAccess: false, user, depth: 0, limit: 40, sort: '-createdAt', where: own }),
      payload.count({ collection: 'notifications', overrideAccess: false, user, where: { and: [own, { readAt: { exists: false } }] } }),
    ])
    return json({ unread: unread.totalDocs, notifications: rows.docs.map(n => ({ id: n.id, title: n.title, body: n.body, kind: n.kind, createdAt: n.createdAt, read: Boolean(n.readAt) })) })
  }
  if (operation === 'bills') {
    const rows = await payload.find({ collection: 'bill-payments', overrideAccess: false, user, depth: 0, limit: 20, sort: '-createdAt', where: own })
    return json({ payments: rows.docs.map(b => ({ id: b.id, reference: b.reference, category: b.category, biller: b.biller, customerReference: b.customerReference, amount: b.amount, status: b.status, staffNote: b.staffNote ?? null, createdAt: b.createdAt })) })
  }
  const profile = await payload.findByID({ collection: 'users', id: user.id, overrideAccess: false, user, depth: 0 })
  return json({ profile: { name: profile.name, email: profile.email, phone: profile.verifiedPhone ?? null, address: profile.contactAddress ?? '', city: profile.contactCity ?? '', province: profile.contactProvince ?? '', emailAlerts: profile.emailAlerts !== false, marketingConsent: profile.marketingConsent === true, lowBalanceThreshold: profile.lowBalanceThreshold ?? 10000 } })
}

/** Operations that need no login. They always answer the same way so they cannot be used to discover who has an account. */
export async function handlePublic(operation: string, request: Request, payload: Payload) {
  const body = await readJsonObject(request)
  const email = text(body.email, 254).toLowerCase()
  if (!otpRequired()) return json({ error: 'Password reset by emailed code is not available right now. Please call +260 955 548 500 and we will help you after confirming your identity.' }, 503)
  if (operation === 'reset-request') {
    try {
      const found = (await payload.find({ collection: 'users', overrideAccess: true, depth: 0, limit: 1, where: { email: { equals: email } } })).docs[0]
      if (found) await sendOtp(payload, found.id, 'email', found.email)
    } catch (error) { console.error('[reset-request]', error instanceof Error ? error.message : error) }
    return json({ ok: true, message: 'If an account exists for that email, we have sent a 6-digit code to it.' })
  }
  const code = text(body.code, 12).replace(/\s/g, ''), next = typeof body.newPassword === 'string' ? body.newPassword : ''
  if (next.length < 12 || next.length > 128) return json({ error: 'Choose a password between 12 and 128 characters.', errors: { newPassword: 'Use 12–128 characters.' } }, 400)
  const found = (await payload.find({ collection: 'users', overrideAccess: true, depth: 0, limit: 1, where: { email: { equals: email } } })).docs[0]
  if (!found) return json({ error: 'That code is not correct or has expired.' }, 400)
  try { await checkOtp(payload, found.id, 'email', found.email, code) } catch { return json({ error: 'That code is not correct or has expired.' }, 400) }
  await payload.update({ collection: 'users', id: found.id, overrideAccess: true, depth: 0, data: { password: next, loginAttempts: 0, lockUntil: null, sessions: [] } })
  await addNotification(payload, undefined, found.id, 'Password changed', 'Your password was reset using an emailed code. All other sessions were signed out.', 'security')
  void emailAlert(payload, found.id, 'Your password was reset', 'Your Manshya password was reset using a code sent to this email address.', true)
  return json({ ok: true })
}

export async function handlePost(operation: string, request: Request, payload: Payload, user: User) {
  const body = await readJsonObject(request)
  const owner = { owner: { equals: user.id } }

  if (operation === 'commitment-accept') {
    if (body.understood !== true || text(body.typed, 30).toUpperCase() !== COMMITMENT_PHRASE) return json({ error: `Tick the box and type ${COMMITMENT_PHRASE} to confirm you have read this.`, errors: { typed: `Type ${COMMITMENT_PHRASE}.` } }, 400)
    await confirm(user, body)
    const account = (await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 1, sort: 'createdAt', where: { and: [owner, { type: { not_equals: 'Savings' } }] } })).docs[0]
    if (!account || !['approved', 'active'].includes(account.status ?? '')) return json({ error: 'Your application must be approved before you can pay the founding commitment fee.' }, 409)
    if (account.commitmentAcceptedAt) return json({ ok: true })
    await payload.update({ collection: 'accounts', id: account.id, overrideAccess: true, depth: 0, context: { ledger: true }, data: { commitmentAcceptedAt: new Date().toISOString(), commitmentTermsVersion: COMMITMENT_TERMS_VERSION } })
    await addNotification(payload, undefined, user.id, 'Founding commitment terms accepted', `You confirmed that the ${formatMoney(commitmentFeeNgwee())} founding commitment fee is non-refundable and that it does not activate your account. Pay it using your account number ${account.accountNumber} as the reference.`, 'account')
    return json({ ok: true })
  }

  if (operation === 'notifications-read') {
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is number => Number.isInteger(x)).slice(0, 100) : null
    const rows = await payload.find({ collection: 'notifications', overrideAccess: false, user, depth: 0, limit: 200, pagination: false, where: { and: [owner, { readAt: { exists: false } }, ...(ids ? [{ id: { in: ids } }] : [])] } })
    const now = new Date().toISOString()
    for (const row of rows.docs) await payload.update({ collection: 'notifications', id: row.id, overrideAccess: true, depth: 0, data: { readAt: now } })
    return json({ ok: true })
  }

  if (operation === 'prefs-save') {
    const threshold = body.lowBalanceThreshold === undefined || body.lowBalanceThreshold === '' ? 0 : parseKwacha(body.lowBalanceThreshold) ?? -1
    if (threshold < 0) return json({ error: 'Enter the low balance alert level in kwacha.', errors: { lowBalanceThreshold: 'Enter a valid amount.' } }, 400)
    await payload.update({ collection: 'users', id: user.id, overrideAccess: true, depth: 0, data: { emailAlerts: body.emailAlerts !== false, marketingConsent: body.marketingConsent === true, lowBalanceThreshold: threshold } })
    return json({ ok: true })
  }

  if (operation === 'address-save') {
    await confirm(user, body)
    const address = text(body.address, 200), city = text(body.city, 100), province = text(body.province, 100)
    const errors: Record<string, string> = {}
    if (address.length < 5) errors.address = 'Enter your residential address.'
    if (city.length < 2) errors.city = 'Enter your town or city.'
    if (province.length < 2) errors.province = 'Enter your province.'
    if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    await payload.update({ collection: 'users', id: user.id, overrideAccess: true, depth: 0, data: { contactAddress: address, contactCity: city, contactProvince: province } })
    await addNotification(payload, undefined, user.id, 'Address changed', 'Your residential address was updated.', 'security')
    void emailAlert(payload, user.id, 'Your address was changed', 'Your residential address on your Manshya profile was changed.', true)
    return json({ ok: true })
  }

  if (operation === 'contact-change-send' || operation === 'contact-change-verify') {
    const kind = body.kind === 'email' ? 'email' : body.kind === 'phone' ? 'phone' : null
    if (!kind) return json({ error: 'Choose email or phone.' }, 400)
    const value = kind === 'email' ? text(body.value, 254).toLowerCase() : text(body.value, 20).replace(/[ ()-]/g, '')
    if (kind === 'email' ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) : !ZM_PHONE.test(value)) return json({ error: kind === 'email' ? 'Enter a valid email address.' : 'Use +260 followed by 9 digits.' }, 400)
    if (operation === 'contact-change-send') {
      await confirm(user, body)
      if (kind === 'email') {
        const taken = await payload.count({ collection: 'users', overrideAccess: true, where: { email: { equals: value } } })
        if (taken.totalDocs) return json({ error: 'That email address cannot be used.' }, 400)
      }
      if (!otpRequired()) {
        // Codes are switched off: the password is the only check, and the new contact is NOT marked as verified.
        const previous = user.email
        await payload.update({ collection: 'users', id: user.id, overrideAccess: true, depth: 0, data: kind === 'email' ? { email: value } : { verifiedPhone: value } })
        await addNotification(payload, undefined, user.id, kind === 'email' ? 'Email address changed' : 'Mobile number changed', `Your ${kind === 'email' ? 'email address' : 'mobile number'} was changed (not confirmed with a code).`, 'security')
        void emailAlert(payload, user.id, kind === 'email' ? 'Your email address was changed' : 'Your mobile number was changed', `The ${kind === 'email' ? 'email address' : 'mobile number'} on your Manshya profile was changed.`, true)
        if (kind === 'email' && previous !== value) void import('./notify').then(m => m.notifyEmail(previous, 'Manshya: your email address was changed', `The email address on your Manshya login was changed to ${value}. If this was not you, call +260 955 548 500 immediately.`))
        return json({ ok: true, applied: true })
      }
      await sendOtp(payload, user.id, kind, value)
      return json({ ok: true })
    }
    const previousEmail = user.email
    if (!otpRequired()) return json({ ok: true })
    await verifyOtp(payload, user.id, kind, value, text(body.code, 12).replace(/\s/g, ''))
    if (kind === 'email') await payload.update({ collection: 'users', id: user.id, overrideAccess: true, depth: 0, data: { email: value } })
    await addNotification(payload, undefined, user.id, kind === 'email' ? 'Email address changed' : 'Mobile number changed', `Your ${kind === 'email' ? 'email address' : 'mobile number'} was changed and confirmed with a code.`, 'security')
    void emailAlert(payload, user.id, kind === 'email' ? 'Your email address was changed' : 'Your mobile number was changed', `The ${kind === 'email' ? 'email address' : 'mobile number'} on your Manshya profile was changed.`, true)
    if (kind === 'email' && previousEmail !== value) void import('./notify').then(m => m.notifyEmail(previousEmail, 'Manshya: your email address was changed', `The email address on your Manshya login was changed to ${value}. If this was not you, call +260 955 548 500 immediately.`))
    return json({ ok: true })
  }

  if (operation === 'beneficiary-delete') {
    const id = Number(body.id)
    const row = Number.isInteger(id) ? (await payload.find({ collection: 'beneficiaries', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { id: { equals: id } }, { removedAt: { exists: false } }] } })).docs[0] : null
    if (!row) return json({ error: 'Beneficiary not found.' }, 404)
    // Removing a payee is a security change: it needs the password, like adding or editing one.
    await confirm(user, body)
    // Removing someone also cancels the scheduled payments to them (in the same transaction).
    const cancelled = await retireBeneficiary(payload, user.id, row)
    if (cancelled === null) return json({ error: 'Beneficiary not found.' }, 404)
    await addNotification(payload, undefined, user.id, 'Beneficiary removed', `${row.name} was removed from your beneficiaries${cancelled ? ` and ${cancelled} scheduled payment${cancelled === 1 ? '' : 's'} to them ${cancelled === 1 ? 'was' : 'were'} cancelled` : ''}. If this was not you, call +260 955 548 500.`, 'security')
    return json({ ok: true, cancelledSchedules: cancelled })
  }
  if (operation === 'beneficiary-save') {
    const kind = String(body.kind ?? ''), name = text(body.name, 80), nickname = text(body.nickname, 40)
    if (!['manshya', 'bank-account', 'mobile-money'].includes(kind)) return json({ error: 'Choose the kind of beneficiary.' }, 400)
    const errors: Record<string, string> = {}
    if (name.length < 2) errors.name = 'Enter the beneficiary\'s full name.'
    const data: Record<string, unknown> = { owner: user.id, name, kind, nickname: nickname || null }
    if (kind === 'manshya') {
      const number = text(body.accountNumber, 20).replace(/\s/g, '')
      if (!isValidAccountNumber(number)) errors.accountNumber = 'Check the account number. It does not look right.'
      else {
        const account = (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 1, limit: 1, where: { and: [{ accountNumber: { equals: number } }, { status: { equals: 'active' } }] } })).docs[0]
        if (!account) errors.accountNumber = 'No active Manshya account matches that number.'
        else if ((typeof account.owner === 'object' ? account.owner.id : account.owner) === user.id) errors.accountNumber = 'That is your own account. Move money between your accounts without saving a beneficiary.'
        else { data.accountNumber = number; data.holderName = maskName(typeof account.owner === 'object' ? account.owner.name : null) }
      }
    } else if (kind === 'bank-account') {
      const checked = checkBankDetails({ country: body.country, bankCode: body.bankCode, accountNumber: body.bankAccountNumber })
      if (!checked.ok) Object.assign(errors, checked.errors.accountNumber ? { ...checked.errors, bankAccountNumber: checked.errors.accountNumber } : checked.errors)
      else Object.assign(data, { country: checked.country, bankCode: checked.bank.code, bankName: checked.bank.name, bankAccountNumber: checked.accountNumber, details: null })
    } else {
      const phone = text(body.details, 20).replace(/[ ()-]/g, '')
      if (!ZM_PHONE.test(phone)) errors.details = 'Enter a Zambian mobile money number, for example +260971234567.'
      else data.details = phone
    }
    if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    // Adding or changing a payee is a security change: it needs the password.
    await confirm(user, body)
    const sameRecipient = (a: Record<string, unknown>, b: Record<string, unknown>) => a.kind === b.kind && (a.accountNumber ?? null) === (b.accountNumber ?? null) && (a.bankCode ?? null) === (b.bankCode ?? null) && (a.bankAccountNumber ?? null) === (b.bankAccountNumber ?? null) && (a.details ?? null) === (b.details ?? null)
    const id = Number(body.id)
    if (Number.isInteger(id) && id > 0) {
      const existing = (await payload.find({ collection: 'beneficiaries', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { id: { equals: id } }, { removedAt: { exists: false } }] } })).docs[0]
      if (!existing) return json({ error: 'Beneficiary not found.' }, 404)
      if (!sameRecipient(existing as unknown as Record<string, unknown>, data)) {
        // Different account details are a new recipient: the old entry is retired and the new one starts its own
        // cooling-off period, so an edit can never redirect payments to an account that was not checked.
        const replaced = await replaceBeneficiary(payload, id, data)
        if (replaced.cancelledSchedules) await addNotification(payload, undefined, user.id, 'Scheduled payments cancelled', `${replaced.cancelledSchedules} scheduled payment${replaced.cancelledSchedules === 1 ? '' : 's'} to ${existing.name}'s previous account ${replaced.cancelledSchedules === 1 ? 'was' : 'were'} cancelled because the account details changed. Schedule them again if you still want them.`, 'security')
      } else await payload.update({ collection: 'beneficiaries', id, overrideAccess: true, depth: 0, data: { name, nickname: nickname || null } })
      await addNotification(payload, undefined, user.id, 'Beneficiary changed', `${name} was updated in your beneficiaries. If this was not you, call +260 955 548 500.`, 'security')
    } else {
      const count = await payload.count({ collection: 'beneficiaries', overrideAccess: false, user, where: { and: [owner, { removedAt: { exists: false } }] } })
      if (count.totalDocs >= 50) return json({ error: 'You can save up to 50 beneficiaries. Remove one first.' }, 409)
      const saved = await payload.find({ collection: 'beneficiaries', overrideAccess: false, user, depth: 0, limit: 100, pagination: false, where: { and: [owner, { removedAt: { exists: false } }, { kind: { equals: kind } }] } })
      if (saved.docs.some(b => sameRecipient(b as unknown as Record<string, unknown>, data))) return json({ error: 'This beneficiary is already saved.' }, 409)
      await payload.create({ collection: 'beneficiaries', overrideAccess: true, depth: 0, data: data as never })
      await addNotification(payload, undefined, user.id, 'Beneficiary added', `${name} was added to your beneficiaries. If this was not you, call +260 955 548 500.`, 'security')
    }
    return json({ ok: true })
  }

  if (operation === 'savings-lock') {
    requireBankingLive()
    const until = typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.until) ? new Date(`${body.until}T00:00:00+02:00`) : null
    const days = until ? (until.getTime() - Date.now()) / 86_400_000 : 0
    if (!until || days < 30 || days > 1826) return json({ error: 'Choose a date between 30 days and 5 years from now.', errors: { until: 'Choose a date 30 days to 5 years away.' } }, 400)
    await confirm(user, body)
    const account = (await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { accountNumber: { equals: text(body.accountNumber, 20) } }, { type: { equals: 'Savings' } }, { status: { equals: 'active' } }] } })).docs[0]
    if (!account) return json({ error: 'Savings account not found.' }, 404)
    if (account.lockedUntil && new Date(account.lockedUntil) >= until) return json({ error: 'A lock can only be extended, never shortened.', errors: { until: 'Choose a later date.' } }, 409)
    await payload.update({ collection: 'accounts', id: account.id, overrideAccess: true, depth: 0, context: { ledger: true }, data: { lockedUntil: until.toISOString() } })
    await addNotification(payload, undefined, user.id, 'Fixed deposit locked', `Savings account ${account.accountNumber} is locked until ${body.until}. Money cannot leave it before then.`, 'account')
    return json({ ok: true, message: `Locked until ${body.until}.` })
  }
  if (operation === 'open-savings' || operation === 'savings-update') {
    requireBankingLive()
    const nickname = text(body.nickname, 60)
    if (nickname.length < 2) return json({ error: 'Give your savings account a name.', errors: { nickname: 'Required.' } }, 400)
    const target = body.target === undefined || body.target === '' ? null : parseKwacha(body.target)
    if (body.target !== undefined && body.target !== '' && !target) return json({ error: 'Enter your savings goal in kwacha.', errors: { target: 'Enter a valid amount.' } }, 400)
    const targetDate = typeof body.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate) ? `${body.targetDate}T00:00:00+02:00` : null
    if (operation === 'savings-update') {
      const number = text(body.accountNumber, 20)
      const account = (await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { accountNumber: { equals: number } }, { type: { equals: 'Savings' } }] } })).docs[0]
      if (!account) return json({ error: 'Savings account not found.' }, 404)
      await payload.update({ collection: 'accounts', id: account.id, overrideAccess: true, depth: 0, context: { ledger: true }, data: { nickname, savingsTarget: target, targetDate } })
      return json({ ok: true })
    }
    const mine = await activeAccounts(payload, user)
    if (!mine.some(a => a.type !== 'Savings')) return json({ error: 'Your everyday account must be active before you can open a savings account.' }, 409)
    if ((await payload.count({ collection: 'accounts', overrideAccess: true, where: { and: [owner, { type: { equals: 'Savings' } }, { status: { not_in: ['closed', 'declined'] } }] } })).totalDocs >= 1) return json({ error: 'You already have a Savings plan. Each customer can have one of each account type.' }, 409)
    const primary = mine[0]
    const created = await payload.create({ collection: 'accounts', overrideAccess: true, depth: 0, context: { ledger: true }, data: { accountNumber: await generateAccountNumber(payload), owner: user.id, application: typeof primary.application === 'number' ? primary.application : undefined, type: 'Savings', status: 'active', activatedAt: new Date().toISOString(), balance: 0, nickname, savingsTarget: target, targetDate } })
    await addNotification(payload, undefined, user.id, 'Savings account opened', `Your savings account “${nickname}” (${created.accountNumber}) is open.`, 'account')
    return json({ ok: true, accountNumber: created.accountNumber })
  }

  if (operation === 'bill-pay') {
    requireBankingLive()
    const category = text(body.category, 30), biller = text(body.biller, 100), customerReference = text(body.customerReference, 80)
    const amount = parseKwacha(body.amount)
    const errors: Record<string, string> = {}
    if (!(paymentCategories as readonly string[]).includes(category)) errors.category = 'Choose a payment category.'
    if (biller.length < 2) errors.biller = 'Enter who you are paying.'
    if (customerReference.length < 2) errors.customerReference = 'Enter the meter, account or student number.'
    if (!amount) errors.amount = 'Enter a valid amount.'
    if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    await confirm(user, body)
    const account = await spendingAccount(payload, user, body.accountNumber)
    if (account.type === 'Savings') return json({ error: 'Pay bills from your everyday account. Move money out of savings first.' }, 409)
    if (amount! > (account.balance ?? 0) - await heldAmountFor(payload, user, account.id)) return json({ error: 'Insufficient funds.', errors: { amount: 'More than your available balance.' } }, 409)
    const pending = await payload.count({ collection: 'bill-payments', overrideAccess: true, where: { and: [{ account: { equals: account.id } }, { status: { in: ['pending', 'approved'] } }] } })
    if (pending.totalDocs >= 5) return json({ error: 'You have 5 payments waiting. Please wait for them to be processed.' }, 409)
    const reference = `BP-${randomUUID().slice(0, 8).toUpperCase()}`
    // The amount is reserved now, atomically with the availability check; paying it spends the hold, failing releases it.
    await createHeldRequest(payload, { collection: 'bill-payments', accountId: account.id, amount: amount!, reference, data: { owner: user.id, category: category as 'other', biller, customerReference } })
    return json({ ok: true, reference, message: `Payment ${reference} to ${biller} received. We will pay it and update your balance.` })
  }

  if (operation === 'loan-apply') {
    requireBankingLive()
    const amount = parseKwacha(body.amount), income = parseKwacha(body.monthlyIncome), term = Number(body.termMonths)
    const purpose = String(body.purpose), employment = text(body.employment, 120), details = text(body.details, 1000)
    const errors: Record<string, string> = {}
    if (!amount || amount < 50_000 || amount > 50_000_000) errors.amount = 'Enter an amount between K500 and K500,000.'
    if (!Number.isInteger(term) || term < 3 || term > 60) errors.termMonths = 'Choose 3 to 60 months.'
    if (!['business', 'education', 'home', 'vehicle', 'emergency', 'other'].includes(purpose)) errors.purpose = 'Choose a purpose.'
    if (employment.length < 3) errors.employment = 'Tell us your employer or business.'
    if (!income) errors.monthlyIncome = 'Enter your monthly income in kwacha.'
    if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    await confirm(user, body)
    const account = await spendingAccount(payload, user, body.accountNumber)
    if (account.type === 'Savings') return json({ error: 'Choose your everyday account for a loan.' }, 409)
    const open = await payload.count({ collection: 'loan-applications', overrideAccess: true, where: { and: [owner, { status: { in: ['submitted', 'in-review'] } }] } })
    if (open.totalDocs >= 1) return json({ error: 'You already have a loan application being reviewed. We will tell you when it is decided.' }, 409)
    const reference = `LN-${randomUUID().slice(0, 8).toUpperCase()}`
    await payload.create({ collection: 'loan-applications', overrideAccess: true, depth: 0, data: { reference, owner: user.id, account: account.id, amount: amount!, termMonths: term, purpose: purpose as 'other', employment, monthlyIncome: income!, details, status: 'submitted' } })
    await addNotification(payload, undefined, user.id, 'Loan application received', `Application ${reference} for ${formatMoney(amount!)} is with our team. Applying does not guarantee approval.`, 'account')
    return json({ ok: true, reference, message: `Application ${reference} received. We will review it and tell you here and by email.` })
  }
  if (operation === 'account-open') {
    const type = String(body.type)
    if (type !== 'Everyday' && type !== 'Business') return json({ error: 'Choose Everyday or Business. Open a Savings plan from the Save screen.' }, 400)
    const errors: Record<string, string> = {}
    const businessName = text(body.businessName, 120), registrationNumber = text(body.registrationNumber, 30)
    if (type === 'Business') {
      if (businessName.length < 2) errors.businessName = 'Enter your business name.'
      if (!/^[A-Za-z0-9][A-Za-z0-9 /-]{3,29}$/.test(registrationNumber)) errors.registrationNumber = 'Enter the registration number from your registration certificate (4 to 30 letters, numbers, spaces, / or -).'
      if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    }
    await confirm(user, body)
    const all = await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 10, sort: 'createdAt', where: { and: [{ owner: { equals: user.id } }, { status: { not_in: ['closed', 'declined'] } }] } })
    const primary = all.docs.find(a => ['approved', 'active'].includes(a.status ?? ''))
    if (!primary) return json({ error: 'Your first account must be approved before you can open another.' }, 409)
    if (all.docs.some(a => a.type === type)) return json({ error: `You already have ${type === 'Business' ? 'a Business' : 'an Everyday'} account.` }, 409)
    if (all.docs.length >= 3) return json({ error: 'You already have three accounts. That is the most we offer.' }, 409)
    const created = await payload.create({ collection: 'accounts', overrideAccess: true, depth: 0, context: { ledger: true }, data: { accountNumber: await generateAccountNumber(payload), owner: user.id, application: typeof primary.application === 'number' ? primary.application : undefined, type, status: 'pending-approval', openedInApp: true, ...(type === 'Business' ? { businessName, registrationNumber, nickname: businessName.slice(0, 60) } : {}) } })
    await addNotification(payload, undefined, user.id, `${type} account requested`, `Your ${type.toLowerCase()} account ${created.accountNumber} is with our team. We will tell you here and by email when it is approved.`, 'account')
    return json({ ok: true, accountNumber: created.accountNumber, message: `${type} account requested. Our team will review it and tell you here and by email.` })
  }
  if (operation === 'proof-of-payment') {
    const reference = text(body.reference, 80)
    const found = await payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [{ owner: { equals: user.id } }, { reference: { equals: reference } }, { direction: { equals: 'debit' } }, { type: { in: ['transfer-out', 'own-transfer-out', 'payment', 'withdrawal', 'loan-repayment'] } }] } })
    const t = found.docs[0]
    const account = t ? await payload.findByID({ collection: 'accounts', id: typeof t.account === 'object' ? t.account.id : t.account, overrideAccess: false, user, depth: 0 }).catch(() => null) : null
    if (!t || !account) return json({ error: 'No payment found with that reference.' }, 404)
    const kinds: Record<string, string> = { 'transfer-out': 'Transfer to another Manshya account', 'own-transfer-out': 'Transfer between your own accounts', payment: 'Payment', withdrawal: 'Withdrawal', 'loan-repayment': 'Loan repayment' }
    return json({ proof: { reference: t.reference, issuedAt: new Date().toISOString(), paidAt: t.createdAt, amount: t.amount, kind: kinds[t.type] ?? t.type, fromHolder: user.name, fromAccount: account.accountNumber, toName: t.counterpartyName ?? null, toAccount: t.counterpartyAccount ?? null, narrative: t.narrative, currency: account.currency ?? 'ZMW' } })
  }
  if (operation === 'loan-repay') {
    requireBankingLive()
    const amount = parseKwacha(body.amount), key = String(body.idempotencyKey ?? ''), reference = text(body.reference, 20)
    if (!amount) return json({ error: 'Enter a valid amount.', errors: { amount: 'Enter a valid amount.' } }, 400)
    if (!/^[A-Za-z0-9-]{8,60}$/.test(key)) return json({ error: 'Something went wrong. Please try again.' }, 400)
    await confirm(user, body)
    const found = await payload.find({ collection: 'loan-applications', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [{ owner: { equals: user.id } }, { reference: { equals: reference } }, { status: { equals: 'disbursed' } }] } })
    const loan = found.docs[0]
    if (!loan || !loan.totalRepayable) return json({ error: 'Loan not found.' }, 404)
    const accountId = typeof loan.account === 'object' ? loan.account.id : loan.account
    const posted = await postLoanRepayment(payload, undefined, { accountId, amount: amount!, loanReference: loan.reference ?? '', totalRepayable: loan.totalRepayable, idempotencyKey: key })
    const owed = await loanOutstanding(payload, undefined, loan.reference ?? '', loan.totalRepayable)
    await payload.update({ collection: 'loan-applications', id: loan.id, overrideAccess: true, depth: 0, context: { loanRepayment: true }, data: { outstanding: owed, ...(owed === 0 ? { status: 'repaid' as const } : {}) } })
    if (posted && owed === 0) await addNotification(payload, undefined, user.id, 'Loan fully repaid', `Loan ${loan.reference} is fully repaid. Thank you.`, 'account')
    return json({ ok: true, message: owed === 0 ? 'Loan fully repaid. Thank you.' : `Repayment received. You still owe ${formatMoney(owed)}.` })
  }
  if (operation === 'schedule-create') {
    requireBankingLive()
    const amount = parseKwacha(body.amount), frequency = String(body.frequency)
    // Scheduled payments follow the same rule as transfers: a saved beneficiary, or one of your own accounts.
    const target = await transferTarget(payload, user, { beneficiaryId: body.beneficiaryId, toAccountNumber: body.toAccountNumber })
    const to = target.accountNumber
    const start = new Date(String(body.startDate)), end = body.endDate ? new Date(String(body.endDate)) : null
    const errors: Record<string, string> = {}
    if (!amount || amount < 100) errors.amount = 'Enter a valid amount.'
    if (!['once', 'weekly', 'monthly'].includes(frequency)) errors.frequency = 'Choose how often.'
    if (Number.isNaN(start.getTime()) || start.getTime() < Date.now() - 60_000 || start.getTime() > Date.now() + 366 * 86_400_000) errors.startDate = 'Choose a date and time within the next year.'
    if (end && (Number.isNaN(end.getTime()) || end <= start)) errors.endDate = 'The end date must be after the start.'
    if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    await confirm(user, body)
    const account = await spendingAccount(payload, user, body.fromAccountNumber)
    if (to === account.accountNumber) return json({ error: 'You cannot send money to the same account.' }, 400)
    if (account.type === 'Savings' && !target.own) return json({ error: 'Savings can only be moved to your own accounts.' }, 409)
    const active = await payload.count({ collection: 'scheduled-transfers', overrideAccess: true, where: { and: [owner, { status: { equals: 'active' } }] } })
    if (active.totalDocs >= 20) return json({ error: 'You can have up to 20 active scheduled transfers. Cancel one first.' }, 409)
    await payload.create({ collection: 'scheduled-transfers', overrideAccess: true, depth: 0, data: { owner: user.id, account: account.id, toAccountNumber: to, amount: amount!, narrative: text(body.narrative, 80), frequency: frequency as 'once', nextRunAt: start.toISOString(), endsAt: end?.toISOString(), status: 'active' } })
    return json({ ok: true, message: 'Scheduled. We will send it automatically and tell you here and by email if it cannot be sent.' })
  }
  if (operation === 'schedule-cancel') {
    const id = Number(body.id)
    const row = Number.isInteger(id) ? (await payload.find({ collection: 'scheduled-transfers', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { id: { equals: id } }, { status: { equals: 'active' } }] } })).docs[0] : null
    if (!row) return json({ error: 'Scheduled transfer not found.' }, 404)
    await payload.update({ collection: 'scheduled-transfers', id: row.id, overrideAccess: true, depth: 0, data: { status: 'cancelled' } })
    return json({ ok: true })
  }

  if (operation === 'atm-lookup' || operation === 'atm-approve') {
    const code = text(body.code, 64)
    if (!/^[a-f0-9]{32}$/.test(code)) return json({ error: 'That is not a Manshya ATM code. Scan the QR code on the ATM screen.' }, 400)
    const session = (await payload.find({ collection: 'atm-sessions', overrideAccess: true, depth: 1, limit: 1, where: { and: [{ codeHash: { equals: atmHash(payload, 'code', code) } }, { status: { equals: 'pending' } }] } })).docs[0]
    if (!session || new Date(session.expiresAt) < new Date()) return json({ error: 'This ATM code has expired. Ask the ATM to show a new one.' }, 410)
    const atm = typeof session.terminal === 'object' ? session.terminal : null
    if (!atm || atm.status === 'maintenance' || atm.status === 'retired') return json({ error: 'This ATM is not available.' }, 409)
    const where = { name: atm.displayName, terminalId: atm.terminalId, address: [atm.location?.address, atm.location?.city].filter(Boolean).join(', ') }
    if (operation === 'atm-lookup') return json({ terminal: where })
    requireBankingLive()
    await confirm(user, body)
    const account = await spendingAccount(payload, user, body.accountNumber)
    if (account.type === 'Savings') return json({ error: 'Choose your Everyday or Business account to use at an ATM.' }, 409)
    await payload.update({ collection: 'atm-sessions', id: session.id, overrideAccess: true, depth: 0, data: { status: 'approved', owner: user.id, account: account.id, approvedAt: new Date().toISOString() } })
    await addNotification(payload, undefined, user.id, 'ATM session approved', `You approved a session on ${atm.displayName} (${atm.terminalId}) for account ${account.accountNumber}. If this was not you, block your account and call +260 955 548 500.`, 'security')
    return json({ ok: true, message: `Approved. Continue on ${atm.displayName}.`, terminal: where })
  }
  if (operation === 'cash-send') {
    requireBankingLive()
    rateLimitSubject(`user:${user.id}`, 'cash-send', 10)
    const amount = parseKwacha(body.amount)
    const errors: Record<string, string> = {}
    if (!amount || amount < 1000) errors.amount = 'Enter an amount of at least K 10.'
    else if (amount > cashOutLimitNgwee()) errors.amount = `The most you can send in one Cash Send is ${formatMoney(cashOutLimitNgwee())}.`
    const pinProblem = withdrawalPinProblem(body.withdrawalPin)
    if (pinProblem) errors.withdrawalPin = pinProblem
    if (typeof body.appPin !== 'string' || !/^\d{6}$/.test(body.appPin)) errors.appPin = 'Enter your 6-digit App PIN.'
    if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
    const account = await spendingAccount(payload, user, body.accountNumber)
    if (account.type === 'Savings') return json({ error: 'Cash Send uses your everyday account. Move money out of savings first.' }, 409)
    // The App PIN authorises the transaction (wrong PINs count toward the same limit as unlocking the app).
    await confirmAppPin(payload, user, body.appPin)
    // Limits and compliance are checked inside createCashSend, after a repeated request is recognised, so a retry
    // returns the first send instead of being counted again.
    const result = await createCashSend(payload, { ownerId: user.id, accountId: account.id, amount: amount!, pin: body.withdrawalPin as string, requestKey: typeof body.requestKey === 'string' ? body.requestKey : '' })
    if (result.repeated) return json({ ok: true, repeated: true, reference: result.reference, amount: result.amount, expiresAt: result.expiresAt, message: `Cash Send ${result.reference} was already created. Its code was shown once; if you did not keep it, cancel it and send again.` })
    await addNotification(payload, undefined, user.id, 'Cash Send created', `Cash Send ${result.reference} for ${formatMoney(result.amount)} is reserved from account ${account.accountNumber}. It can be collected until ${new Date(result.expiresAt).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', dateStyle: 'medium', timeStyle: 'short' })}. Share the code and PIN only with the person collecting it.`, 'money')
    return json({ ok: true, repeated: false, reference: result.reference, code: result.code, amount: result.amount, expiresAt: result.expiresAt, message: `Cash Send ${result.reference} is ready.` })
  }
  if (operation === 'cashout-cancel') {
    const row = (await payload.find({ collection: 'cash-out-codes', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { id: { equals: Number(body.id) } }] } })).docs[0]
    if (!row) return json({ error: 'Cash code not found.' }, 404)
    if (row.status !== 'ready') return json({ error: 'This cash code is already closed.' }, 409)
    await cancelCashCode(payload, { id: row.id, ownerId: user.id })
    return json({ ok: true })
  }
  if (operation === 'card-request') {
    const account = await spendingAccount(payload, user, body.accountNumber)
    if (account.type === 'Savings') return json({ error: 'Debit cards are linked to your everyday account.' }, 409)
    const open = await payload.count({ collection: 'cards', overrideAccess: true, where: { and: [owner, { status: { in: ['requested', 'issued', 'active', 'blocked'] } }] } })
    if (open.totalDocs) return json({ error: 'You already have a debit card or a request in progress.' }, 409)
    const network = text(body.network, 12) === 'mastercard' ? 'mastercard' : 'visa'
    const reference = `CARD-${randomUUID().slice(0, 8).toUpperCase()}`
    await payload.create({ collection: 'cards', overrideAccess: true, depth: 0, data: { reference, owner: user.id, account: account.id, status: 'requested', network } })
    await addNotification(payload, undefined, user.id, 'Debit card requested', `We received your ${network === 'mastercard' ? 'Mastercard' : 'Visa'} debit card request ${reference}. We will tell you when it is ready.`, 'card')
    return json({ ok: true, reference })
  }
  if (operation === 'card-action') {
    const action = text(body.action, 20)
    const card = (await payload.find({ collection: 'cards', overrideAccess: false, user, depth: 0, limit: 1, where: { and: [owner, { id: { equals: Number(body.id) } }] } })).docs[0]
    if (!card) return json({ error: 'Card not found.' }, 404)
    const set = async (data: Record<string, unknown>, title: string, msg: string, force = false) => {
      await payload.update({ collection: 'cards', id: card.id, overrideAccess: true, depth: 0, data })
      await addNotification(payload, undefined, user.id, title, msg, 'card')
      if (force) void emailAlert(payload, user.id, title, msg, true)
    }
    if (action === 'activate') {
      if (card.status !== 'issued') return json({ error: 'This card is not ready to activate.' }, 409)
      if (text(body.last4, 4) !== card.last4) return json({ error: 'Those are not the last 4 digits of your card.', errors: { last4: 'Does not match.' } }, 400)
      await set({ status: 'active' }, 'Card activated', `Your card ending ${card.last4} is active.`)
    } else if (action === 'block') {
      if (card.status !== 'active') return json({ error: 'Only an active card can be blocked.' }, 409)
      await set({ status: 'blocked' }, 'Card blocked', `Your card ending ${card.last4} is blocked. New card payments will be refused. A payment you made before blocking it may still complete.`, true)
    } else if (action === 'unblock') {
      if (card.status !== 'blocked') return json({ error: 'This card is not blocked.' }, 409)
      await confirm(user, body)
      await set({ status: 'active' }, 'Card unblocked', `Your card ending ${card.last4} is active again.`, true)
    } else if (action === 'lost') {
      if (['lost', 'cancelled'].includes(card.status ?? '')) return json({ error: 'This card is already closed.' }, 409)
      await set({ status: 'lost' }, 'Card reported lost or stolen', `Your card ${card.last4 ? `ending ${card.last4} ` : ''}was blocked permanently. Request a new card from your dashboard.`, true)
    } else if (action === 'settings') {
      if (card.status !== 'active') return json({ error: 'Settings can be changed on an active card.' }, 409)
      const patch: Record<string, unknown> = {}
      if (typeof body.onlineEnabled === 'boolean') patch.onlineEnabled = body.onlineEnabled
      if (typeof body.internationalEnabled === 'boolean') patch.internationalEnabled = body.internationalEnabled
      if (typeof body.contactlessEnabled === 'boolean') patch.contactlessEnabled = body.contactlessEnabled
      if (body.dailyLimit !== undefined) {
        if (body.dailyLimit === null || body.dailyLimit === '') patch.dailyLimit = null
        else {
          const v = parseKwacha(body.dailyLimit)
          if (!v || v <= 0) return json({ error: 'Enter a card limit in kwacha, for example 500.', errors: { dailyLimit: 'Enter an amount above zero.' } }, 400)
          if (v > limits().perDay) return json({ error: `A card limit cannot be above your daily account limit of ${formatMoney(limits().perDay)}.`, errors: { dailyLimit: `Keep it at or below ${formatMoney(limits().perDay)}.` } }, 400)
          patch.dailyLimit = v
        }
      }
      if (!Object.keys(patch).length) return json({ error: 'Nothing to change.' }, 400)
      await set(patch, 'Card settings changed', 'Your card tap to pay, online, international and limit settings were updated.')
    } else return json({ error: 'Unknown card action.' }, 400)
    return json({ ok: true })
  }
  return json({ error: 'Not found.' }, 404)
}
export { raiseFlag, riskLimits, formatMoney }
