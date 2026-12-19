import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32, inflateRawSync } from 'node:zlib'
import './helpers/ts-resolve.mjs'

const r = await import('../src/lib/atm-reports.ts')
const f = await import('../src/lib/export-formats.ts')

const now = Date.parse('2026-12-19T10:00:00Z')
const live = new Date(now - 30_000).toISOString()
const cas = (position, currency, denomination, notes, status = 'in-service') => ({ position, currency, denomination, capacity: 1000, notes, status })
const terminals = [
  { id: 1, terminalId: 'LSK1', displayName: 'Cairo Rd', status: 'online', lastHeartbeatAt: live, country: 'ZM', location: { city: 'Lusaka', address: 'Cairo Rd', latitude: -15.42, longitude: 28.28 }, cassettes: [cas('C1', 'ZMW', 100, 100), cas('C2', 'USD', 20, 50)] },
  { id: 2, terminalId: 'LSK2', displayName: 'Airport', status: 'maintenance', lastHeartbeatAt: live, country: 'ZM', location: { city: 'lusaka ', address: 'KKIA' }, cassettes: [cas('C1', 'ZMW', 50, 0), cas('C2', 'EUR', 50, 10, 'fault')] },
  { id: 3, terminalId: 'JHB1', displayName: 'Sandton', status: 'online', lastHeartbeatAt: null, country: 'ZA', location: { city: 'Johannesburg', latitude: -26.1, longitude: 28.05 }, cassettes: [cas('C1', 'ZAR', 200, 10)] },
  { id: 4, terminalId: 'OLD', status: 'retired', cassettes: [] },
]
const tx = (o) => ({ terminal: 1, type: 'withdrawal', status: 'completed', amount: 10_000, createdAt: '2026-12-18T08:00:00Z', ...o })
const txs = [
  tx({ reference: 'A' }), // legacy kwacha K100
  tx({ reference: 'B', amount: 279_583, cashCurrency: 'USD', cashAmount: 10_000, fees: { fxFee: 4_110, atmFee: 1_500, currency: 'ZMW' }, quote: 'QATM1' }),
  tx({ reference: 'C', status: 'reversed', amount: 30_650, cashCurrency: 'ZMW', cashAmount: 30_000, fees: { fxFee: 0, atmFee: 650, currency: 'ZMW' } }),
  tx({ reference: 'D', status: 'declined' }),
  tx({ reference: 'E', status: 'unconfirmed' }),
  tx({ reference: 'F', type: 'deposit', amount: 5_000 }),
  tx({ reference: 'G', terminal: { id: 3 }, amount: 20_550, cashCurrency: 'ZAR', cashAmount: 20_000, fees: { fxFee: 0, atmFee: 550, currency: 'ZAR' }, createdAt: '2026-12-18T23:30:00Z' }),
]

test('geography groups by country and city (case and spaces ignored), skips retired, counts who can pay what now', () => {
  const g = r.geography(terminals, now)
  assert.equal(g.length, 2)
  const lsk = g.find(x => x.city === 'Lusaka')
  assert.deepEqual([lsk.terminals, lsk.online, lsk.inService], [2, 2, 1])
  assert.deepEqual(lsk.cash, { ZMW: 1_000_000, USD: 100_000, EUR: 50_000 })
  assert.deepEqual(lsk.currencies, { ZMW: 1, USD: 1 }, 'machine in maintenance and faulty cassette do not count')
  const jhb = g.find(x => x.country === 'ZA')
  assert.deepEqual([jhb.online, jhb.currencies], [0, {}], 'offline machine pays nothing')
})

test('activity: debits in account currency, cash in banknote currency, fees only from completed payouts', () => {
  const a = r.activity(txs)
  assert.equal(a.withdrawals, 3)
  assert.deepEqual(a.withdrawn, { ZMW: 289_583, ZAR: 20_550 })
  assert.deepEqual(a.cashPaid, { ZMW: 10_000, USD: 10_000, ZAR: 20_000 })
  assert.deepEqual(a.fxFees, { ZMW: 4_110 })
  assert.deepEqual(a.atmFees, { ZMW: 1_500, ZAR: 550 }, 'the reversed K6.50 fee was returned, so it is not revenue')
  assert.deepEqual([a.converted, a.declined, a.reversed, a.unsettled, a.deposits], [1, 1, 1, 1, 1])
  assert.deepEqual(a.deposited, { ZMW: 5_000 })
})

