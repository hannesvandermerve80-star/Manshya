/** Runs due scheduled transfers every 15 minutes while the server is up. Each run is idempotent, so a separate cron calling /banking-jobs/run-scheduled is also safe. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return
  if (process.env.BANKING_LIVE !== 'true' || process.env.SCHEDULER === 'off') return
  const tick = async () => {
    try {
      const [{ getPayload }, { default: config }, { runDueSchedules }] = await Promise.all([import('payload'), import('@payload-config'), import('./lib/scheduled-transfers')])
      await runDueSchedules(await getPayload({ config }))
    } catch (error) { console.error('Scheduled transfers run failed', error instanceof Error ? error.message : error) }
  }
  setTimeout(tick, 60_000).unref?.()
  setInterval(tick, 15 * 60_000).unref?.()
}
