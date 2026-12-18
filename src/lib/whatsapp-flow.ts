import { provinces, validateApplication, type ApplicationValues } from './application-validation'
import type { Reply } from './whatsapp'

/**
 * The WhatsApp account-opening conversation, as a pure function so it can be tested without WhatsApp.
 * It collects exactly what the website form collects and nothing more, and every value goes through the same validation.
 */
export type Step = 'start' | 'accountType' | 'fullName' | 'birthDate' | 'nationality' | 'idType' | 'idNumber' | 'address' | 'city' | 'province' | 'employment' | 'sourceOfFunds' | 'monthlyIncome' | 'pep' | 'email' | 'terms' | 'identity' | 'proof' | 'selfie' | 'review' | 'done'
export type Data = Partial<Pick<ApplicationValues, 'accountType' | 'fullName' | 'birthDate' | 'nationality' | 'idType' | 'idNumber' | 'address' | 'city' | 'province' | 'employment' | 'sourceOfFunds' | 'monthlyIncome' | 'politicallyExposed'>> & { email?: string }
export type Incoming = { kind: 'text'; text: string } | { kind: 'choice'; id: string; title: string } | { kind: 'media'; mediaId: string; mime: string } | { kind: 'other' }
export type Effect =
  | { type: 'create-account' } | { type: 'store-media'; mediaId: string; doc: 'identity' | 'address' | 'selfie' } | { type: 'submit' }
  | { type: 'status' } | { type: 'website-link' } | { type: 'reset' } | { type: 'opt-out' }
export type Result = { step: Step; data: Data; replies: Reply[]; effect?: Effect }
export type Ctx = { siteUrl: string; hasAccount: boolean; otpRequired: boolean }

export const CONTACT = 'You can also call +260 955 548 500.'
const t = (text: string): Reply => ({ type: 'text', text })
const yesNo = (text: string): Reply => ({ type: 'buttons', text, buttons: [{ id: 'v:yes', title: 'Yes' }, { id: 'v:no', title: 'No' }] })
const EMPLOYMENT = ['Employed', 'Self-employed', 'Student', 'Retired', 'Other']
const FUNDS = ['Salary', 'Business income', 'Savings', 'Pension', 'Family support', 'Other']
const list = (text: string, button: string, rows: string[]): Reply => ({ type: 'list', text, button, rows: rows.map(r => ({ id: `v:${r}`, title: r })) })

export const INTRO = (siteUrl: string): Reply[] => [
  t('Welcome to Manshya Bank. I can help you apply for an account in a few minutes, right here.'),
  t('Before we start:\n\u2022 Manshya is a digital bank run by VINK Group Pty Ltd and licensed by the Bank of Zambia. Your application is reviewed by our team, and nothing here is an approval.\n\u2022 I will ask for your personal details, a photo of your ID, proof of address and a selfie.\n\u2022 WhatsApp is run by Meta, and the photos you send pass through it. If you prefer, apply on our website instead.\n\u2022 Reply STOP at any time to end, or WEBSITE for a link to continue online.\n\nOur privacy notice: ' + siteUrl + '/privacy'),
]

