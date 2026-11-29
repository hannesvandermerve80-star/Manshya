/**
 * Outbound email (Resend) and SMS (Twilio). Nothing is faked: if the keys are missing, sending fails
 * and callers tell the person. Set these in Railway: RESEND_API_KEY, EMAIL_FROM, TWILIO_ACCOUNT_SID,
 * TWILIO_AUTH_TOKEN and TWILIO_FROM (or TWILIO_MESSAGING_SERVICE_SID).
 *
 * OTP_DELIVERY=console prints codes to the server log for local testing only. It is refused on Railway.
 */
const consoleMode = () => process.env.OTP_DELIVERY === 'console' && !process.env.RAILWAY_ENVIRONMENT

export async function sendEmail({ to, subject, text }: { to: string; subject: string; text: string }) {
  if (consoleMode()) { console.log(`[dev email] to=${to} subject=${subject}\n${text}`); return }
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM
  if (!key || !from) throw new Error('Email is not configured (RESEND_API_KEY, EMAIL_FROM).')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text }),
  })
  if (!response.ok) throw new Error(`Email provider returned ${response.status}.`)
}

export async function sendSms({ to, text }: { to: string; text: string }) {
  if (consoleMode()) { console.log(`[dev sms] to=${to}\n${text}`); return }
  const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN
  const from = process.env.TWILIO_FROM, service = process.env.TWILIO_MESSAGING_SERVICE_SID
  if (!sid || !token || (!from && !service)) throw new Error('SMS is not configured (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM).')
  const body = new URLSearchParams({ To: to, Body: text })
  if (service) body.set('MessagingServiceSid', service); else body.set('From', from!)
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  })
  if (!response.ok) throw new Error(`SMS provider returned ${response.status}.`)
}

/** Best-effort customer notice (account approved, deposit received). Never blocks the action that triggered it. */
export async function notifyEmail(to: string, subject: string, text: string) {
  try { await sendEmail({ to, subject, text }) } catch (error) { console.error('[notify] email not sent:', error instanceof Error ? error.message : error) }
}
