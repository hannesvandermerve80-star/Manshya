import { getPayload, APIError, type RequiredDataFromCollectionSlug } from 'payload'
import { phonesText } from '@/lib/market'
import { messages } from '@/lib/customer-messages'
import config from '@payload-config'
import { appAuth } from '@/lib/app-auth'
import { isLocked } from '@/lib/app-lock'
import { applicationFields, validateApplication, type ApplicationValues } from '@/lib/application-validation'
import { randomUUID } from 'node:crypto'
import { checkOrigin, clientIp, rateLimit, readJsonObject, readMultipart } from '@/lib/request-security'
import { cookies } from 'next/headers'
import { adoptDevice, DEVICE_COOKIE, deviceFor, NEW_DEVICE_MESSAGE, newDeviceId, recordFailedSignIn, recordSignIn, requireTrustedDevice, validDeviceId } from '@/lib/devices'
import { addNotification } from '@/lib/alerts'
import { validateSupport, type SupportValues, signedInFormProblem } from '@/lib/support-validation'
import { otpRequired, sendOtp, verifyOtp, type Channel } from '@/lib/otp'
import { createHeldRequest, heldAmountFor, isBankingLive, limits, postTransfer, maskName, requireBankingLive } from '@/lib/ledger'
import { formatMoney, isValidAccountNumber, parseKwacha } from '@/lib/money'
import { allowedCurrencies, currencyOf, jurisdictionOf } from '@/lib/currency'
import { accountRestrictions } from '@/lib/restrictions'
import { handlePost, handlePublic, handleRead, payoutInstruction, postOperations, readOperations, savedBeneficiary, spendingAccount, transferTarget } from '@/lib/banking-ops'
import { payoutCoolingRefusal } from '@/lib/beneficiaries'
import { emailAlert } from '@/lib/alerts'
import { statementHtml } from '@/lib/statement-html'
import { COMMITMENT_PHRASE, COMMITMENT_TERMS_VERSION, commitmentFeeNgwee, commitmentPoints } from '@/lib/commitment'
import { raiseFlag, riskLimits } from '@/lib/ledger'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
async function activeOwn(payload: import('payload').Payload, user: { id: number }) { return (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 0, limit: 20, where: { and: [{ owner: { equals: user.id } }, { status: { equals: 'active' } }] } })).docs }
type Context = { params: Promise<{ operation: string }> }
export async function GET(_request: Request, context: Context) {
  const operation = (await context.params).operation
  if (!['identity', 'session', 'security', 'accounts', 'statement', ...readOperations].includes(operation)) return json({ error: 'Not found.' }, 404)
  try {
    const user = await appAuth.currentUser({ allowLocked: operation === 'identity' })
    if (!user) return operation === 'security' ? json({ error: 'Please sign in to view security settings.' }, 401) : json({ user: null, application: null, documents: [], requests: [] })
    if (operation === 'identity') return json({ user: { id: user.id, name: user.name }, locked: await isLocked(user.id) })
    const payload = await getPayload({ config })
    if (readOperations.includes(operation)) return await handleRead(operation, payload, user)
    if (operation === 'accounts' || operation === 'statement') {
      const accounts = await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 10, sort: 'createdAt', where: { owner: { equals: user.id } } })
      const wanted = new URL(_request.url).searchParams.get('account')
      const account = accounts.docs.find(a => a.accountNumber === wanted) ?? accounts.docs[0]
      const url = new URL(_request.url)
      if (operation === 'statement') {
        if (!account) return json({ error: 'You do not have an account yet.' }, 404)
        const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') ?? '') ? url.searchParams.get('from')! : '1970-01-01'
        const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('to') ?? '') ? url.searchParams.get('to')! : '2999-12-31'
        const rows = await payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 5000, pagination: false, sort: 'createdAt', where: { and: [{ account: { equals: account.id } }, { createdAt: { greater_than_equal: `${from}T00:00:00+02:00` } }, { createdAt: { less_than_equal: `${to}T23:59:59+02:00` } }] } })
        if (url.searchParams.get('format') === 'print') {
          const before = from === '1970-01-01' ? null : (await payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 1, sort: '-createdAt', where: { and: [{ account: { equals: account.id } }, { createdAt: { less_than: `${from}T00:00:00+02:00` } }] } })).docs[0]
          const html = statementHtml({ holder: user.name, accountNumber: account.accountNumber, accountType: account.type ?? 'Everyday', currency: account.currency, from: from === '1970-01-01' ? null : `${from}T12:00:00+02:00`, to: to === '2999-12-31' ? null : `${to}T12:00:00+02:00`, opening: before?.balanceAfter ?? (rows.docs[0] ? rows.docs[0].balanceAfter + (rows.docs[0].direction === 'credit' ? -rows.docs[0].amount : rows.docs[0].amount) : account.balance ?? 0), rows: rows.docs, generatedAt: new Date() })
          return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } })
        }
        const cell = (value: unknown) => { const text = String(value ?? ''); return /^[=+\-@]/.test(text) ? `"'${text.replace(/"/g, '""')}"` : /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text }
        const lines = [`Manshya statement,Account ${account.accountNumber},Currency ZMW`, 'Date,Reference,Description,Money in (K),Money out (K),Balance (K)',
          ...rows.docs.map(r => [new Date(r.createdAt).toISOString(), r.reference, r.narrative, r.direction === 'credit' ? (r.amount / 100).toFixed(2) : '', r.direction === 'debit' ? (r.amount / 100).toFixed(2) : '', (r.balanceAfter / 100).toFixed(2)].map(cell).join(','))]
        return new Response(lines.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="manshya-statement-${account.accountNumber}.csv"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
      }
      const type = url.searchParams.get('type'), q = (url.searchParams.get('q') ?? '').slice(0, 60), min = parseKwacha(url.searchParams.get('min')), max2 = parseKwacha(url.searchParams.get('max'))
      const dFrom = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') ?? '') ? url.searchParams.get('from') : null, dTo = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('to') ?? '') ? url.searchParams.get('to') : null
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
      const [transactions, withdrawals] = account ? await Promise.all([
        payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 20, page, sort: '-createdAt', where: { and: [{ account: { equals: account.id } }, ...(type && ['deposit', 'withdrawal', 'transfer-in', 'transfer-out', 'own-transfer-in', 'own-transfer-out', 'payment', 'fee', 'refund', 'reversal', 'interest', 'loan-disbursement', 'loan-repayment', 'card-purchase', 'card-refund'].includes(type) ? [{ type: { equals: type } }] : []), ...(q ? [{ narrative: { contains: q } }] : []), ...(min ? [{ amount: { greater_than_equal: min } }] : []), ...(max2 ? [{ amount: { less_than_equal: max2 } }] : []), ...(dFrom ? [{ createdAt: { greater_than_equal: `${dFrom}T00:00:00+02:00` } }] : []), ...(dTo ? [{ createdAt: { less_than_equal: `${dTo}T23:59:59+02:00` } }] : [])] } }),
        payload.find({ collection: 'withdrawal-requests', overrideAccess: false, user, depth: 0, limit: 10, sort: '-createdAt', where: { account: { equals: account.id } } }),
      ]) : [null, null]
      const since = new Date(); since.setUTCDate(1); since.setUTCMonth(since.getUTCMonth() - 5); since.setUTCHours(0, 0, 0, 0)
      const flowRows = account ? (await payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 2000, pagination: false, select: { direction: true, amount: true, type: true, createdAt: true }, where: { and: [{ account: { equals: account.id } }, { createdAt: { greater_than_equal: since.toISOString() } }] } })).docs : []
      const monthKey = (d: Date) => new Date(d.getTime() + 2 * 3_600_000).toISOString().slice(0, 7)
      const cashflow = Array.from({ length: 6 }, (_, i) => { const d = new Date(since); d.setUTCMonth(d.getUTCMonth() + i); return { month: monthKey(new Date(d.getTime() + 3 * 86_400_000)), income: 0, spending: 0 } })
      for (const r of flowRows) { if (String(r.type).startsWith('own-transfer')) continue; const slot = cashflow.find(c => c.month === monthKey(new Date(r.createdAt))); if (slot) { if (r.direction === 'credit') slot.income += r.amount; else slot.spending += r.amount } }
      // Spending tracker: this month's money out grouped by what it was for, with last month's total for comparison.
      const spendLabel: Record<string, string> = { 'transfer-out': 'Sent to people', payment: 'Bills and payments', withdrawal: 'Cash withdrawals', fee: 'Fees', 'loan-repayment': 'Loan repayments' , 'card-purchase': 'Card payments' }
      const thisMonth = cashflow[cashflow.length - 1]?.month, lastMonth = cashflow[cashflow.length - 2]?.month
      const byCategory = new Map<string, number>()
      for (const r of flowRows) { if (r.direction !== 'debit' || String(r.type).startsWith('own-transfer')) continue; if (monthKey(new Date(r.createdAt)) !== thisMonth) continue; const k = spendLabel[String(r.type)] ?? 'Other'; byCategory.set(k, (byCategory.get(k) ?? 0) + r.amount) }
      const spendTracker = { month: thisMonth ?? null, previousTotal: cashflow.find(c => c.month === lastMonth)?.spending ?? 0, categories: [...byCategory.entries()].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount) }
      // Pending items: money reserved but not yet paid out (Cash Send, bill payments, payouts, card payments). They show in
      // the history straight away, with what is reserved, until they are paid (then a posting replaces them) or released.
      const holdLabel: Record<string, string> = { 'cash-send': 'Cash Send', 'bill-payment': 'Bill payment', withdrawal: 'Payout to a beneficiary', card: 'Card payment' }
      const pendingRows = account ? (await payload.find({ collection: 'holds', overrideAccess: false, user, depth: 0, limit: 50, pagination: false, sort: '-createdAt', where: { and: [{ account: { equals: account.id } }, { status: { equals: 'active' } }, { expiresAt: { greater_than: new Date().toISOString() } }] } })).docs : []
      const pending = pendingRows.map(h => ({ reference: h.sourceReference ?? h.reference, label: holdLabel[String(h.source)] ?? 'Pending payment', amount: h.amount, createdAt: h.createdAt, expiresAt: h.expiresAt }))
      const max = limits(currencyOf(account?.currency))
      // Funds reserved by pending payments (card authorisations, withdrawal requests, bill payments): shown so "available" never includes money that is already spoken for.
      // Holds are read first and balances after: a capture that commits in between lowers the balance and closes its
      // hold together, so the figure shown can only err low (briefly), never show money that is reserved.
      const held = new Map<string, number>(await Promise.all(accounts.docs.map(async a => [String(a.id), await heldAmountFor(payload, user, a.id)] as [string, number])))
      const fresh = new Map((await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 50, pagination: false, select: { balance: true }, where: { id: { in: accounts.docs.map(a => a.id) } } })).docs.map(a => [String(a.id), a.balance ?? 0]))
      for (const a of accounts.docs) a.balance = fresh.get(String(a.id)) ?? a.balance
      if (account) account.balance = fresh.get(String(account.id)) ?? account.balance
      return json({
        cashflow, spendTracker,
        live: isBankingLive(), limits: { perTransfer: max.perTransfer, perDay: max.perDay },
        allowedCurrencies: allowedCurrencies(jurisdictionOf(user.jurisdiction)),
        depositInstructions: process.env.DEPOSIT_INSTRUCTIONS || null,
        commitment: account && account.type !== 'Savings' ? { feeNgwee: commitmentFeeNgwee(), termsVersion: COMMITMENT_TERMS_VERSION, points: commitmentPoints(formatMoney(commitmentFeeNgwee())), phrase: COMMITMENT_PHRASE, acceptedAt: account.commitmentAcceptedAt ?? null, paidAt: account.commitmentPaidAt ?? null, instructions: process.env.COMMITMENT_INSTRUCTIONS || process.env.DEPOSIT_INSTRUCTIONS || null } : null,
        accounts: accounts.docs.map(a => ({ accountNumber: a.accountNumber, type: a.type, currency: currencyOf(a.currency), nickname: a.nickname ?? null, status: a.status, balance: a.balance ?? 0, held: held.get(String(a.id)) ?? 0, savingsTarget: a.savingsTarget ?? null, lockedUntil: a.lockedUntil ?? null, targetDate: a.targetDate ?? null })),
        account: account ? { accountNumber: account.accountNumber, restrictions: await accountRestrictions(payload, undefined, account.id), type: account.type, nickname: account.nickname ?? null, status: account.status, balance: account.balance ?? 0, held: held.get(String(account.id)) ?? 0, currency: currencyOf(account.currency), activatedAt: account.activatedAt ?? null, savingsTarget: account.savingsTarget ?? null, targetDate: account.targetDate ?? null } : null,
        transactions: transactions?.docs.map(r => ({ id: r.id, createdAt: r.createdAt, reference: r.reference, type: r.type, direction: r.direction, amount: r.amount, balanceAfter: r.balanceAfter, narrative: r.narrative, counterpartyAccount: r.counterpartyAccount ?? null, counterpartyName: r.counterpartyName ?? null })) ?? [],
        pending,
        totalPages: transactions?.totalPages ?? 0, page,
        withdrawals: withdrawals?.docs.map(r => ({ id: r.id, reference: r.reference, amount: r.amount, status: r.status, payoutMethod: r.payoutMethod, createdAt: r.createdAt, staffNote: r.staffNote ?? null })) ?? [],
      })
    }
    if (operation === 'security') {
      const account = await payload.findByID({ collection: 'users', id: user.id, overrideAccess: false, user, showHiddenFields: true, depth: 0, select: { sessions: true } })
      const sessions = (account.sessions ?? []).filter(item => new Date(item.expiresAt).getTime() > Date.now())
      return json({ sessions: sessions.map(item => ({ current: item.id === user._sid, createdAt: item.createdAt, expiresAt: item.expiresAt })), mfaEnabled: false })
    }
    const [applications, documents, requests] = await Promise.all([
      payload.find({ collection: 'applications', overrideAccess: false, user, limit: 1, depth: 0, where: { owner: { equals: user.id } } }),
      payload.find({ collection: 'application-documents', overrideAccess: false, user, limit: 10, depth: 0, where: { owner: { equals: user.id } }, sort: '-createdAt' }),
      payload.find({ collection: 'support-requests', overrideAccess: false, user, limit: 20, depth: 0, sort: '-createdAt', where: { owner: { equals: user.id } }, select: { reference: true, topic: true, message: true, status: true, reply: true, createdAt: true } }),
    ])
    const profile = await payload.findByID({ collection: 'users', id: user.id, overrideAccess: false, user, depth: 0 })
    return json({ verification: { required: otpRequired(), emailVerified: Boolean(profile.emailVerifiedAt), phoneVerified: Boolean(profile.phoneVerifiedAt), verifiedPhone: profile.verifiedPhone ?? null }, user: { id: user.id, name: user.name, email: user.email }, application: applications.docs[0] ?? null, documents: documents.docs.map(doc => ({ id: doc.id, filename: doc.filename, kind: doc.kind, filesize: doc.filesize, createdAt: doc.createdAt })), requests: requests.docs })
  } catch (error) { console.error(`[banking/${operation}]`, error); return json({ error: 'Unable to load your application. Please try again.' }, 503) }
}
export async function POST(request: Request, context: Context) {
  try {
    checkOrigin(request)
    const { operation } = await context.params
    if (!['signup', 'login', 'logout', 'logout-all', 'change-password', 'profile', 'support', 'save', 'submit', 'upload', 'otp-send', 'otp-verify', 'lookup', 'transfer', 'withdraw', ...postOperations].includes(operation)) return json({ error: 'Not found.' }, 404)
    rateLimit(request, operation)
    const payload = await getPayload({ config })
    if (operation === 'signup' || operation === 'login') {
      const body = await readJsonObject(request)
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const password = typeof body.password === 'string' ? body.password : ''
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      const errors: Record<string, string> = {}
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) errors.email = 'Enter a valid email address.'
      if (password.length < 12 || password.length > 128) errors.password = 'Use a password between 12 and 128 characters.'
      if (operation === 'signup' && (!name || name.length > 100)) errors.name = 'Enter your name (up to 100 characters).'
      if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
      try {
        if (operation === 'signup') {
          await payload.create({ collection: 'users', overrideAccess: false, context: { publicSignup: true }, data: { name, email, password } })
        }
        const signedIn = await appAuth.login(email, password)
        if (signedIn) await deviceSignIn(payload, request, signedIn.id as number)
      } catch (error) {
        console.error(`[banking/${operation}]`, error instanceof Error ? error.message : error)
        if (operation === 'login') await recordFailedSignIn(payload, { email, userAgent: request.headers.get('user-agent'), ip: clientIp(request) }).catch(() => undefined)
        return operation === 'login'
          ? json({ error: 'Email or password is incorrect, or sign-in is temporarily locked. Try again later.' }, 401)
          : json({ error: 'Unable to create this login. If you already registered, please log in.' }, 400)
      }
      return json({ ok: true })
    }
    if (operation === 'reset-request' || operation === 'reset-confirm') return await handlePublic(operation, request, payload)
    const user = await appAuth.currentUser()
    if (operation === 'logout') { await appAuth.logout(); return json({ ok: true }) }
    if (operation === 'support') {
      const body = await readJsonObject(request)
      if (body.website) return json({ error: 'Your request could not be accepted.' }, 400)
      const data = {
        // From the app (signedIn), the request carries the customer's own account name: they are not asked for it. The
        // website forms keep the contact name the visitor typed.
        name: (body.signedIn === true && user?.name) || (typeof body.name === 'string' ? body.name.trim() : ''),
        email: user?.email || (typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''),
        topic: body.topic, message: typeof body.message === 'string' ? body.message.trim() : '',
        consent: body.consent,
      }
      const errors = validateSupport(data as Partial<SupportValues>, { accountName: body.signedIn === true && Boolean(user?.name) })
      // Signed in, the contact details come from the account; if they are missing here, the session has ended.
      const formProblem = signedInFormProblem(user, body)
      if (formProblem) return json({ error: formProblem.error, [formProblem.signal]: true }, formProblem.status)
      if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
      const saved = await payload.create({ collection: 'support-requests', overrideAccess: false, user: user ?? undefined, context: { publicSupportRequest: true }, data: data as RequiredDataFromCollectionSlug<'support-requests'> })
      return json({ ok: true, reference: saved.reference })
    }
    if (!user) return json({ error: 'Please sign in to continue.' }, 401)
    // A device the customer revoked is signed out on its next request.
    const jar = await cookies()
    let deviceId = jar.get(DEVICE_COOKIE)?.value
    let device = await deviceFor(payload, user.id, deviceId)
    // No record of this browser for this customer (a session from before devices were recorded, or a cleared cookie):
    // record it as a new device, so the 24-hour wait or a confirmation code can make it trusted.
    if (!device) {
      try {
        const adopted = await adoptDevice(payload, { userId: user.id, deviceId, userAgent: request.headers.get('user-agent'), ip: clientIp(request) })
        if (adopted.id !== deviceId) jar.set(DEVICE_COOKIE, adopted.id, { httpOnly: true, secure: process.env.NODE_ENV === 'production' || Boolean(process.env.FIGMA_PUBLIC_URL?.startsWith('https://')), sameSite: 'lax', path: '/', maxAge: 2 * 365 * 24 * 3600 })
        deviceId = adopted.id; device = adopted.device
      } catch (error) { console.error('[devices] not recorded', error instanceof Error ? error.message : error) }
    }
    if (device?.status === 'revoked') { await appAuth.logout(); return json({ error: 'This device was removed from your account. Sign in again.', signedOut: true }, 401) }
    if (device && Date.now() - Date.parse(String((device as { lastSeenAt?: string }).lastSeenAt ?? 0)) > 5 * 60_000) await payload.update({ collection: 'devices', id: device.id, overrideAccess: true, depth: 0, data: { lastSeenAt: new Date().toISOString(), lastIp: clientIp(request) ?? undefined } })
    if (postOperations.includes(operation)) return await handlePost(operation, request, payload, user, deviceId)
    if (operation === 'profile') {
      const body = await readJsonObject(request)
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (name.length < 2 || name.length > 100) return json({ error: 'Enter a name between 2 and 100 characters.', errors: { name: 'Use 2–100 characters.' } }, 400)
      await payload.update({ collection: 'users', id: user.id, overrideAccess: false, user, context: { accountMutation: true }, data: { name } })
      return json({ ok: true })
    }
    if (operation === 'change-password' || operation === 'logout-all') {
      const body = await readJsonObject(request)
      const password = typeof body.currentPassword === 'string' ? body.currentPassword : ''
      if (!password || password.length > 128) return json({ error: 'Enter your current password.' }, 400)
      const next = typeof body.newPassword === 'string' ? body.newPassword : ''
      if (operation === 'change-password' && (next.length < 12 || next.length > 128 || next === password)) return json({ error: 'Choose a different password between 12 and 128 characters.' }, 400)
      try { await appAuth.confirmPassword(user.email, password) }
      catch { return json({ error: 'Your current password could not be verified. Please try again later.' }, 401) }
      if (operation === 'change-password') await payload.update({ collection: 'users', id: user.id, overrideAccess: false, user, context: { accountMutation: true }, data: { password: next } })
      await appAuth.logout(true)
      if (operation === 'change-password') await appAuth.login(user.email, next)
      return json({ ok: true })
    }
    if (operation === 'lookup' || operation === 'transfer' || operation === 'withdraw') {
      requireBankingLive()
      const body = await readJsonObject(request)
      const mine = await spendingAccount(payload, user, body.fromAccountNumber)
      // From a new device, money moves only between the customer's own accounts.
      if (operation === 'withdraw') await requireTrustedDevice(payload, user.id, deviceId)
      if (operation === 'transfer') {
        const toNumber = typeof body.toAccountNumber === 'string' ? body.toAccountNumber.replace(/\s/g, '') : ''
        if (!(await activeOwn(payload, user)).some(a => a.accountNumber === toNumber)) await requireTrustedDevice(payload, user.id, deviceId)
      }
      if (operation === 'withdraw' && mine.type === 'Savings') return json({ error: 'Withdrawals are paid from your everyday account. Move money out of savings first.' }, 409)
      if (operation === 'lookup') {
        const number = typeof body.accountNumber === 'string' ? body.accountNumber.replace(/\s/g, '') : ''
        if (!isValidAccountNumber(number)) return json({ error: 'Check the account number. It does not look right.' }, 400)
        if (number === mine.accountNumber) return json({ error: 'That is the account you are sending from.' }, 400)
        const ownAccount = (await activeOwn(payload, user)).find(a => a.accountNumber === number)
        if (ownAccount) return json({ ok: true, name: `Your ${ownAccount.nickname || ownAccount.type + ' account'}`, own: true })
        const found = (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 1, limit: 1, where: { and: [{ accountNumber: { equals: number } }, { status: { equals: 'active' } }] } })).docs[0]
        if (!found) return json({ error: 'No active Manshya account matches that number.' }, 404)
        return json({ ok: true, name: maskName(typeof found.owner === 'object' ? found.owner.name : null) })
      }
      const amount = parseKwacha(body.amount)
      if (!amount) return json({ error: 'Enter an amount, for example 250.00.', errors: { amount: 'Enter a valid amount.' } }, 400)
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password || password.length > 128) return json({ error: 'Enter your password to confirm.', errors: { password: 'Required.' } }, 400)
      try { await appAuth.confirmPassword(user.email, password) } catch { return json({ error: 'Your password could not be verified.', errors: { password: 'Incorrect password.' } }, 401) }
      if (operation === 'transfer') {
        const key = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : ''
        if (!/^[0-9a-f-]{36}$/i.test(key)) return json({ error: 'Refresh the page and try again.' }, 400)
        // Someone else is paid only as a saved beneficiary; own accounts need none.
        const target = await transferTarget(payload, user, { beneficiaryId: body.beneficiaryId, toAccountNumber: body.toAccountNumber })
        const to = target.accountNumber
        const result = await postTransfer(payload, { fromAccountNumber: mine.accountNumber, toAccountNumber: to, amount, narrative: typeof body.narrative === 'string' ? body.narrative : '', idempotencyKey: key, ownerId: user.id, fraud: { channel: 'transfer', device: device ? { firstSeenAt: device.firstSeenAt, trustedBy: device.trustedBy } : null } })
        // Between currencies the recipient gets the converted amount in their own currency.
        const sentText = formatMoney(amount, mine.currency)
        const fx = result.transaction.fx?.rate ? result.transaction.fx : null
        const gotText = fx ? formatMoney(fx.receivedAmount ?? 0, fx.receivedCurrency) : sentText
        const fxText = fx ? ` (${gotText} at ${fx.rate}${fx.fee ? `, fee ${formatMoney(fx.fee, fx.sentCurrency)}` : ''})` : ''
        if (!result.repeated && !result.own) {
          void emailAlert(payload, user.id, 'Money sent', `${sentText}${fxText} was sent from account ${mine.accountNumber} to ${to}.`)
          if (result.counterparty.ownerId) void emailAlert(payload, result.counterparty.ownerId, 'Money received', `You received ${gotText} in account ${to}.`)
        }
        return json({ ok: true, reference: result.transaction.reference, repeated: result.repeated, message: result.own ? `${sentText} moved to your account ${to}${fxText}.` : `${sentText} sent to ${to}${fxText}.` })
      }
      // Payouts to another bank or mobile money go only to a saved beneficiary; the instruction is built from it.
      const beneficiary = await savedBeneficiary(payload, user, body.beneficiaryId, ['bank-account', 'mobile-money'])
      if (!beneficiary) return json({ error: 'Choose a saved bank or mobile money beneficiary. Add them under Transfers first.', errors: { beneficiaryId: 'Choose a saved beneficiary.' } }, 400)
      const method = beneficiary.kind as 'bank-account' | 'mobile-money', details = payoutInstruction(beneficiary)
      if (method === 'mobile-money' && currencyOf(mine.currency) !== 'ZMW') return json({ error: 'Mobile money payouts are available from kwacha accounts only.', errors: { beneficiaryId: 'Choose a bank beneficiary.' } }, 409)
      // The complete instruction must reach staff: never shortened. (Only a beneficiary saved before the detail checks can be this long.)
      if (details.length > 200) return json({ error: 'This beneficiary\'s details are too long to pay out. Edit the beneficiary with the current form, then pay again.', errors: { beneficiaryId: 'Update this beneficiary first.' } }, 409)
      const cooling = payoutCoolingRefusal(beneficiary, amount)
      if (cooling) return json({ error: cooling, errors: { amount: cooling } }, 409)
      if (amount > (mine.balance ?? 0) - await heldAmountFor(payload, user, mine.id)) return json({ error: 'Insufficient funds.', errors: { amount: 'More than your available balance.' } }, 409)
      const open = await payload.count({ collection: 'withdrawal-requests', overrideAccess: true, where: { and: [{ account: { equals: mine.id } }, { status: { in: ['pending', 'approved'] } }] } })
      if (open.totalDocs >= 3) return json({ error: 'You already have 3 withdrawal requests waiting. Please wait for them to be processed.' }, 409)
      const reference = `WD-${randomUUID().slice(0, 8).toUpperCase()}`
      // The amount is reserved now, atomically with the availability check; paying it spends the hold, rejecting releases it.
      await createHeldRequest(payload, { collection: 'withdrawal-requests', accountId: mine.id, amount, reference, data: { owner: user.id, payoutMethod: method, payoutDetails: details }, fraud: { channel: 'withdrawal', counterparty: details, device: device ? { firstSeenAt: device.firstSeenAt, trustedBy: device.trustedBy } : null } })
      if (amount >= riskLimits(currencyOf(mine.currency)).largeAmount) await raiseFlag(payload, {}, mine.id, 'large-withdrawal', `${formatMoney(amount, mine.currency)} withdrawal requested (${reference})`, reference)
      return json({ ok: true, reference, message: messages.withdrawalPending(reference) })
    }
    if (operation === 'otp-send' || operation === 'otp-verify') {
      if (!otpRequired()) return json({ error: 'Verification codes are switched off at the moment. Nothing to confirm.' }, 400)
      const body = await readJsonObject(request)
      const channel = body.channel as Channel
      if (!['email', 'phone'].includes(channel)) return json({ error: 'Choose email or phone.' }, 400)
      let destination = user.email
      if (channel === 'phone') {
        const saved = (await payload.find({ collection: 'applications', overrideAccess: false, user, limit: 1, depth: 0, where: { owner: { equals: user.id } } })).docs[0]
        destination = String(saved?.phone ?? '').replace(/[ ()-]/g, '')
        if (!/^\+260[0-9]{9}$/.test(destination)) return json({ error: 'Save your phone number (+260 and 9 digits) in "About you" first.' }, 400)
      }
      if (operation === 'otp-send') { await sendOtp(payload, user.id, channel, destination); return json({ ok: true, destination: channel === 'email' ? destination.replace(/^(.).*(@.*)$/, '$1***$2') : destination.replace(/^(\+260)\d{5}(\d{4})$/, '$1*****$2') }) }
      const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : ''
      await verifyOtp(payload, user.id, channel, destination, code)
      return json({ ok: true })
    }
    const { docs } = await payload.find({ collection: 'applications', overrideAccess: false, user, limit: 1, depth: 0, where: { owner: { equals: user.id } } })
    const application = docs[0]
    if (operation === 'save' || operation === 'submit') {
      const body = await readJsonObject(request)
      const data: Record<string, unknown> = {}
      for (const field of applicationFields) if (body[field] !== undefined) data[field] = typeof body[field] === 'string' ? body[field].trim() : body[field]
      // Beneficial owners: only the declared fields of each owner are kept.
      if (data.beneficialOwners !== undefined) data.beneficialOwners = Array.isArray(data.beneficialOwners) ? data.beneficialOwners.slice(0, 11).map(o => {
        const x = (o ?? {}) as Record<string, unknown>
        const str = (k: string) => (typeof x[k] === 'string' ? (x[k] as string).trim() : undefined)
        return { fullName: str('fullName'), nationality: str('nationality'), idType: str('idType'), idNumber: str('idNumber'), birthDate: str('birthDate'), ownershipPercent: typeof x.ownershipPercent === 'number' ? x.ownershipPercent : undefined, control: str('control'), politicallyExposed: x.politicallyExposed === true }
      }) : 'invalid'
      const errors = validateApplication(data as Partial<ApplicationValues>, operation === 'submit')
      if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
      if (application?.status && !['draft', 'needs-information'].includes(application.status)) return json({ error: 'Your application has already been submitted.' }, 409)
      if (operation === 'submit' && !application) return json({ error: 'Save your draft and upload documents first.' }, 400)
      if (application) {
        await payload.update({ collection: 'applications', id: application.id, overrideAccess: false, user, data, context: { applicationMutation: true, submitApplication: operation === 'submit' } })
      } else {
        // Ownership and draft status are enforced by collection hooks.
        await payload.create({ collection: 'applications', overrideAccess: false, user, context: { applicationMutation: true }, data: { ...data, owner: user.id } as RequiredDataFromCollectionSlug<'applications'> })
      }
      return json({ ok: true })
    }
    if (operation === 'upload') {
      if (!application || !['draft', 'needs-information'].includes(application.status || '')) return json({ error: 'Save a draft or returned application before uploading documents.' }, 400)
      const form = await readMultipart(request)
      const file = form.get('file')
      const kind = form.get('kind')
      if (!['identity', 'address', 'supporting', 'selfie', 'business-registration', 'ownership'].includes(String(kind))) return json({ error: 'Choose a document category.' }, 400)
      if (kind === 'selfie') {
        const taken = await payload.count({ collection: 'application-documents', overrideAccess: true, where: { and: [{ application: { equals: application.id } }, { kind: { equals: 'selfie' } }] } })
        if (taken.totalDocs >= 3) return json({ error: 'You can upload up to 3 selfies. Staff will use the latest one.' }, 409)
        if (!(form.get('file') instanceof File) || !['image/jpeg', 'image/png'].includes((form.get('file') as File).type)) return json({ error: 'A selfie must be a JPG or PNG photo.' }, 400)
      }
      if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024) return json({ error: 'Choose a PDF, JPG, or PNG up to 5 MB.' }, 400)
      const extensions: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
      if (!extensions[file.type]) return json({ error: 'Only PDF, JPG, and PNG files are accepted.' }, 400)
      await payload.create({
        collection: 'application-documents', overrideAccess: false, user, context: { documentUpload: true },
        data: { application: application.id, owner: user.id, kind: kind as 'identity' | 'address' | 'supporting' | 'selfie' },
        file: { data: Buffer.from(await file.arrayBuffer()), mimetype: file.type, name: `${kind}-${randomUUID()}.${extensions[file.type]}`, size: file.size },
      })
      return json({ ok: true })
    }
    return json({ error: 'Not found.' }, 404)
  } catch (error) {
    const operation = (await context.params).operation
    if (!(error instanceof APIError && error.status < 500)) console.error(`[banking/${operation}]`, error)
    // APIError messages are written for customers; 503 says a service (email, text messages, money services) is
    // unavailable, which the customer should see instead of a generic failure.
    // newDevice lets the app offer to confirm this device in place (see NewDeviceDialog).
    if (error instanceof APIError && (error.status < 500 || error.status === 503)) return json({ error: error.message, ...(error.message === NEW_DEVICE_MESSAGE ? { newDevice: true } : {}) }, error.status)
    if (operation === 'login') return json({ error: 'Email or password is incorrect, or sign-in is temporarily locked. Try again later.' }, 401)
    if (operation === 'signup') return json({ error: 'Unable to create this login. If you already registered, please log in.' }, 400)
    return json({ error: 'We could not save your changes. Please try again.' }, 500)
  }
}

