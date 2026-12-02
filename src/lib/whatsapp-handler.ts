import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import type { Payload } from 'payload'
import { advance, askFor, CONTACT, type Ctx, type Data, type Incoming, type Step } from './whatsapp-flow'
import { downloadMedia, sendReply, type Reply } from './whatsapp'
import { otpRequired } from './otp'
import { siteUrl } from './seo'

export type InboundMessage = { id: string; from: string; incoming: Incoming }
const DOC_STEP = { identity: 'identity', address: 'proof', selfie: 'selfie' } as const
const CLAIM_DAYS = 7, IDLE_DAYS = 7, MAX_BYTES = 5 * 1024 * 1024
const sha = (v: string) => createHash('sha256').update(v).digest('hex')

/** Pulls the messages out of Meta's webhook body. Delivery receipts and anything unrecognised are ignored. */
export function parseMessages(body: unknown): InboundMessage[] {
  const out: InboundMessage[] = []
  const entries = (body as { entry?: unknown[] })?.entry
  if (!Array.isArray(entries)) return out
  for (const entry of entries) for (const change of ((entry as { changes?: unknown[] })?.changes ?? []) as { value?: { messages?: Record<string, any>[] } }[]) {
    for (const m of change?.value?.messages ?? []) {
      if (typeof m?.id !== 'string' || typeof m?.from !== 'string' || !/^\d{8,15}$/.test(m.from)) continue
      let incoming: Incoming = { kind: 'other' }
      if (m.type === 'text' && typeof m.text?.body === 'string') incoming = { kind: 'text', text: m.text.body.slice(0, 500) }
      else if (m.type === 'interactive') {
        const r = m.interactive?.button_reply ?? m.interactive?.list_reply
        if (r && typeof r.id === 'string') incoming = { kind: 'choice', id: r.id.slice(0, 200), title: String(r.title ?? '').slice(0, 100) }
      } else if (m.type === 'button' && typeof m.button?.payload === 'string') incoming = { kind: 'choice', id: m.button.payload.slice(0, 200), title: String(m.button.text ?? '') }
      else if ((m.type === 'image' || m.type === 'document') && typeof m[m.type]?.id === 'string') incoming = { kind: 'media', mediaId: m[m.type].id, mime: String(m[m.type].mime_type ?? '').split(';')[0] }
      out.push({ id: m.id, from: m.from, incoming })
    }
  }
  return out
}

// One conversation is handled one message at a time, so quick double taps cannot create two accounts.
const locks = new Map<string, Promise<unknown>>()
export function handleMessage(payload: Payload, m: InboundMessage) {
  const run = (locks.get(m.from) ?? Promise.resolve()).catch(() => undefined).then(() => process(payload, m))
  locks.set(m.from, run)
  void run.finally(() => { if (locks.get(m.from) === run) locks.delete(m.from) })
  return run
}

async function send(to: string, replies: Reply[]) {
  for (const r of replies) {
    try { await sendReply(to, r) } catch (e) { console.error('[whatsapp] send failed', e instanceof Error ? e.message : e); return }
  }
}

type Session = { id: number | string; phone: string; step: Step; data: Data | null; user?: number | { id: number } | null; application?: number | { id: number } | null; processedIds?: string[] | null; claimTokenHash?: string | null; claimExpiresAt?: string | null; optedOut?: boolean | null; lastMessageAt?: string | null }
const idOf = (v: number | { id: number } | null | undefined) => (v && typeof v === 'object' ? v.id : v) ?? null