const ASK: Record<Step, (d: Data, c: Ctx) => Reply[]> = {
  start: (_d, c) => [...INTRO(c.siteUrl), { type: 'buttons', text: 'Would you like to start your application?', buttons: [{ id: 'v:start', title: 'Start' }, { id: 'v:cancel', title: 'Not now' }] }],
  accountType: () => [{ type: 'buttons', text: 'Which account would you like? Business accounts need company documents and owner details: apply for those on our website.', buttons: [{ id: 'v:Everyday', title: 'Everyday' }, { id: 'v:Savings', title: 'Savings' }] }],
  fullName: () => [t('What is your full name, exactly as it appears on your ID?')],
  birthDate: () => [t('What is your date of birth? Please write it as DD/MM/YYYY, for example 25/03/1990. You must be 18 or older.')],
  nationality: () => [{ type: 'buttons', text: 'What is your nationality?', buttons: [{ id: 'v:Zambian', title: 'Zambian' }, { id: 'v:other', title: 'Other' }] }],
  idType: () => [{ type: 'buttons', text: 'Which ID will you use?', buttons: [{ id: 'v:NRC', title: 'NRC' }, { id: 'v:Passport', title: 'Passport' }] }],
  idNumber: d => [t(d.idType === 'NRC' ? 'What is your NRC number? For example 123456/78/9.' : 'What is your passport number?')],
  address: () => [t('What is your home address (street or plot, and area)?')],
  city: () => [t('Which town or city do you live in?')],
  province: () => [list('Which province do you live in?', 'Choose province', provinces)],
  employment: () => [list('What is your employment status?', 'Choose one', EMPLOYMENT)],
  sourceOfFunds: () => [list('Where will the money in your account mainly come from?', 'Choose one', FUNDS)],
  monthlyIncome: () => [t('Roughly how much do you earn each month, in kwacha? Reply with a number, for example 5000. Reply 0 if you have no income.')],
  pep: () => [yesNo('Are you, or is a close family member or close associate of yours, a prominent public official (for example a minister, judge, senior officer or party leader)?')],
  email: () => [t('What is your email address? We use it for your online login and for official notices.')],
  terms: (_d, c) => [{ type: 'buttons', text: `Please read our application terms (${c.siteUrl}/terms) and privacy notice (${c.siteUrl}/privacy). Do you confirm the details you gave are true, and do you accept them?`, buttons: [{ id: 'v:agree', title: 'I agree' }, { id: 'v:cancel', title: 'Cancel' }] }],
  identity: d => [t(`Now please send a clear photo of your ${d.idType === 'Passport' ? 'passport photo page' : 'NRC (front)'}. Take it in good light with all four corners visible.`)],
  proof: () => [t('Next, send a photo or PDF of a proof of address, such as a utility bill or bank statement from the last 3 months.')],
  selfie: () => [t('Last, send a clear selfie of your face, taken now, with no hat or sunglasses. Our team compares it with your ID.')],
  review: d => [{ type: 'buttons', text: summary(d), buttons: [{ id: 'v:submit', title: 'Submit' }, { id: 'v:restart', title: 'Start over' }] }],
  done: () => [t('Your application is with our team. Reply STATUS for an update, WEBSITE to continue online, or call +260 955 548 500.')],
}

export const askFor = (step: Step, data: Data, ctx: Ctx) => ASK[step](data, ctx)

export function summary(d: Data) {
  return `Please check your details:\n\nAccount: ${d.accountType}\nName: ${d.fullName}\nDate of birth: ${d.birthDate}\nNationality: ${d.nationality}\n${d.idType}: ${d.idNumber}\nAddress: ${d.address}, ${d.city}, ${d.province}\nWork: ${d.employment}; funds: ${d.sourceOfFunds}\nMonthly income: K${d.monthlyIncome}\nPublic official: ${d.politicallyExposed ? 'Yes' : 'No'}\nEmail: ${d.email}\n\nSubmit your application?`
}

type Accept = { ok: true; patch: Partial<Data>; next: Step } | { ok: false; error: string }
const bad = (error: string): Accept => ({ ok: false, error })
const valueOf = (i: Incoming) => (i.kind === 'choice' ? i.id.replace(/^v:/, '') : i.kind === 'text' ? i.text.trim() : '')
const pick = (v: string, options: readonly string[]) => options.find(o => o.toLowerCase() === v.toLowerCase())
const field = (name: keyof ApplicationValues, value: unknown) => validateApplication({ [name]: value } as Partial<ApplicationValues>, false)[name]

export function parseDate(raw: string) {
  const m = raw.trim().match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})$/) ?? raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return ''
  return m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}
