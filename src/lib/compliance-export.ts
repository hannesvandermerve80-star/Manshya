import type { Payload } from 'payload'

/**
 * CSV cell: quoted, quotes doubled, and a leading = + - @ (or tab / carriage return) neutralised with an apostrophe so
 * a spreadsheet never runs a cell as a formula (CSV injection).
 */
export const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

/** One CSV of compliance records in a date range: the compliance log, screening matches and monitoring flags. */
export async function complianceCsv(payload: Payload, from: Date, to: Date) {
  const range = { and: [{ createdAt: { greater_than_equal: from.toISOString() } }, { createdAt: { less_than: to.toISOString() } }] }
  const rows: unknown[][] = [['record', 'created_at', 'kind_or_rule', 'status', 'customer_or_account', 'staff', 'detail']]
  const each = async (collection: 'compliance-log' | 'screening-hits' | 'risk-flags', push: (d: Record<string, unknown>) => void) => {
    for (let page = 1; ; page++) {
      const res = await payload.find({ collection, overrideAccess: true, depth: 0, limit: 500, page, sort: 'createdAt', where: range as never })
      for (const d of res.docs) push(d as unknown as Record<string, unknown>)
      if (!res.hasNextPage) break
    }
  }
  await each('compliance-log', d => rows.push(['compliance-log', d.createdAt, d.kind, '', d.user ? `user ${d.user}` : '', d.staff ? `admin ${d.staff}` : '', d.detail]))
  await each('screening-hits', d => rows.push(['screening-hit', d.createdAt, 'sanctions-match', d.status, `user ${d.user}`, d.decidedBy ? `admin ${d.decidedBy}` : '', `"${d.screenedName}" vs "${d.listedName}"${d.decisionNote ? `: ${d.decisionNote}` : ''}`]))
  await each('risk-flags', d => rows.push(['risk-flag', d.createdAt, d.rule, d.status, `account ${d.account}`, '', `${d.detail ?? ''}${d.note ? ` | note: ${d.note}` : ''}`]))
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
