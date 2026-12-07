'use client'
import type { ReactNode } from 'react'

export const btn = 'inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60'
export const primary = `${btn} bg-[#14C38E] text-[var(--accent-ink,#0B1F3A)] [background-image:var(--accent)] enabled:hover:brightness-110`
export const secondary = `${btn} border border-[var(--line)] bg-[var(--surface)] enabled:hover:bg-[var(--soft)]`
export const card = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8'
export const when = (iso: string) => new Date(iso).toLocaleString('en-ZM', { timeZone: 'Africa/Lusaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export class ApiError extends Error { errors: Record<string, string>; constructor(message: string, errors: Record<string, string> = {}) { super(message); this.errors = errors } }
export async function api<T = Record<string, any>>(operation: string, body?: object): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const response = await fetch(`/banking/${operation}`, body === undefined ? { cache: 'no-store', credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || result.error) throw new ApiError(result.error || 'Please try again.', result.errors ?? {})
  return result as T
}

export function Banner({ tone = 'info', children }: { tone?: 'info' | 'ok' | 'error'; children: ReactNode }) {
  const cls = tone === 'ok' ? 'border-[#59b494] bg-[var(--mint)] text-[var(--green)]' : tone === 'error' ? 'border-[#d67a80] bg-[var(--surface)] text-[var(--danger)]' : 'border-[var(--line)] bg-[var(--soft)] text-[var(--muted)]'
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-4 text-sm leading-6 ${cls}`}>{children}</div>
}
export function Row({ label, children }: { label: string; children: ReactNode }) { return <div className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-2 text-sm"><dt className="text-[var(--muted)]">{label}</dt><dd className="font-medium break-words">{children}</dd></div> }
export function Field({ id, label, value, onChange, error, hint, type = 'text', ...rest }: { id: string; label: ReactNode; value: string; onChange: (v: string) => void; error?: string; hint?: string; type?: string; inputMode?: 'numeric' | 'decimal' | 'text'; maxLength?: number; placeholder?: string; autoComplete?: string }) {
  return <div><label htmlFor={id} className="text-sm font-medium">{label}</label><input id={id} type={type} value={value} onChange={e => onChange(e.target.value)} className="field mt-2" aria-invalid={!!error} {...rest} />{hint && <p className="mt-1 text-xs text-[var(--muted)]">{hint}</p>}{error && <p className="mt-1 text-sm text-[var(--danger)]">{error}</p>}</div>
}
export function PasswordField({ value, onChange, error, id = 'confirm-password' }: { value: string; onChange: (v: string) => void; error?: string; id?: string }) {
  return <Field id={id} type="password" autoComplete="current-password" label={<>Your password <span className="text-[var(--muted)]">(to confirm)</span></>} value={value} onChange={onChange} error={error} />
}
