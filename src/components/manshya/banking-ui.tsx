'use client'
import type { ReactNode } from 'react'
import { isAmountText } from '@/lib/money'

export const btn = 'inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60'
export const primary = `${btn} bg-[#14C38E] text-[var(--accent-ink,#0B1F3A)] [background-image:var(--accent)] enabled:hover:brightness-110`
export const secondary = `${btn} border border-[var(--line)] bg-[var(--surface)] enabled:hover:bg-[var(--soft)]`
export const card = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8'
export const when = (iso: string) => new Date(iso).toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export class ApiError extends Error { errors: Record<string, string>; newDevice: boolean; constructor(message: string, errors: Record<string, string> = {}, newDevice = false) { super(message); this.errors = errors; this.newDevice = newDevice } }
/** Tells NewDeviceDialog that an action was refused because this device is not confirmed yet. */
export const NEW_DEVICE_EVENT = 'manshya:new-device'
export function announceNewDevice(operation: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(NEW_DEVICE_EVENT, { detail: { operation } }))
}

export async function api<T = Record<string, any>>(operation: string, body?: object): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const response = await fetch(`/banking/${operation}`, body === undefined ? { cache: 'no-store', credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json().catch(() => ({}))
  if (result.newDevice === true) announceNewDevice(operation)
  if (!response.ok || result.error) throw new ApiError(result.error || 'Please try again.', result.errors ?? {}, result.newDevice === true)
  return result as T
}

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'ok' | 'error'; children: ReactNode }) {
  const cls = tone === 'ok' ? 'border-[#59b494] bg-[var(--mint)] text-[var(--green)]' : tone === 'error' ? 'border-[#d67a80] bg-[var(--surface)] text-[var(--danger)]' : 'border-[var(--line)] bg-[var(--soft)] text-[var(--muted)]'
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-4 text-sm leading-6 ${cls}`}>{children}</div>
}
export function Row({ label, children }: { label: string; children: ReactNode }) { return <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-2 text-sm"><dt className="text-[var(--muted)]">{label}</dt><dd className="font-medium break-words">{children}</dd></div> }
const errorText = (id: string, error?: string) => error ? <p id={`${id}-error`} className="mt-1.5 px-1 text-sm text-[var(--danger)]">{error}</p> : null
const hintText = (id: string, hint?: string) => hint ? <p id={`${id}-hint`} className="mt-1.5 px-1 text-xs text-[var(--muted)]">{hint}</p> : null

/**
 * A text box whose label sits inside it and moves up once something is typed, so the screen shows only the boxes.
 * With an explicit placeholder (such as 0.00) the label is for screen readers only. Errors appear under the box only
 * when there is one to show.
 */
export function Field({ id, label, value, onChange, error, hint, type = 'text', placeholder, className = '', ...rest }: { id: string; label: ReactNode; value: string; onChange: (v: string) => void; error?: string; hint?: string; type?: string; inputMode?: 'numeric' | 'decimal' | 'text' | 'tel'; maxLength?: number; placeholder?: string; autoComplete?: string; className?: string }) {
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined
  const dateLike = type === 'date' || type === 'datetime-local' // these always show their format, so the label stays up
  return <div>
    <div className="relative">
      <input id={id} type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder ?? ' '} aria-invalid={!!error} aria-describedby={described}
        className={`field peer ${placeholder ? '' : '!pt-6 !pb-2'} ${className}`} {...rest} />
      <label htmlFor={id} className={placeholder ? 'sr-only' : dateLike ? 'pointer-events-none absolute left-[15px] top-[15px] -translate-y-1/2 text-xs text-[var(--muted)]' : 'pointer-events-none absolute left-[15px] top-1/2 -translate-y-1/2 text-base text-[var(--muted)] transition-all duration-150 peer-focus:top-[15px] peer-focus:text-xs peer-[:not(:placeholder-shown)]:top-[15px] peer-[:not(:placeholder-shown)]:text-xs'}>{label}</label>
    </div>
    {errorText(id, error)}{hintText(id, hint)}
  </div>
}

export { amountProblem, parseKwacha as amountNgwee } from '@/lib/money'

/** An amount in kwacha: "K" and 0.00 inside a large box, nothing around it. What is typed is kept as typed; a malformed entry shows "Invalid amount" at once. */
export function AmountField({ id, value, onChange, error, label = 'Amount', currency }: { id: string; value: string; onChange: (v: string) => void; error?: string; label?: string; currency?: string | null }) {
  error = error ?? (value.trim() && !isAmountText(value) ? 'Invalid amount' : undefined)
  return <div>
    <label htmlFor={id} className="sr-only">{label}</label>
    <div className={`flex items-center gap-2 rounded-2xl border bg-[var(--surface)] px-5 transition focus-within:border-[var(--green)] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--green)_12%,transparent)] ${error ? 'border-[var(--danger)]' : 'border-[var(--line)]'}`}>
      <span aria-hidden className="text-2xl font-semibold text-[var(--muted)]">{currency === 'ZAR' ? 'R' : 'K'}</span>
      <input id={id} value={value} inputMode="decimal" autoComplete="off" placeholder="0.00" aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
        onChange={e => onChange(e.target.value)}
        className="min-h-16 w-full min-w-0 bg-transparent text-3xl font-semibold tracking-tight outline-none placeholder:text-[var(--line)]" />
    </div>
    {errorText(id, error)}
  </div>
}

/** A PIN box: digits only, hidden, the label inside the box. */
export function PinField({ id, label, value, onChange, length, error }: { id: string; label: string; value: string; onChange: (v: string) => void; length: number; error?: string }) {
  return <Field id={id} type="password" label={label} value={value} onChange={v => onChange(v.replace(/\D/g, '').slice(0, length))} error={error} inputMode="numeric" maxLength={length} autoComplete="off" className="tracking-[0.5em]" />
}

/** A choice box: the label is the first, empty choice, so nothing sits outside the box. */
export function SelectField({ id, label, value, onChange, error, disabled, children }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean; children: ReactNode }) {
  return <div>
    <label htmlFor={id} className="sr-only">{label}</label>
    <select id={id} className={`field ${value ? '' : 'text-[var(--muted)]'}`} value={value} disabled={disabled} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} onChange={e => onChange(e.target.value)}>
      <option value="" disabled>{label}</option>{children}
    </select>
    {errorText(id, error)}
  </div>
}
export function PasswordField({ value, onChange, error, id = 'confirm-password' }: { value: string; onChange: (v: string) => void; error?: string; id?: string }) {
  return <Field id={id} type="password" autoComplete="current-password" label="Password" value={value} onChange={onChange} error={error} />
}
