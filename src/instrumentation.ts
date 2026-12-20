/** Runs due scheduled transfers, monthly savings interest and the Mastercard STIP balance update every 15 minutes while the server is up. Each run is idempotent, so a separate cron calling /banking-jobs/run-scheduled is also safe. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return
  scheduleBackups()
  if (process.env.BANKING_LIVE !== 'true' || process.env.SCHEDULER === 'off') return
  const tick = async () => {
    try {
      const [{ getPayload }, { default: config }, { runDueSchedules }, { runInterest }, { syncStipBalances }] = await Promise.all([import('payload'), import('@payload-config'), import('./lib/scheduled-transfers'), import('./lib/interest'), import('./lib/stip-sync')])
      const payload = await getPayload({ config })
      await runDueSchedules(payload)
      await runInterest(payload)
      // Last: STIP balances reflect the transfers and interest just posted. Does nothing without Debit keys.
      await syncStipBalances(payload)
    } catch (error) { console.error('Scheduled transfers run failed', error instanceof Error ? error.message : error) }
  }
  setTimeout(tick, 60_000).unref?.()
  setInterval(tick, 15 * 60_000).unref?.()
}

/**
 * Automatic backups (docs/backup-recovery.md): when BACKUP_DIR is set, every BACKUP_INTERVAL_HOURS (default 6) the bank
 * runs scripts/backup.mjs in a separate process: a consistent snapshot, integrity check, independent books audit,
 * AES-256-GCM encryption with BACKUP_ENCRYPTION_KEY, manifest and retention (BACKUP_KEEP, default 14). Independent of
 * BANKING_LIVE, so the database is backed up while money services are off too. A failure is logged as an error on every
 * check (every 15 minutes) until it is fixed.
 */
function scheduleBackups() {
  const dir = process.env.BACKUP_DIR
  if (!dir) return
  const hours = Number(process.env.BACKUP_INTERVAL_HOURS || 6)
  const interval = (Number.isFinite(hours) && hours >= 1 && hours <= 168 ? hours : 6) * 3_600_000
  let running = false
  const due = async () => {
    const { readFile } = await import('node:fs/promises')
    try { const last = JSON.parse(await readFile(`${dir}/latest.json`, 'utf8')) as { at?: string }; return !last.at || Date.now() - Date.parse(last.at) >= interval } catch { return true }
  }
  const tick = async () => {
    if (running || !(await due())) return
    running = true
    try {
      const { execFile } = await import('node:child_process')
      await new Promise<void>(resolve => {
        execFile(process.execPath, ['--no-warnings', 'scripts/backup.mjs', '--dir', dir], { cwd: process.cwd(), env: process.env, timeout: 30 * 60_000, maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
          const code = error && 'code' in error ? (error as { code?: number | string }).code : 0
          if (!error) console.info(`[backup] ${stdout.trim().split('\n')[0]}`)
          else if (code === 3) console.error(`[backup] backup kept, but the independent books audit FAILED. Raise an incident. ${stdout.trim()}`)
          else console.error(`[backup] FAILED: ${(stderr || (error as Error).message).trim().slice(0, 500)}`)
          resolve()
        })
      })
    } finally { running = false }
  }
  setTimeout(() => void tick(), 5 * 60_000).unref?.()
  setInterval(() => void tick(), 15 * 60_000).unref?.()
}
