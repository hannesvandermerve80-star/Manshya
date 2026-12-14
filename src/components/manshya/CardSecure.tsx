'use client'
import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, Banner, PinField, primary, secondary } from './banking-ui'
import { deviceKey, encryptNewPin, readCardDetails, readPin } from '@/lib/card-crypto'

type Mode = 'details' | 'pin-show' | 'pin-set' | 'physical'
type Shown = { pan: string; cvc: string; expiry: string } | { pin: string }
const SHOW_SECONDS = 30
const groups = (pan: string) => pan.replace(/(\d{4})(?=\d)/g, '$1 ')
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

/**
 * Card number, CVC2 and PIN for the cardholder. They are decrypted only here, with a key made for this one request,
 * shown for 30 seconds and never stored; a new PIN is encrypted here before it leaves the device.
 */
export function CardSecure({ id, status, expiry, physicalOrdered, onDone }: { id: number; status: string; expiry: string | null; physicalOrdered: boolean; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<Mode | null>(null)
  const [appPin, setAppPin] = useState(''), [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fe, setFe] = useState<Record<string, string>>({}), [done, setDone] = useState('')
  const [shown, setShown] = useState<Shown | null>(null)
  useEffect(() => {
    if (!shown) return
    const t = setTimeout(() => setShown(null), SHOW_SECONDS * 1000)
    return () => clearTimeout(t)
  }, [shown])
  useEffect(() => () => setShown(null), [])
  const open = (m: Mode) => { setMode(m); setAppPin(''); setPin(''); setErr(''); setFe({}); setDone(''); setShown(null) }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!mode) return
    if (mode === 'pin-set' && pin.length !== 4) { setFe({ pin: '4 digits.' }); return }
    if (appPin.length !== 6) { setFe({ appPin: 'Enter your App PIN.' }); return }
    setBusy(true); setErr(''); setFe({})
    try {
      if (mode === 'details' || mode === 'pin-show') {
        const key = await deviceKey()
        const r = await api('card-secure', { id, action: mode, deviceKey: key.publicKeyHex, appPin })
        if (mode === 'details') { const d = readCardDetails(key, r as never); setShown({ ...d, expiry: expiry ?? '' }) }
        else setShown({ pin: readPin(key, r as never) })
      } else if (mode === 'pin-set') {
        const k = await api<{ keyIndex: string; publicRsaKey: string }>('card-secure', { id, action: 'pin-key' })
        const pinBlock = await encryptNewPin(pin, k.publicRsaKey)
        setPin('')
        await api('card-secure', { id, action: 'pin-set', keyIndex: k.keyIndex, pinBlock, appPin })
        setDone('PIN set.'); setMode(null)
      } else {
        await api('card-secure', { id, action: 'physical', appPin })
        setDone('Physical card ordered.'); setMode(null); await onDone()
      }
    } catch (e) { setErr(msg(e)); if (e instanceof ApiError) setFe(e.errors) }
    finally { setAppPin(''); setBusy(false) }
  }

  const active = status === 'active'
  return <div className="space-y-3">
    {done && <Banner tone="ok">{done}</Banner>}
    <div className="flex flex-wrap gap-3">
      {active && <button className={secondary} onClick={() => open('details')}>Card details</button>}
      {active && <button className={secondary} onClick={() => open('pin-show')}>Show PIN</button>}
      <button className={secondary} onClick={() => open('pin-set')}>Set PIN</button>
      {active && !physicalOrdered && <button className={secondary} onClick={() => open('physical')}>Order physical card</button>}
    </div>
    {shown && <div role="status" className="rounded-2xl border border-[var(--line)] p-4 font-mono">
      {'pan' in shown ? <><p className="text-lg tracking-wider">{groups(shown.pan)}</p><p className="text-sm">{shown.expiry} · CVC {shown.cvc}</p></> : <p className="text-2xl tracking-[0.5em]">{shown.pin}</p>}
      <button className={`${secondary} mt-3`} onClick={() => setShown(null)}>Hide</button>
    </div>}
    {mode && <form onSubmit={submit} noValidate className="space-y-3">
      {err && <Banner tone="error">{err}</Banner>}
      {mode === 'pin-set' && <PinField id={`cpin-${id}`} label="Card PIN" value={pin} onChange={setPin} length={4} error={fe.pin} />}
      <PinField id={`capp-${id}`} label="App PIN" value={appPin} onChange={setAppPin} length={6} error={fe.appPin} />
      <div className="flex flex-wrap gap-3">
        <button className={primary} disabled={busy}>{busy ? 'Please wait…' : mode === 'details' ? 'Show' : mode === 'pin-show' ? 'Show PIN' : mode === 'pin-set' ? 'Set PIN' : 'Order'}</button>
        <button type="button" className={secondary} disabled={busy} onClick={() => setMode(null)}>Cancel</button>
      </div>
    </form>}
  </div>
}
