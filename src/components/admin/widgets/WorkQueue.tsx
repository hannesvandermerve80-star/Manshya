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
  // Unreadable counts first, then queues with work (urgent first, largest first), then empty ones.
  const weight = (c: number | null) => (c === null ? 2 : c > 0 ? 1 : 0)
  const sorted = [...items].sort((a, b) => weight(b.count) - weight(a.count) || Number(b.level === 'urgent') - Number(a.level === 'urgent') || (b.count ?? 0) - (a.count ?? 0))
  const total = items.reduce((t, i) => t + (i.count ?? 0), 0)
  const unread = items.filter(i => i.count === null).length
  return <section className="mb-card" aria-labelledby="mb-work-title">
    <div className="mb-head">
      <div>
        <h2 id="mb-work-title" className="mb-section-title">Open work in your areas</h2>
        <p className="mb-sub">{items.length === 0 ? 'Your role has no shared work queues.'
          : unread > 0 ? `${unread} count${unread === 1 ? '' : 's'} could not be read just now. Check the queues directly before assuming nothing is waiting.`
          : total === 0 ? 'Nothing is waiting. New items appear here as they arrive.'
          : `${total} open item${total === 1 ? '' : 's'} shared with your team. Where a second person is required, you cannot complete your own approvals.`}</p>
      </div>
      {queueLink && <a href="/staff/queue">Open the staff queue →</a>}
    </div>
    {sorted.length === 0
      ? <p className="mb-empty">Use the menu to open the records you work with.</p>
      : <div className="mb-tiles">
        {sorted.map(i => <a key={i.key} href={i.href} className={`mb-tile ${i.count === null ? 'mb-tile--unread' : i.count === 0 ? 'mb-tile--clear' : i.level === 'urgent' ? 'mb-tile--urgent' : 'mb-tile--attention'}`} aria-label={i.count === null ? `${i.label}: count unavailable` : `${i.label}: ${i.count} waiting`}>
          <span className="mb-tile-count">{i.count === null ? '—' : i.count}</span>
          <span className="mb-tile-label">{i.label}</span>
          <span className="mb-tile-hint">{i.count === null ? 'Count unavailable: open the queue to check' : i.hint}</span>
        </a>)}
      </div>}
  </section>
}
