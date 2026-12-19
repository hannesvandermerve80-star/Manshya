'use client'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, Banner, Field, NEW_DEVICE_EVENT, primary, secondary } from './banking-ui'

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

/** Whether the device in use is confirmed: 'trusted', 'new', or null while loading or unknown. */
export function useThisDevice() {
  const [status, setStatus] = useState<'trusted' | 'new' | null>(null)
  const reload = useCallback(() => api<{ devices: Device[] }>('devices-list', {}).then(r => setStatus(r.devices.find(d => d.current)?.status ?? 'new'), () => setStatus(null)), [])
  useEffect(() => { void reload() }, [reload])
  return { status, reload, setStatus }
}

/**
 * Inline confirmation of the device in use, for the places that refuse sensitive actions on a new device (Cash Send,
 * payments to others): send a code to the customer's email and enter it here, without leaving the page.
 */
export function ConfirmThisDevice({ action, onConfirmed }: { action: string; onConfirmed: () => void }) {
  const [sent, setSent] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({})
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); setFe({}); try { await fn() } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); if (e instanceof ApiError) setFe(e.errors) } finally { setBusy(false) } }
  return <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--soft)] p-4">
    <p className="text-sm leading-6"><b>Confirm this device first.</b> For your safety, {action} is limited on a device you have not used before. We will email you a 6-digit code (or it unlocks by itself 24 hours after this device was first used).</p>
    {err && <Banner tone="error">{err}</Banner>}
    {!sent ? <button type="button" className={primary} disabled={busy} onClick={() => void run(async () => { const r = await api<{ trusted?: boolean }>('device-confirm-send', {}); if (r.trusted) onConfirmed(); else setSent(true) })}>{busy ? 'Sending…' : 'Email me a code'}</button>
      : <div className="space-y-3"><Field id="device-confirm-code" label="Code from your email" value={code} onChange={v => setCode(v.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" error={fe.code} />
        <div className="flex flex-wrap gap-3"><button type="button" className={primary} disabled={busy || code.length !== 6} onClick={() => void run(async () => { await api('device-confirm-verify', { code }); onConfirmed() })}>{busy ? 'Checking…' : 'Confirm device'}</button>
          <button type="button" className={secondary} disabled={busy} onClick={() => void run(async () => { await api('device-confirm-send', {}); setCode('') })}>Send a new code</button></div></div>}
  </div>
}

/**
 * Mounted once for the whole site: when any action is refused because this device is not confirmed yet, offer to
 * confirm it here with an emailed code, then the customer tries the action again. Cash Send shows its own confirmation.
 */
export function NewDeviceDialog() {
  const [open, setOpen] = useState(false), [done, setDone] = useState(false)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<{ operation?: string }>).detail?.operation === 'cash-send') return; setDone(false); setOpen(true) }
    window.addEventListener(NEW_DEVICE_EVENT, on)
    return () => window.removeEventListener(NEW_DEVICE_EVENT, on)
  }, [])
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return <dialog ref={ref} onClose={() => setOpen(false)} aria-labelledby="new-device-title" className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-[var(--line,#e1e6e5)] bg-[var(--surface,#fff)] p-0 text-[var(--ink,#0b1f3a)] shadow-xl backdrop:bg-black/50">
    {open && <div className="space-y-4 p-5">
      <h2 id="new-device-title" className="text-lg font-semibold">{done ? 'Device confirmed' : 'Confirm this device'}</h2>
      {done ? <><Banner tone="ok">This device is confirmed. Please try again.</Banner><button type="button" className={primary} autoFocus onClick={() => setOpen(false)}>Try again</button></>
        : <ConfirmThisDevice action="this action" onConfirmed={() => setDone(true)} />}
      {!done && <button type="button" className={secondary} onClick={() => setOpen(false)}>Not now</button>}
    </div>}
  </dialog>
}
