#!/usr/bin/env node
// ISO 8583 card network simulator, for development and the sandbox only (never production).
// Sends a scripted series of ISO 8583 messages to /card-network/iso8583 on a Manshya deployment running
// CARD_NETWORK=iso8583-sandbox, signed with CARD_NETWORK_WEBHOOK_SECRET (read from the environment, never printed),
// and prints each request and response field by field.
//
//   CARD_NETWORK_WEBHOOK_SECRET=... node scripts/iso8583-sim.mjs --base http://localhost:3000 --token tok_abc --amount 125.50
//
// Steps: echo (0800), authorisation (0100), completion for the full amount (0220), partial refund (0200, processing 20),
// a second authorisation and its reversal (0400). Use a sandbox card token; never a card number.
import '../tests/helpers/ts-resolve.mjs'
import { createHmac } from 'node:crypto'

const iso = await import('../src/lib/iso8583.ts')
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
const base = arg('base', 'http://localhost:3000')
const token = arg('token')
const amountMinor = Math.round(Number(arg('amount', '100')) * 100)
const currency = arg('currency', 'ZMW')
const acquirer = arg('acquirer', '999001')
const secret = process.env.CARD_NETWORK_WEBHOOK_SECRET ?? ''

if (!token || !/^[A-Za-z0-9_-]{6,80}$/.test(token)) { console.error('Give a sandbox card token: --token tok_...'); process.exit(2) }
if (secret.length < 32) { console.error('Set CARD_NETWORK_WEBHOOK_SECRET (at least 32 characters) in the environment.'); process.exit(2) }
if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) { console.error('Give a positive --amount.'); process.exit(2) }
const cur = iso.numericCurrency(currency)
if (!cur) { console.error(`Unsupported currency ${currency}.`); process.exit(2) }

const stamp = Date.now().toString().slice(-7)
let stan = 0
const now = () => { const d = new Date(); const p = n => String(n).padStart(2, '0'); return `${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}` }
const rrn = k => `S${stamp}${k}`.padEnd(12, '0').slice(0, 12)
const common = k => ({ 7: now(), 11: String(++stan).padStart(6, '0'), 32: acquirer, 37: rrn(k) })
const amt = n => String(n).padStart(12, '0')

async function send(label, msg) {
  const raw = iso.encodeIso(msg), ts = Math.floor(Date.now() / 1000)
  const sig = createHmac('sha256', secret).update(`${ts}.iso8583.${raw}`).digest('hex')
  const res = await fetch(`${base.replace(/\/$/, '')}/card-network/iso8583`, { method: 'POST', headers: { 'content-type': 'text/plain', 'x-card-timestamp': String(ts), 'x-card-signature': sig }, body: raw })
  const text = await res.text()
  console.log(`\n== ${label}\n>> ${msg.mti} ${JSON.stringify(msg.fields)}`)
  if (!res.ok) { console.log(`<< HTTP ${res.status} ${text.slice(0, 200)}`); return null }
  const reply = iso.decodeIso(text)
  console.log(`<< ${reply.mti} response ${reply.fields[39]}${reply.fields[38] ? ` approval ${reply.fields[38]}` : ''}`)
  return reply
}

const auth = (k, minor) => ({ mti: '0100', fields: { 3: '000000', 4: amt(minor), ...common(k), 18: '5411', 22: '071', 41: 'SIM00001', 43: 'Manshya Sandbox Store    Lusaka       ZM', 48: iso.writeTlv({ TK: token }), 49: cur } })
await send('Echo', { mti: '0800', fields: { 7: now(), 11: String(++stan).padStart(6, '0'), 70: '301' } })
const a = await send('Authorisation', auth('A', amountMinor))
if (a?.fields[39] === '00') {
  await send('Completion', { mti: '0220', fields: { 3: '000000', 4: amt(amountMinor), ...common('A') } })
  await send('Refund (half)', { mti: '0200', fields: { 3: '200000', 4: amt(Math.floor(amountMinor / 2)), ...common('R'), 48: iso.writeTlv({ OR: rrn('A') }) } })
}
const b = await send('Second authorisation', auth('B', Math.min(amountMinor, 1000)))
if (b?.fields[39] === '00') await send('Reversal', { mti: '0400', fields: { 3: '000000', ...common('B') } })
