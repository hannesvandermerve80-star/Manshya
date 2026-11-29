import { getPayload, APIError, type RequiredDataFromCollectionSlug } from 'payload'
import config from '@payload-config'
import { appAuth } from '@/lib/app-auth'
import { applicationFields, validateApplication, type ApplicationValues } from '@/lib/application-validation'
import { randomUUID } from 'node:crypto'
import { checkOrigin, rateLimit, readJsonObject, readMultipart } from '@/lib/request-security'
import { validateSupport, type SupportValues } from '@/lib/support-validation'
import { sendOtp, verifyOtp, type Channel } from '@/lib/otp'
import { isBankingLive, limits, postTransfer, maskName, requireBankingLive } from '@/lib/ledger'
import { formatMoney, isValidAccountNumber, parseKwacha } from '@/lib/money'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
type Context = { params: Promise<{ operation: string }> }
export async function GET(_request: Request, context: Context) {
  const operation = (await context.params).operation
  if (!['identity', 'session', 'security', 'accounts', 'statement'].includes(operation)) return json({ error: 'Not found.' }, 404)
  try {
    const user = await appAuth.currentUser()
    if (!user) return operation === 'security' ? json({ error: 'Please sign in to view security settings.' }, 401) : json({ user: null, application: null, documents: [], requests: [] })
    if (operation === 'identity') return json({ user: { name: user.name } })
    const payload = await getPayload({ config })
    if (operation === 'accounts' || operation === 'statement') {
      const accounts = await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 5, where: { owner: { equals: user.id } } })
      const account = accounts.docs[0]
      const url = new URL(_request.url)
      if (operation === 'statement') {
        if (!account) return json({ error: 'You do not have an account yet.' }, 404)
        const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from') ?? '') ? url.searchParams.get('from')! : '1970-01-01'
        const to = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('to') ?? '') ? url.searchParams.get('to')! : '2999-12-31'
        const rows = await payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 5000, pagination: false, sort: 'createdAt', where: { and: [{ account: { equals: account.id } }, { createdAt: { greater_than_equal: `${from}T00:00:00+02:00` } }, { createdAt: { less_than_equal: `${to}T23:59:59+02:00` } }] } })
        const cell = (value: unknown) => { const text = String(value ?? ''); return /^[=+\-@]/.test(text) ? `"'${text.replace(/"/g, '""')}"` : /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text }
        const lines = [`Manshya statement,Account ${account.accountNumber},Currency ZMW`, 'Date,Reference,Description,Money in (K),Money out (K),Balance (K)',
          ...rows.docs.map(r => [new Date(r.createdAt).toISOString(), r.reference, r.narrative, r.direction === 'credit' ? (r.amount / 100).toFixed(2) : '', r.direction === 'debit' ? (r.amount / 100).toFixed(2) : '', (r.balanceAfter / 100).toFixed(2)].map(cell).join(','))]
        return new Response(lines.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="manshya-statement-${account.accountNumber}.csv"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
      }
      const type = url.searchParams.get('type')
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
      const [transactions, withdrawals] = account ? await Promise.all([
        payload.find({ collection: 'transactions', overrideAccess: false, user, depth: 0, limit: 20, page, sort: '-createdAt', where: { and: [{ account: { equals: account.id } }, ...(type && ['deposit', 'withdrawal', 'transfer-in', 'transfer-out'].includes(type) ? [{ type: { equals: type } }] : [])] } }),
        payload.find({ collection: 'withdrawal-requests', overrideAccess: false, user, depth: 0, limit: 10, sort: '-createdAt', where: { account: { equals: account.id } } }),
      ]) : [null, null]
      const max = limits()
      return json({
        live: isBankingLive(), limits: { perTransfer: max.perTransfer, perDay: max.perDay },
        depositInstructions: process.env.DEPOSIT_INSTRUCTIONS || null,
        account: account ? { accountNumber: account.accountNumber, type: account.type, status: account.status, balance: account.balance ?? 0, currency: 'ZMW', activatedAt: account.activatedAt ?? null } : null,
        transactions: transactions?.docs.map(r => ({ id: r.id, createdAt: r.createdAt, reference: r.reference, type: r.type, direction: r.direction, amount: r.amount, balanceAfter: r.balanceAfter, narrative: r.narrative, counterpartyAccount: r.counterpartyAccount ?? null, counterpartyName: r.counterpartyName ?? null })) ?? [],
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
    return json({ verification: { emailVerified: Boolean(profile.emailVerifiedAt), phoneVerified: Boolean(profile.phoneVerifiedAt), verifiedPhone: profile.verifiedPhone ?? null }, user: { id: user.id, name: user.name, email: user.email }, application: applications.docs[0] ?? null, documents: documents.docs.map(doc => ({ id: doc.id, filename: doc.filename, kind: doc.kind, filesize: doc.filesize, createdAt: doc.createdAt })), requests: requests.docs })
  } catch (error) { console.error(`[banking/${operation}]`, error); return json({ error: 'Unable to load your application. Please try again.' }, 503) }
}
export async function POST(request: Request, context: Context) {
  try {
    checkOrigin(request)
    const { operation } = await context.params
    if (!['signup', 'login', 'logout', 'logout-all', 'change-password', 'profile', 'support', 'save', 'submit', 'upload', 'otp-send', 'otp-verify', 'lookup', 'transfer', 'withdraw'].includes(operation)) return json({ error: 'Not found.' }, 404)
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
        await appAuth.login(email, password)
      } catch (error) {
        console.error(`[banking/${operation}]`, error instanceof Error ? error.message : error)
        return operation === 'login'
          ? json({ error: 'Email or password is incorrect, or sign-in is temporarily locked. Try again later.' }, 401)
          : json({ error: 'Unable to create this login. If you already registered, please log in.' }, 400)
      }
      return json({ ok: true })
    }
    const user = await appAuth.currentUser()
    if (operation === 'logout') { await appAuth.logout(); return json({ ok: true }) }
    if (operation === 'support') {
      const body = await readJsonObject(request)
      if (body.website) return json({ error: 'Your request could not be accepted.' }, 400)
      const data = {
        name: typeof body.name === 'string' ? body.name.trim() : '',
        email: user?.email || (typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''),
        topic: body.topic, message: typeof body.message === 'string' ? body.message.trim() : '',
        consent: body.consent,
      }
      const errors = validateSupport(data as Partial<SupportValues>)
      if (Object.keys(errors).length) return json({ error: 'Check the highlighted fields.', errors }, 400)
      const saved = await payload.create({ collection: 'support-requests', overrideAccess: false, user: user ?? undefined, context: { publicSupportRequest: true }, data: data as RequiredDataFromCollectionSlug<'support-requests'> })
      return json({ ok: true, reference: saved.reference })
    }
    if (!user) return json({ error: 'Please sign in to continue.' }, 401)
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
      const mine = (await payload.find({ collection: 'accounts', overrideAccess: false, user, depth: 0, limit: 1, where: { owner: { equals: user.id } } })).docs[0]
      if (!mine || mine.status !== 'active') return json({ error: 'Your account must be active to do this. Make your first deposit to activate it.' }, 409)
      if (operation === 'lookup') {
        const number = typeof body.accountNumber === 'string' ? body.accountNumber.replace(/\s/g, '') : ''
        if (!isValidAccountNumber(number)) return json({ error: 'Check the account number. It does not look right.' }, 400)
        if (number === mine.accountNumber) return json({ error: 'That is your own account.' }, 400)
        const found = (await payload.find({ collection: 'accounts', overrideAccess: true, depth: 1, limit: 1, where: { and: [{ accountNumber: { equals: number } }, { status: { equals: 'active' } }] } })).docs[0]
        if (!found) return json({ error: 'No active Manshya account matches that number.' }, 404)
        return json({ ok: true, name: maskName(typeof found.owner === 'object' ? found.owner.name : null) })
      }
      const amount = parseKwacha(body.amount)
      if (!amount) return json({ error: 'Enter an amount in kwacha, for example 250.00.', errors: { amount: 'Enter a valid amount.' } }, 400)
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password || password.length > 128) return json({ error: 'Enter your password to confirm.', errors: { password: 'Required.' } }, 400)
      try { await appAuth.confirmPassword(user.email, password) } catch { return json({ error: 'Your password could not be verified.', errors: { password: 'Incorrect password.' } }, 401) }
      if (operation === 'transfer') {
        const key = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : ''
        if (!/^[0-9a-f-]{36}$/i.test(key)) return json({ error: 'Refresh the page and try again.' }, 400)
        const to = typeof body.toAccountNumber === 'string' ? body.toAccountNumber.replace(/\s/g, '') : ''
        const result = await postTransfer(payload, { fromAccountNumber: mine.accountNumber, toAccountNumber: to, amount, narrative: typeof body.narrative === 'string' ? body.narrative : '', idempotencyKey: key, ownerId: user.id })
        return json({ ok: true, reference: result.transaction.reference, repeated: result.repeated, message: `${formatMoney(amount)} sent to ${to}.` })
      }
      const method = body.payoutMethod, details = typeof body.payoutDetails === 'string' ? body.payoutDetails.trim() : ''
      if (!['bank-account', 'mobile-money'].includes(String(method)) || details.length < 6 || details.length > 200) return json({ error: 'Tell us where to send the money.', errors: { payoutDetails: 'Enter the bank account or mobile money number (6-200 characters).' } }, 400)
      if (amount > (mine.balance ?? 0)) return json({ error: 'Insufficient funds.', errors: { amount: 'More than your balance.' } }, 409)
      const open = await payload.count({ collection: 'withdrawal-requests', overrideAccess: true, where: { and: [{ account: { equals: mine.id } }, { status: { equals: 'pending' } }] } })
      if (open.totalDocs >= 3) return json({ error: 'You already have 3 withdrawal requests waiting. Please wait for them to be processed.' }, 409)
      const reference = `WD-${randomUUID().slice(0, 8).toUpperCase()}`
      await payload.create({ collection: 'withdrawal-requests', overrideAccess: true, depth: 0, data: { reference, account: mine.id, owner: user.id, amount, payoutMethod: method as 'bank-account' | 'mobile-money', payoutDetails: details, status: 'pending' } })
      return json({ ok: true, reference, message: `Withdrawal request ${reference} received. We will pay it out and update your balance.` })
    }
    if (operation === 'otp-send' || operation === 'otp-verify') {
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
      if (!['identity', 'address', 'supporting', 'selfie'].includes(String(kind))) return json({ error: 'Choose a document category.' }, 400)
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
    if (error instanceof APIError && error.status < 500) return json({ error: error.message }, error.status)
    if (operation === 'login') return json({ error: 'Email or password is incorrect, or sign-in is temporarily locked. Try again later.' }, 401)
    if (operation === 'signup') return json({ error: 'Unable to create this login. If you already registered, please log in.' }, 400)
    return json({ error: 'We could not save your changes. Please try again.' }, 500)
  }
}
