import { formatMoney } from './money'
import { marketForCurrency } from './market'
import { CURRENCY_INFO, currencyOf } from './currency'

type Row = { createdAt: string; reference: string; narrative: string; direction: 'credit' | 'debit'; amount: number; balanceAfter: number }
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric' })
export const maskAccount = (n: string) => `${'•'.repeat(Math.max(0, n.length - 4))}${n.slice(-4)}`

/** A printable, branded statement. Use the browser's Print > Save as PDF. Contains no script. */
export function statementHtml(input: { holder: string; accountNumber: string; accountType: string; currency?: string | null; from: string | null; to: string | null; opening: number; rows: Row[]; generatedAt: Date }) {
  const credits = input.rows.filter(r => r.direction === 'credit').reduce((s, r) => s + r.amount, 0)
  const debits = input.rows.filter(r => r.direction === 'debit').reduce((s, r) => s + r.amount, 0)
  // Each statement is in its account's currency.
  const sym = currencyOf(input.currency) === 'ZAR' ? 'R' : 'K'
  const closing = input.rows.length ? input.rows[input.rows.length - 1].balanceAfter : input.opening
  const period = input.from || input.to ? `${input.from ? day(input.from) : 'Start'} to ${input.to ? day(input.to) : 'today'}` : 'All activity'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Manshya statement ${esc(maskAccount(input.accountNumber))}</title><style>
@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:13px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0B1F3A;margin:0;padding:24px;max-width:900px;margin-inline:auto}
header{display:flex;justify-content:space-between;gap:16px;border-bottom:3px solid #14C38E;padding-bottom:12px}h1{font-size:22px;margin:0}.muted{color:#5b6b7f}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0}.box{border:1px solid #dbe3ec;border-radius:8px;padding:10px}.box b{display:block;font-size:16px}
table{width:100%;border-collapse:collapse;margin-top:8px}th,td{padding:6px 8px;border-bottom:1px solid #e6ecf2;text-align:left;vertical-align:top}th{background:#f3f7fa;font-size:12px}td.n,th.n{text-align:right;white-space:nowrap}tr{break-inside:avoid}thead{display:table-header-group}.hint{background:#e9fbf4;border-radius:8px;padding:8px 12px;margin:12px 0}footer{margin-top:20px;font-size:11px;color:#5b6b7f;border-top:1px solid #dbe3ec;padding-top:10px}
@media print{body{padding:0}.hint{display:none}}@media(max-width:600px){.grid{grid-template-columns:1fr 1fr}}</style></head><body>
<header><div><h1>Manshya Bank</h1><div class="muted">Account statement · ${CURRENCY_INFO[currencyOf(input.currency)].name}</div></div><div style="text-align:right" class="muted">VINK Group Pty Ltd<br>Generated ${esc(input.generatedAt.toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka' }))}</div></header>
<p class="hint">To save a PDF, press Ctrl+P (or ⌘P) and choose "Save as PDF".</p>
<p><b>${esc(input.holder)}</b><br>${esc(input.accountType)} account ${esc(maskAccount(input.accountNumber))} · Currency ${currencyOf(input.currency)}<br><span class="muted">Period: ${esc(period)}</span></p>
<div class="grid"><div class="box">Opening balance<b>${formatMoney(input.opening, input.currency)}</b></div><div class="box">Total money in<b>${formatMoney(credits, input.currency)}</b></div><div class="box">Total money out<b>${formatMoney(debits, input.currency)}</b></div><div class="box">Closing balance<b>${formatMoney(closing, input.currency)}</b></div></div>
<table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th class="n">In (${sym})</th><th class="n">Out (${sym})</th><th class="n">Balance (${sym})</th></tr></thead><tbody>${input.rows.map(r => `<tr><td>${esc(day(r.createdAt))}</td><td>${esc(r.reference)}</td><td>${esc(r.narrative)}</td><td class="n">${r.direction === 'credit' ? (r.amount / 100).toFixed(2) : ''}</td><td class="n">${r.direction === 'debit' ? (r.amount / 100).toFixed(2) : ''}</td><td class="n">${(r.balanceAfter / 100).toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No transactions in this period.</td></tr>'}</tbody></table>
<footer>VINK Group Pty Ltd (Reg. 2018/079316/07) trading as Manshya Bank · iMpandala Farmhouse, Shiwa Ng'andu Estate, Off Great North Road, Shiwa Ng'andu District, Muchinga Province, Zambia · ${marketForCurrency(input.currency).phone}<br>Check this statement and tell us within 30 days about anything you do not recognise.</footer></body></html>`
}
