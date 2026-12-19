import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Payload } from 'payload'
import { reconcile } from './gl'
import { reconOverview } from './settlement-recon-server'
import type { Facts } from './readiness'

/** Gathers the facts readiness.ts judges. Read-only; never reads a secret's value beyond whether it is set. */
export async function readinessFacts(payload: Payload, headers: Headers, env: Record<string, string | undefined> = process.env, now = new Date()): Promise<Facts> {
  const url = env.DATABASE_URL ?? ''
  const remote = /^(libsql|https?|wss?):/i.test(url)
  const file = url.startsWith('file:') ? url.slice(5) : null
  let bytes: number | null = null
  if (file) { try { bytes = (await stat(file)).size } catch { bytes = null } }
  let journalMode: string | null = null
  try {
    const r = await (payload.db as unknown as { client: { execute: (q: string) => Promise<{ rows: Record<string, unknown>[] }> } }).client.execute('PRAGMA journal_mode')
    journalMode = String(Object.values(r.rows[0] ?? {})[0] ?? '') || null
  } catch { journalMode = null }
  const rec = await reconcile(payload)
  const admins = (await payload.find({ collection: 'admins', overrideAccess: true, depth: 0, limit: 0, pagination: false, select: { role: true, mfaEnabledAt: true } as never })).docs as { role?: string | null; mfaEnabledAt?: string | null }[]
  let backup: Facts['backup'] = null
  if (env.BACKUP_DIR) {
    try { const j = JSON.parse(await readFile(join(env.BACKUP_DIR, 'latest.json'), 'utf8')) as { at: string; books: boolean; encrypted: boolean }; backup = { at: j.at, books: !!j.books, encrypted: !!j.encrypted } } catch { backup = null }
  }
  const fx: Facts['fx'] = []
  for (const [from, to] of [['ZMW', 'ZAR'], ['ZAR', 'ZMW']] as const) {
    const r = (await payload.find({ collection: 'fx-rates', overrideAccess: true, depth: 0, limit: 1, sort: '-decidedAt', where: { and: [{ from: { equals: from } }, { to: { equals: to } }, { status: { equals: 'approved' } }] } })).docs[0]
    fx.push({ pair: `${from} → ${to}`, ageHours: r?.decidedAt ? (now.getTime() - Date.parse(r.decidedAt)) / 3_600_000 : null })
  }
  const overview = await reconOverview(payload)
  const openCriticalIncidents = (await payload.count({ collection: 'security-incidents', overrideAccess: true, where: { and: [{ severity: { equals: 'critical' } }, { status: { not_equals: 'closed' } }] } })).totalDocs
  return {
    env,
    database: { file, remote, journalMode, bytes },
    reconciliation: { ok: rec.ok, failed: rec.checks.filter(c => !c.ok).map(c => c.name) },
    staff: { total: admins.length, withoutMfa: admins.filter(a => !a.mfaEnabledAt).length, superAdmins: admins.filter(a => (a.role ?? 'super-admin') === 'super-admin').length },
    backup, fx,
    overdueReconciliations: overview.accounts.filter(a => a.overdue).map(a => `${a.account} ${a.currency}`),
    openCriticalIncidents,
    request: { realIp: !!headers.get('x-real-ip'), forwardedFor: !!headers.get('x-forwarded-for') },
    now,
  }
}
