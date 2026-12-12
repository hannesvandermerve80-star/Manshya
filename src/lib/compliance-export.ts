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
/**
 * The export's date range: whole Lusaka days, `from` to `to` inclusive. Defaults to the last 30 days ending today in
 * Lusaka. Returns the boundaries and the calendar dates for the file name, or null for an invalid range.
 */
export function exportRange(fromParam: string | null, toParam: string | null, now = new Date()) {
  // A real calendar date only (2026-02-31 is refused, not rolled over). A date that is supplied but invalid makes the
  // whole range invalid instead of silently falling back to the default.
  const real = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
  if ((fromParam !== null && !real(fromParam)) || (toParam !== null && !real(toParam))) return null
  const lusakaToday = new Date(now.getTime() + 2 * 3_600_000).toISOString().slice(0, 10) // Africa/Lusaka is UTC+2, no DST
  const toDay = toParam ?? lusakaToday
  const fromDay = fromParam ?? new Date(Date.parse(`${toDay}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10)
  const start = new Date(`${fromDay}T00:00:00+02:00`), end = new Date(Date.parse(`${toDay}T00:00:00+02:00`) + 86_400_000)
  if (!(start < end) || end.getTime() - start.getTime() > 366 * 86_400_000) return null
  return { start, end, fromDay, toDay }
}

export async function complianceCsv(payload: Payload, from: Date, to: Date, user?: unknown) {
  const range = { and: [{ createdAt: { greater_than_equal: from.toISOString() } }, { createdAt: { less_than: to.toISOString() } }] }
  const rows: unknown[][] = [['record', 'created_at', 'kind_or_rule', 'status', 'customer_or_account', 'staff', 'detail']]
  const each = async (collection: 'compliance-log' | 'screening-hits' | 'risk-flags', push: (d: Record<string, unknown>) => void) => {
    for (let page = 1; ; page++) {
      // On behalf of the signed-in officer: collection access applies (compliance reads all three).
      const res = await payload.find({ collection, ...(user ? { user: user as never, overrideAccess: false } : { overrideAccess: true }), depth: 0, limit: 500, page, sort: 'createdAt', where: range as never })
      for (const d of res.docs) push(d as unknown as Record<string, unknown>)
      if (!res.hasNextPage) break
    }
  }
  await each('compliance-log', d => rows.push(['compliance-log', d.createdAt, d.kind, '', d.user ? `user ${d.user}` : '', d.staff ? `admin ${d.staff}` : '', d.detail]))
  await each('screening-hits', d => rows.push(['screening-hit', d.createdAt, 'sanctions-match', d.status, `user ${d.user}`, d.decidedBy ? `admin ${d.decidedBy}` : '', `"${d.screenedName}" vs "${d.listedName}"${d.decisionNote ? `: ${d.decisionNote}` : ''}`]))
  await each('risk-flags', d => rows.push(['risk-flag', d.createdAt, d.rule, d.status, `account ${d.account}`, '', `${d.detail ?? ''}${d.note ? ` | note: ${d.note}` : ''}`]))
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
