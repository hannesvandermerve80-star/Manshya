import { getPayload, APIError, type RequiredDataFromCollectionSlug } from 'payload'
import config from '@payload-config'
import { appAuth } from '@/lib/app-auth'
import { applicationFields, validateApplication, type ApplicationValues } from '@/lib/application-validation'
import { randomUUID } from 'node:crypto'
import { checkOrigin, rateLimit, readJsonObject, readMultipart } from '@/lib/request-security'
import { validateSupport, type SupportValues } from '@/lib/support-validation'

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
type Context = { params: Promise<{ operation: string }> }
export async function GET(_request: Request, context: Context) {
  const operation = (await context.params).operation
  if (!['identity', 'session', 'security'].includes(operation)) return json({ error: 'Not found.' }, 404)
  try {
    const user = await appAuth.currentUser()
    if (!user) return operation === 'security' ? json({ error: 'Please sign in to view security settings.' }, 401) : json({ user: null, application: null, documents: [], requests: [] })
    if (operation === 'identity') return json({ user: { name: user.name } })
    const payload = await getPayload({ config })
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
    return json({ user: { id: user.id, name: user.name, email: user.email }, application: applications.docs[0] ?? null, documents: documents.docs.map(doc => ({ id: doc.id, filename: doc.filename, kind: doc.kind, filesize: doc.filesize, createdAt: doc.createdAt })), requests: requests.docs })
  } catch (error) { console.error(`[banking/${operation}]`, error); return json({ error: 'Unable to load your application. Please try again.' }, 503) }
}
export async function POST(request: Request, context: Context) {
  try {
    checkOrigin(request)
    const { operation } = await context.params
    if (!['signup', 'login', 'logout', 'logout-all', 'change-password', 'profile', 'support', 'save', 'submit', 'upload'].includes(operation)) return json({ error: 'Not found.' }, 404)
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
      if (!['identity', 'address', 'supporting'].includes(String(kind))) return json({ error: 'Choose a document category.' }, 400)
      if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024) return json({ error: 'Choose a PDF, JPG, or PNG up to 5 MB.' }, 400)
      const extensions: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
      if (!extensions[file.type]) return json({ error: 'Only PDF, JPG, and PNG files are accepted.' }, 400)
      await payload.create({
        collection: 'application-documents', overrideAccess: false, user, context: { documentUpload: true },
        data: { application: application.id, owner: user.id, kind: kind as 'identity' | 'address' | 'supporting' },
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