async function process(payload: Payload, m: InboundMessage) {
  const phone = `+${m.from}`
  if (!/^\+260\d{9}$/.test(phone)) {
    await send(m.from, [{ type: 'text', text: 'Thank you for contacting Manshya Bank. Applications on WhatsApp are open to Zambian (+260) numbers for now. Please apply on our website: ' + siteUrl() + '/apply' }])
    return
  }
  const found = await payload.find({ collection: 'whatsapp-sessions', overrideAccess: true, depth: 0, limit: 1, where: { phone: { equals: phone } } })
  let session = found.docs[0] as unknown as Session | undefined
  if (session?.processedIds?.includes(m.id)) return // Meta retries deliveries; never act twice on one message
  const now = new Date()
  const idle = session?.lastMessageAt && now.getTime() - new Date(session.lastMessageAt).getTime() > IDLE_DAYS * 86_400_000
  const processedIds = [...(session?.processedIds ?? []), m.id].slice(-50)
  if (!session) session = await payload.create({ collection: 'whatsapp-sessions', overrideAccess: true, depth: 0, data: { phone, step: 'start', data: {}, processedIds } }) as unknown as Session
  else if (idle && !session.user) session = { ...session, step: 'start', data: {} }
  const save = async (patch: Record<string, unknown>) => {
    session = await payload.update({ collection: 'whatsapp-sessions', id: session!.id, overrideAccess: true, depth: 0, data: { processedIds, lastMessageAt: now.toISOString(), optedOut: false, ...patch } }) as unknown as Session
  }
  const ctx = (): Ctx => ({ siteUrl: siteUrl(), hasAccount: Boolean(idOf(session!.user)), otpRequired: otpRequired() })
  const step = (session.step || 'start') as Step
  const data = (session.data ?? {}) as Data

  try {
    const r = advance(step, data, m.incoming, ctx())
    let nextStep = r.step, nextData = r.data, replies = r.replies
    const fx = r.effect

    if (fx?.type === 'opt-out') {
      await save({ step: idOf(session.user) ? step : 'start', data: idOf(session.user) ? data : {}, optedOut: true })
      await send(m.from, replies); return
    }
    if (fx?.type === 'reset') { nextStep = 'accountType'; nextData = {} }
    if (fx?.type === 'create-account') {
      const err = await createOrUpdateAccount(payload, session, phone, data)
      if (err) { nextStep = 'email'; nextData = { ...data, email: undefined }; replies = [{ type: 'text', text: err }, ...askFor('email', data, ctx())] }
      else { const fresh = await newClaim(payload, session); session = fresh.session; nextData = {} }
    }
    if (fx?.type === 'store-media') {
      const failure = await storeMedia(payload, session, fx.mediaId, fx.doc)
      if (failure) {
        const back = DOC_STEP[fx.doc] as Step
        nextStep = back; replies = [{ type: 'text', text: failure }, ...askFor(back, data, ctx())]
      }
    }
    if (fx?.type === 'submit') {
      const out = await submitApplication(payload, session)
      if (out.error) { nextStep = 'review'; replies = [{ type: 'text', text: out.error }, ...askFor('review', data, ctx())] }
      else {
        const link = await newClaim(payload, session); session = link.session
        replies = [{ type: 'text', text: out.submitted
          ? `Thank you. Your application is submitted. Your reference is ${out.reference}. Our team will review it, and an application is not an approval. You can check progress any time by replying STATUS.`
          : 'Your details and documents are saved, but the application is not submitted yet. For your security, you still need to confirm your email address on our website.' },
          { type: 'text', text: `To sign in online and follow your application, set your password here (link works once, for ${CLAIM_DAYS} days):\n${siteUrl()}/claim-account?token=${link.token}` }]
      }
    }
    if (fx?.type === 'status') replies = [{ type: 'text', text: await statusText(payload, session) }]
    if (fx?.type === 'website-link') {
      if (session.claimTokenHash || !idOf(session.user)) { const link = await newClaim(payload, session); session = link.session; replies = [{ type: 'text', text: `Continue on the website (link works once, for ${CLAIM_DAYS} days):\n${siteUrl()}/claim-account?token=${link.token}` }] }
      else replies = [{ type: 'text', text: `You have already set up your online login. Sign in at ${siteUrl()}/apply with your email. ${CONTACT}` }]
    }
    await save({ step: nextStep, data: idOf(session.user) && nextStep !== 'accountType' && fx?.type !== 'reset' ? null : nextData })
    await send(m.from, replies)
  } catch (error) {
    console.error('[whatsapp] handler error', error instanceof Error ? error.message : error)
    await save({}).catch(() => undefined)
    await send(m.from, [{ type: 'text', text: `Sorry, something went wrong on our side. Please try again in a moment, or ${CONTACT}` }])
  }
}

async function newClaim(payload: Payload, session: Session) {
  const token = randomBytes(24).toString('base64url')
  const updated = await payload.update({ collection: 'whatsapp-sessions', id: session.id, overrideAccess: true, depth: 0, data: { claimTokenHash: sha(token), claimExpiresAt: new Date(Date.now() + CLAIM_DAYS * 86_400_000).toISOString() } }) as unknown as Session
  return { token, session: updated }
}