export function parseNrc(raw: string) {
  const digits = raw.replace(/\D/g, '')
  return digits.length === 9 && !/[^\d/\s-]/.test(raw) ? `${digits.slice(0, 6)}/${digits.slice(6, 8)}/${digits.slice(8)}` : raw.trim()
}
export function parseMoney(raw: string) {
  const cleaned = raw.toLowerCase().replace(/zmw|kwacha|k|,|\s/g, '')
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return NaN
  return Math.round(Number(cleaned))
}

const ACCEPT: Partial<Record<Step, (i: Incoming, d: Data) => Accept>> = {
  accountType: i => { const v = pick(valueOf(i), ['Everyday', 'Savings']); return v ? { ok: true, patch: { accountType: v }, next: 'fullName' } : bad('Please tap Everyday or Savings. Business accounts are opened on our website.') },
  fullName: i => { const v = valueOf(i).replace(/\s+/g, ' '); return v.length >= 3 && v.length <= 100 && /\s/.test(v) && !/[0-9@]/.test(v) ? { ok: true, patch: { fullName: v }, next: 'birthDate' } : bad('Please write your first name and surname, as on your ID.') },
  birthDate: i => { const iso = parseDate(valueOf(i)); const e = iso ? field('birthDate', iso) : 'Use DD/MM/YYYY, for example 25/03/1990.'; return e ? bad(e) : { ok: true, patch: { birthDate: iso }, next: 'nationality' } },
  nationality: i => { const v = valueOf(i); if (v.toLowerCase() === 'other') return { ok: true, patch: {}, next: 'nationality' } ; return v.length >= 3 && v.length <= 60 && !/[0-9@]/.test(v) ? { ok: true, patch: { nationality: v.charAt(0).toUpperCase() + v.slice(1) }, next: 'idType' } : bad('Please tell me your nationality.') },
  idType: i => { const v = pick(valueOf(i), ['NRC', 'Passport']); return v ? { ok: true, patch: { idType: v as 'NRC' | 'Passport' }, next: 'idNumber' } : bad('Please tap NRC or Passport.') },
  idNumber: (i, d) => { const v = d.idType === 'NRC' ? parseNrc(valueOf(i)) : valueOf(i).toUpperCase(); const e = field('idNumber', v) ?? (validateApplication({ idType: d.idType, idNumber: v }).idNumber); return e || v.length < 5 ? bad(e || 'That looks too short.') : { ok: true, patch: { idNumber: v }, next: 'address' } },
  address: i => { const v = valueOf(i); return v.length >= 5 && v.length <= 200 ? { ok: true, patch: { address: v }, next: 'city' } : bad('Please give your street or plot and area.') },
  city: i => { const v = valueOf(i); return v.length >= 2 && v.length <= 80 ? { ok: true, patch: { city: v }, next: 'province' } : bad('Please tell me your town or city.') },
  province: i => { const v = pick(valueOf(i), provinces); return v ? { ok: true, patch: { province: v }, next: 'employment' } : bad('Please choose a province from the list.') },
  employment: i => { const v = pick(valueOf(i), EMPLOYMENT); return v ? { ok: true, patch: { employment: v }, next: 'sourceOfFunds' } : bad('Please choose from the list.') },
  sourceOfFunds: i => { const v = pick(valueOf(i), FUNDS); return v ? { ok: true, patch: { sourceOfFunds: v }, next: 'monthlyIncome' } : bad('Please choose from the list.') },
  monthlyIncome: i => { const n = parseMoney(valueOf(i)); return Number.isFinite(n) && n >= 0 && n <= 1e10 ? { ok: true, patch: { monthlyIncome: n }, next: 'pep' } : bad('Please reply with a number, for example 5000.') },
  pep: i => { const v = valueOf(i).toLowerCase(); return v === 'yes' || v === 'no' ? { ok: true, patch: { politicallyExposed: v === 'yes' }, next: 'email' } : bad('Please tap Yes or No.') },
  email: i => { const v = valueOf(i).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254 ? { ok: true, patch: { email: v }, next: 'terms' } : bad('That does not look like an email address. Please check it.') },
}

