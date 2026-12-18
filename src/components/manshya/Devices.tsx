'use client'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, Banner, Field, primary, secondary } from './banking-ui'

type Device = { id: number; label: string | null; status: 'trusted' | 'new'; lastSeenAt: string | null; firstSeenAt: string | null; current: boolean }
const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-ZM', { dateStyle: 'medium', timeStyle: 'short' }) : '')

/** The customer's devices: confirm the one in use with a code, remove others. */
export function Devices() {
  const [devices, setDevices] = useState<Device[] | null>(null), [err, setErr] = useState(''), [done, setDone] = useState('')
  const [sent, setSent] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [fe, setFe] = useState<Record<string, string>>({})
  const load = useCallback(() => api<{ devices: Device[] }>('devices-list', {}).then(r => setDevices(r.devices), e => setErr(e instanceof Error ? e.message : 'Could not load devices.')), [])
  useEffect(() => { void load() }, [load])
  const current = devices?.find(d => d.current)
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); setDone(''); setFe({}); try { await fn() } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); if (e instanceof ApiError) setFe(e.errors) } finally { setBusy(false) } }
  async function confirm(e: FormEvent) { e.preventDefault(); await run(async () => { await api('device-confirm-verify', { code }); setCode(''); setSent(false); setDone('This device is confirmed.'); await load() }) }
  return <section className="content-card space-y-3">
    <h2>Devices</h2>
    {err && <Banner tone="error">{err}</Banner>}{done && <Banner tone="ok">{done}</Banner>}
    {current?.status === 'new' && <div className="space-y-3">
      <Banner tone="info">This device is new. Payments to others are limited here until you confirm it.</Banner>
      {!sent ? <button className={primary} disabled={busy} onClick={() => void run(async () => { await api('device-confirm-send', {}); setSent(true) })}>Send me a code</button>
        : <form onSubmit={confirm} noValidate className="space-y-3"><Field id="device-code" label="Code from your email" value={code} onChange={v => setCode(v.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" error={fe.code} /><button className={primary} disabled={busy || code.length !== 6}>Confirm this device</button></form>}
    </div>}
    <ul className="space-y-2">{(devices ?? []).map(d => <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] p-3 text-sm">
      <span><strong>{d.label ?? 'Device'}</strong>{d.current ? ' · this device' : ''}<br /><small className="text-[var(--muted)]">{d.status === 'trusted' ? 'Confirmed' : 'New'} · last used {when(d.lastSeenAt)}</small></span>
      {!d.current && <button className={secondary} disabled={busy} onClick={() => void run(async () => { await api('device-revoke', { id: d.id }); setDone(`${d.label ?? 'Device'} removed.`); await load() })}>Remove</button>}
    </li>)}</ul>
  </section>
}