const asUser = (u: { id: number | string }) => ({ ...u, collection: 'users' as const }) as never

/** Returns an error message for the person, or null on success. Never says whether an email is already registered in a way that helps a stranger. */
async function createOrUpdateAccount(payload: Payload, session: Session, phone: string, d: Data): Promise<string | null> {
  const fields = { accountType: d.accountType, fullName: d.fullName, birthDate: d.birthDate, nationality: d.nationality, idType: d.idType, idNumber: d.idNumber, address: d.address, city: d.city, province: d.province, employment: d.employment, sourceOfFunds: d.sourceOfFunds, monthlyIncome: d.monthlyIncome, politicallyExposed: d.politicallyExposed, phone, termsAccepted: true, privacyAccepted: true }
  let userId = idOf(session.user)
  if (!userId) {
    try {
      const created = await payload.create({ collection: 'users', overrideAccess: false, depth: 0, context: { publicSignup: true }, data: { name: d.fullName!, email: d.email!, password: randomBytes(24).toString('base64url') } })
      userId = created.id
      await payload.update({ collection: 'users', id: userId, overrideAccess: true, depth: 0, data: { phoneVerifiedAt: new Date().toISOString(), verifiedPhone: phone } })
    } catch (e) {
      console.error('[whatsapp] signup failed', e instanceof Error ? e.message : e)
      return 'We could not use that email address. If you already have a Manshya login, apply on our website instead, or send a different email address.'
    }
  }
  const user = await payload.findByID({ collection: 'users', id: userId, overrideAccess: true, depth: 0 })
  const existing = await payload.find({ collection: 'applications', overrideAccess: true, depth: 0, limit: 1, where: { owner: { equals: userId } } })
  let applicationId = existing.docs[0]?.id
  if (applicationId) {
    await payload.update({ collection: 'applications', id: applicationId, overrideAccess: true, user: asUser(user), context: { applicationMutation: true }, depth: 0, data: fields as never })
  } else {
    const created = await payload.create({ collection: 'applications', overrideAccess: true, user: asUser(user), context: { applicationMutation: true }, depth: 0, data: { ...fields, channel: 'whatsapp' } as never })
    applicationId = created.id
  }
  await payload.update({ collection: 'whatsapp-sessions', id: session.id, overrideAccess: true, depth: 0, data: { user: userId, application: applicationId, consentAt: new Date().toISOString() } })
  session.user = userId as number; session.application = applicationId as number
  return null
}

async function storeMedia(payload: Payload, session: Session, mediaId: string, kind: 'identity' | 'address' | 'selfie'): Promise<string | null> {
  const userId = idOf(session.user), applicationId = idOf(session.application)
  if (!userId || !applicationId) return 'Your application is not started yet. Reply RESTART to begin.'
  let file
  try { file = await downloadMedia(mediaId, MAX_BYTES) } catch (e) {
    return e instanceof Error && /large/i.test(e.message) ? 'That file is larger than 5 MB. Please send a smaller photo.' : 'I could not receive that file. Please send it again.'
  }
  const ext = file.mime === 'application/pdf' ? 'pdf' : file.mime === 'image/png' ? 'png' : file.mime === 'image/jpeg' ? 'jpg' : ''
  if (!ext || (kind !== 'address' && ext === 'pdf')) return kind === 'address' ? 'I can only accept a JPG or PNG photo, or a PDF.' : 'I can only accept a JPG or PNG photo.'
  const user = await payload.findByID({ collection: 'users', id: userId, overrideAccess: true, depth: 0 })
  try {
    // A newly sent document replaces an earlier one of the same kind (for example after "Start over").
    await payload.delete({ collection: 'application-documents', overrideAccess: true, where: { and: [{ application: { equals: applicationId } }, { kind: { equals: kind } }] } })
    await payload.create({ collection: 'application-documents', overrideAccess: true, user: asUser(user), context: { documentUpload: true }, depth: 0, data: { application: applicationId as number, kind } as never, file: { data: file.bytes, mimetype: file.mime, name: `${kind}-${randomBytes(4).toString('hex')}.${ext}`, size: file.bytes.length } })
  } catch (e) {
    console.error('[whatsapp] document rejected', e instanceof Error ? e.message : e)
    return 'That file could not be accepted. Please send a clear JPG or PNG photo' + (kind === 'address' ? ' or a PDF.' : '.')
  }
  return null
}