/**
 * After a password sign-in: give this browser a device id if it has none (httpOnly, two years), record the sign-in,
 * and alert the customer when the device is new to them. Best effort: a failure here never blocks the sign-in, and an
 * unrecorded device simply counts as new (limited) until it is recorded.
 */
async function deviceSignIn(payload: Awaited<ReturnType<typeof getPayload>>, request: Request, userId: number) {
  try {
    const jar = await cookies()
    let id = jar.get(DEVICE_COOKIE)?.value
    const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.FIGMA_PUBLIC_URL?.startsWith('https://'))
    const setId = (v: string) => jar.set(DEVICE_COOKIE, v, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 2 * 365 * 24 * 3600 })
    if (!validDeviceId(id)) { id = newDeviceId(); setId(id) }
    const input = { userId, userAgent: request.headers.get('user-agent'), ip: clientIp(request) }
    let result
    try { result = await recordSignIn(payload, { ...input, deviceId: id }) }
    catch (e) { if (!(e instanceof Error && e.message === 'device-id-in-use')) throw e; id = newDeviceId(); setId(id); result = await recordSignIn(payload, { ...input, deviceId: id }) }
    if (result.isNew) {
      const text = `New sign-in on ${result.label}. If this was not you, change your password now and call ${phonesText()}. Payments to others stay limited on this device until it is confirmed.`
      await addNotification(payload, undefined, userId, 'New sign-in', text, 'security')
      void emailAlert(payload, userId, 'New sign-in to your Manshya account', text, true)
    }
  } catch (error) { console.error('[devices] sign-in not recorded', error instanceof Error ? error.message : error) }
}