test('forecast: days of cash per machine and currency, critical first; idle when nothing paid', () => {
  const from = new Date('2026-12-17T22:00:00Z'), to = new Date('2026-12-19T22:00:00Z') // two Lusaka days; now is 1.5 days in
  const rows = r.forecast(terminals, txs, from, to, now)
  const usd = rows.find(x => x.terminalId === 'LSK1' && x.currency === 'USD')
  assert.equal(usd.perDay, Math.round(10_000 / 1.5))
  assert.equal(usd.daysLeft, 15)
  assert.equal(usd.status, 'ok')
  const zar = rows.find(x => x.currency === 'ZAR')
  assert.equal(zar.daysLeft, Math.round((200_000 / Math.round(20_000 / 1.5)) * 10) / 10)
  assert.ok(!rows.some(x => x.currency === 'EUR'), 'faulty cassette not counted')
  assert.equal(rows.find(x => x.terminalId === 'LSK2').status, 'idle')
  const crit = r.forecast([{ ...terminals[0], cassettes: [cas('C1', 'ZMW', 100, 1)] }], txs, from, to, now)[0]
  assert.equal(crit.status, 'critical'); assert.equal(crit.emptyBy, '2026-12-21', '1.5 days from 12:00 Lusaka is midnight into the 21st, Lusaka date')
})

test('export tables: revenue by Lusaka day, transactions masked to last four digits', () => {
  const rev = r.revenueTable(txs)
  assert.deepEqual(rev.rows, [['2026-12-18', 'ZMW', 2, 1, 41.1, 15, 56.1], ['2026-12-19', 'ZAR', 1, 0, 0, 5.5, 5.5]])
  const t = r.transactionsTable(txs.slice(1, 2), new Map([['1', 'LSK1']]), new Map([['7', '4321']]), () => '7')
  assert.deepEqual(t.rows[0].slice(0, 10), ['B', '2026-12-18 10:00', 'LSK1', 'withdrawal', 'completed', '…4321', 2795.83, 'ZMW', 100, 'USD'])
  assert.ok(!t.headers.some(h => /name/i.test(h)))
  assert.equal(r.terminalsTable(terminals, txs, now).rows.length, 3)
})

test('map points fit the box and keep north up', () => {
  const p = r.mapPoints(terminals, 720, 360)
  assert.equal(p.length, 2)
  for (const x of p) assert.ok(x.x >= 0 && x.x <= 720 && x.y >= 0 && x.y <= 360)
  assert.ok(p.find(x => x.terminalId === 'LSK1').y < p.find(x => x.terminalId === 'JHB1').y)
})

const table = { title: 'ATM: test/1', headers: ['Name', 'Amount'], rows: [['=cmd()', 12.5], ['A & <b> "q"', null], ['£5 × 2 €', 3]] }

test('CSV neutralises formulas', () => {
  assert.equal(f.toCsv(table).split('\r\n')[1], `"'=cmd()","12.5"`)
})

test('CSV writes negative numbers as numbers but still guards text that starts with a minus', () => {
  const lines = f.toCsv({ title: 't', headers: ['A', 'B'], rows: [[-1000, '-1+cmd()']] }).split('\r\n')
  assert.equal(lines[1], `"-1000","'-1+cmd()"`)
})

/** Reads a zip back: every entry's CRC and size must match. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const n = buf.readUInt16LE(end + 10), cdOff = buf.readUInt32LE(end + 16)
  const out = {}
  for (let i = 0, p = cdOff; i < n; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50)
    const crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nl).toString()
    assert.equal(buf.readUInt32LE(off), 0x04034b50)
    const data = inflateRawSync(buf.subarray(off + 30 + buf.readUInt16LE(off + 26), off + 30 + buf.readUInt16LE(off + 26) + csize))
    assert.equal(data.length, size); assert.equal(crc32(data), crc)
    out[name] = data.toString()
    p += 46 + nl
  }
  return out
}

test('Excel file is a valid package; numbers stay numbers; text escaped and formulas neutralised', () => {
  const files = unzip(f.toXlsx(table))
  assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
  const sheet = files['xl/worksheets/sheet1.xml']
  assert.match(sheet, /<c r="B2"><v>12.5<\/v><\/c>/)
  assert.match(sheet, /<t xml:space="preserve">'=cmd\(\)<\/t>/)
  assert.match(sheet, /A &amp; &lt;b&gt; &quot;q&quot;/)
  assert.match(files['xl/workbook.xml'], /name="ATM  test 1"/)
})

test('PDF has a valid structure, an accurate cross-reference table and pages for long tables', () => {
  const big = { ...table, rows: Array.from({ length: 120 }, (_, i) => [`Row ${i} (x)`, i]) }
  const pdf = f.toPdf(big, 'sub').toString('latin1')
  assert.ok(pdf.startsWith('%PDF-1.4')); assert.ok(pdf.trimEnd().endsWith('%%EOF'))
  const count = Number(/\/Count (\d+)/.exec(pdf)[1])
  assert.ok(count >= 3)
  const xref = Number(/startxref\n(\d+)/.exec(pdf)[1])
  assert.equal(pdf.slice(xref, xref + 4), 'xref')
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(m => Number(m[1]))
  offsets.forEach((o, i) => assert.equal(pdf.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`))
  assert.match(pdf, /\(Row 7 \\\(x\\\)\) Tj/)
  assert.match(f.toPdf(table).toString('latin1'), /\\243/, '£ in WinAnsi')
})
