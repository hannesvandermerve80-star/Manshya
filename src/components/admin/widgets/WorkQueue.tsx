import type { WidgetServerProps } from 'payload'
import { openWork } from '../work-queue'
import { roleOf } from '@/collections/banking-access'
import '../theme.css'

/** "Waiting for you": open work this staff member can see, most urgent first. */
export async function WorkQueueWidget({ req, user, permissions }: WidgetServerProps) {
  const perms = permissions as { collections?: Record<string, { read?: boolean | object }> } | undefined
  const canRead = (slug: string) => Boolean(perms?.collections?.[slug]?.read)
  const role = roleOf({ user: user as never })
  const items = req?.payload ? await openWork(req.payload, user, role, canRead) : []
  const queueLink = role === 'super-admin' || role === 'operations' || role === 'compliance'
  const sorted = [...items].sort((a, b) => Number(b.count > 0) - Number(a.count > 0) || Number(b.level === 'urgent') - Number(a.level === 'urgent') || b.count - a.count)
  const total = items.reduce((t, i) => t + i.count, 0)
  return <section className="mb-card" aria-labelledby="mb-work-title">
    <div className="mb-head">
      <div>
        <h2 id="mb-work-title" className="mb-section-title">Waiting for you</h2>
        <p className="mb-sub">{items.length === 0 ? 'Your role has no shared work queues.' : total === 0 ? 'Nothing is waiting. New items appear here as they arrive.' : `${total} open item${total === 1 ? '' : 's'} across your areas.`}</p>
      </div>
      {queueLink && <a href="/staff/queue">Open the staff queue →</a>}
    </div>
    {sorted.length === 0
      ? <p className="mb-empty">Use the menu to open the records you work with.</p>
      : <div className="mb-tiles">
        {sorted.map(i => <a key={i.key} href={i.href} className={`mb-tile ${i.count === 0 ? 'mb-tile--clear' : i.level === 'urgent' ? 'mb-tile--urgent' : 'mb-tile--attention'}`} aria-label={`${i.label}: ${i.count} waiting`}>
          <span className="mb-tile-count">{i.count}</span>
          <span className="mb-tile-label">{i.label}</span>
          <span className="mb-tile-hint">{i.hint}</span>
        </a>)}
      </div>}
  </section>
}
