/**
 * Report files without extra dependencies: CSV, Excel (.xlsx, Office Open XML) and PDF, from one table (headers and rows
 * of plain values). Server-only. Every format neutralises spreadsheet formulas the same way as the CSV exports.
 */
import { crc32, deflateRawSync } from 'node:zlib'
import { csvCell } from './compliance-export'

export type Cell = string | number | null | undefined
export type Table = { title: string; headers: string[]; rows: Cell[][] }

export function toCsv(t: Table): string {
  // Numbers are written as numbers (a negative amount is not a formula); text goes through the formula guard.
  return [t.headers, ...t.rows].map(r => r.map(v => (typeof v === 'number' && Number.isFinite(v) ? `"${v}"` : csvCell(v))).join(',')).join('\r\n') + '\r\n'
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Text that a spreadsheet would read as a formula gets a leading apostrophe, as in the CSV exports. */
const safeText = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s)
const colName = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s }

/** A zip archive (deflate), enough for Office Open XML. */
export function zip(files: { name: string; data: Buffer }[]): Buffer {
  const local: Buffer[] = [], central: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), body = deflateRawSync(f.data), crc = crc32(f.data)
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8)
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12) // 1980-01-01 00:00
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10)
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(f.data.length, 24)
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42)
    local.push(h, name, body); central.push(c, name)
    offset += h.length + name.length + body.length
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, cd, end])
}

/** One worksheet: a bold header row, numbers as numbers, text as inline strings. */
export function toXlsx(t: Table): Buffer {
  const cell = (v: Cell, r: number, c: number, header = false) => {
    const ref = `${colName(c)}${r + 1}`, style = header ? ' s="1"' : ''
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`
    if (v === null || v === undefined || v === '') return ''
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(safeText(String(v)))}</t></is></c>`
  }
  const rows = [t.headers, ...t.rows].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c, r === 0)).join('')}</row>`).join('')
  const sheetName = xml(t.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Report')
  const files: Record<string, string> = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${rows}</sheetData></worksheet>`,
  }
  return zip(Object.entries(files).map(([name, s]) => ({ name, data: Buffer.from(s, 'utf8') })))
}

// ---------------------------------------------------------------------------------------------------------------------
// PDF: landscape A4 pages, Helvetica, a title, then the table with the header repeated on each page.
// ---------------------------------------------------------------------------------------------------------------------
/** Text for a PDF string in WinAnsi: characters outside it become '?'; \ ( ) escaped. */
function pdfText(s: string) {
  const map: Record<string, number> = { '€': 0x80, '£': 0xa3, '×': 0xd7, '–': 0x96, '—': 0x97, '·': 0xb7, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '…': 0x85 }
  let out = ''
  for (const ch of s) {
    const code = map[ch] ?? ch.codePointAt(0)!
    const c = code < 32 || (code > 126 && code < 160 && !(ch in map)) || code > 255 ? 63 : code
    out += c === 92 || c === 40 || c === 41 ? `\\${String.fromCharCode(c)}` : c > 126 ? `\\${c.toString(8).padStart(3, '0')}` : String.fromCharCode(c)
  }
  return out
}
/** Helvetica widths are not embedded here; an average of 0.5 em keeps columns apart well enough for report tables. */
const fit = (s: string, width: number, size: number) => { const max = Math.max(1, Math.floor(width / (size * 0.5))); return s.length > max ? `${s.slice(0, max - 1)}…` : s }

export function toPdf(t: Table, subtitle = ''): Buffer {
  const W = 842, H = 595, M = 36, size = 7.5, lead = 11
  const cols = Math.max(1, t.headers.length)
  // Column widths from content length (capped), scaled to the page.
  const want = t.headers.map((h, i) => Math.min(40, Math.max(h.length, ...t.rows.slice(0, 200).map(r => String(r[i] ?? '').length), 4)))
  const total = want.reduce((a, b) => a + b, 0) || cols
  const widths = want.map(w => (w / total) * (W - 2 * M))
  const perPage = Math.floor((H - 2 * M - 46) / lead)
  const pages: string[] = []
  const body = t.rows.length ? t.rows : [['No records.']]
  for (let p = 0; p * perPage < body.length || p === 0; p++) {
    const slice = body.slice(p * perPage, (p + 1) * perPage)
    let y = H - M, ops = `BT /F2 13 Tf ${M} ${y - 13} Td (${pdfText(t.title)}) Tj ET\n`
    y -= 26
    ops += `BT /F1 8 Tf ${M} ${y} Td (${pdfText(`${subtitle}${subtitle ? ' · ' : ''}Page ${p + 1} of ${Math.max(1, Math.ceil(body.length / perPage))}`)}) Tj ET\n`
    y -= 16
    const row = (cells: Cell[], font: string) => {
      let x = M
      cells.forEach((v, i) => { ops += `BT /${font} ${size} Tf ${x.toFixed(1)} ${y} Td (${pdfText(fit(String(v ?? ''), (widths[i] ?? 40) - 4, size))}) Tj ET\n`; x += widths[i] ?? 40 })
      y -= lead
    }
    row(t.headers, 'F2')
    ops += `0.6 G ${M} ${y + lead - 3} m ${W - M} ${y + lead - 3} l S\n`
    for (const r of slice) row(r, 'F1')
    pages.push(ops)
  }
  const objs: string[] = []
  const add = (s: string) => { objs.push(s); return objs.length }
  const catalog = add(''), pagesObj = add('')
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const kids: number[] = []
  for (const ops of pages) {
    const content = add(`<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}endstream`)
    kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`))
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'
  const offsets: number[] = []
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