/** Moves the conversation on by one message. */
export function advance(step: Step, data: Data, incoming: Incoming, ctx: Ctx): Result {
  const text = incoming.kind === 'text' ? incoming.text.trim().toLowerCase() : ''
  const ask = (s: Step, d = data) => ASK[s](d, ctx)
  // Words that work at any time.
  if (['stop', 'unsubscribe', 'cancel'].includes(text) || (incoming.kind === 'choice' && incoming.id === 'v:cancel')) return { step, data, replies: [t('No problem. I have stopped. Message us any time to start again.')], effect: { type: 'opt-out' } }
  if (['restart', 'start over'].includes(text) || (incoming.kind === 'choice' && incoming.id === 'v:restart')) return { step: 'accountType', data: {}, replies: [t('Starting again.'), ...ask('accountType', {})], effect: { type: 'reset' } }
  if (text === 'status') return { step, data, replies: [], effect: { type: 'status' } }
  if (text === 'website' || text === 'link') return ctx.hasAccount ? { step, data, replies: [], effect: { type: 'website-link' } } : { step, data, replies: [t(`You can apply on the website at ${ctx.siteUrl}/apply, or carry on here.`), ...(step === 'start' ? [] : ask(step))] }
  if (text === 'help') return { step, data, replies: [t(`${CONTACT} We are available to help with your application.`), ...(step === 'start' || step === 'done' ? [] : ask(step))] }

  if (step === 'start') {
    if (incoming.kind === 'choice' && incoming.id === 'v:start') return { step: 'accountType', data, replies: ask('accountType') }
    if (text === 'start' || text === 'yes') return { step: 'accountType', data, replies: ask('accountType') }
    return { step: 'start', data, replies: ask('start') }
  }
  if (step === 'done') return { step, data, replies: [], effect: { type: 'status' } }

  if (step === 'terms') {
    return incoming.kind === 'choice' && incoming.id === 'v:agree' || text === 'i agree' || text === 'agree'
      ? { step: 'identity', data, replies: [t('Thank you. I have started your application.'), ...ask('identity')], effect: { type: 'create-account' } }
      : { step, data, replies: [t('Please tap "I agree" to continue, or STOP to end.'), ...ask('terms')] }
  }
  if (step === 'identity' || step === 'proof' || step === 'selfie') {
    if (incoming.kind !== 'media') return { step, data, replies: [t(step === 'proof' ? 'Please send a photo or PDF.' : 'Please send a photo.'), ...ask(step)] }
    const doc = step === 'identity' ? 'identity' : step === 'proof' ? 'address' : 'selfie'
    const allowed = step === 'proof' ? ['image/jpeg', 'image/png', 'application/pdf'] : ['image/jpeg', 'image/png']
    if (!allowed.includes(incoming.mime)) return { step, data, replies: [t(step === 'proof' ? 'I can only accept a JPG or PNG photo, or a PDF.' : 'I can only accept a JPG or PNG photo.'), ...ask(step)] }
    const next: Step = step === 'identity' ? 'proof' : step === 'proof' ? 'selfie' : 'review'
    return { step: next, data, replies: [t('Received, thank you.'), ...ask(next)], effect: { type: 'store-media', mediaId: incoming.mediaId, doc } }
  }
  if (step === 'review') {
    if (incoming.kind === 'choice' && incoming.id === 'v:submit' || text === 'submit') return { step: 'done', data, replies: [], effect: { type: 'submit' } }
    return { step, data, replies: ask('review') }
  }
  const accept = ACCEPT[step]
  if (!accept) return { step, data, replies: ask(step) }
  if (incoming.kind === 'media' || incoming.kind === 'other') return { step, data, replies: [t('Please reply with text, or tap one of the options.'), ...ask(step)] }
  const r = accept(incoming, data)
  if (!r.ok) return { step, data, replies: [t(r.error)] }
  const merged = { ...data, ...r.patch }
  return { step: r.next, data: merged, replies: ask(r.next, merged) }
}