async function submitApplication(payload: Payload, session: Session): Promise<{ error?: string; submitted?: boolean; reference?: string }> {
  const userId = idOf(session.user), applicationId = idOf(session.application)
  if (!userId || !applicationId) return { error: 'Your application is not started yet. Reply RESTART to begin.' }
  const user = await payload.findByID({ collection: 'users', id: userId, overrideAccess: true, depth: 0 })
  if (otpRequired() && !user.emailVerifiedAt) return { submitted: false }
  try {
    const done = await payload.update({ collection: 'applications', id: applicationId, overrideAccess: true, user: asUser(user), context: { applicationMutation: true, submitApplication: true }, depth: 0, data: { termsAccepted: true, privacyAccepted: true } as never })
    return { submitted: true, reference: done.demoAccountNumber ?? '' }
  } catch (e) {
    return { error: (e instanceof Error ? e.message : 'Your application could not be submitted.').slice(0, 300) }
  }
}

async function statusText(payload: Payload, session: Session) {
  const id = idOf(session.application)
  if (!id) return `You have not started an application yet. Reply START. ${CONTACT}`
  const app = await payload.findByID({ collection: 'applications', id, overrideAccess: true, depth: 0 })
  const ref = app.demoAccountNumber ? ` Reference ${app.demoAccountNumber}.` : ''
  switch (app.status) {
    case 'draft': return 'Your application is saved but not submitted yet. Reply WEBSITE for a link to finish it online.'
    case 'submitted': case 'under-review': return `Your application is with our team for review.${ref} We will contact you if we need anything.`
    case 'needs-information': return `We need a little more from you.${app.applicantMessage ? ' ' + app.applicantMessage : ''} Reply WEBSITE for a link to update your application, or ${CONTACT}`
    case 'approved': return `Good news: your application has been approved.${ref} Make your first deposit to activate the account, then sign in online. ${CONTACT}`
    case 'declined': return `We could not approve your application.${ref} ${CONTACT}`
    default: return `Your application is being processed.${ref}`
  }
}

/** Housekeeping: forget half-finished conversations from people who never created an application. */
export async function sweepSessions(payload: Payload) {
  try {
    await payload.delete({ collection: 'whatsapp-sessions', overrideAccess: true, where: { and: [{ user: { exists: false } }, { lastMessageAt: { less_than: new Date(Date.now() - 30 * 86_400_000).toISOString() } }] } })
  } catch { /* housekeeping only */ }
}

/** Turns a claim link token into a password-set. Returns the user's email on success; the caller signs them in. */
export async function claimAccount(payload: Payload, token: string, password: string): Promise<{ email: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null
  const found = await payload.find({ collection: 'whatsapp-sessions', overrideAccess: true, depth: 0, limit: 1, where: { claimTokenHash: { equals: sha(token) } } })
  const s = found.docs[0] as unknown as Session | undefined
  const userId = idOf(s?.user)
  if (!s || !userId || !s.claimExpiresAt || new Date(s.claimExpiresAt).getTime() < Date.now()) return null
  const user = await payload.update({ collection: 'users', id: userId, overrideAccess: true, depth: 0, data: { password } })
  await payload.update({ collection: 'whatsapp-sessions', id: s.id, overrideAccess: true, depth: 0, data: { claimTokenHash: null, claimExpiresAt: null } })
  return { email: user.email }
}

/** Best-effort WhatsApp notice when staff decide an application. Free text only works inside Meta's 24-hour window; it never blocks the decision. */
export async function notifyDecision(payload: Payload, applicationId: number | string, text: string) {
  try {
    const found = await payload.find({ collection: 'whatsapp-sessions', overrideAccess: true, depth: 0, limit: 1, where: { and: [{ application: { equals: applicationId } }, { optedOut: { not_equals: true } }] } })
    const s = found.docs[0] as unknown as Session | undefined
    if (s) await sendReply(s.phone.replace(/^\+/, ''), { type: 'text', text })
  } catch (e) { console.error('[whatsapp] decision notice not sent', e instanceof Error ? e.message : e) }
}
