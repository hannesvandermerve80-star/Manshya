'use client'
import { useCallback, useState, type FormEvent } from 'react'
import { api, Banner, card, PasswordField, primary, secondary } from './banking-ui'
import { parseAtmPayload, QrScanner } from './ScanPay'

type Terminal = { name: string; terminalId: string; address: string }
const msg = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.'

/** Customer side of an ATM session: scan the code on the ATM screen, check which machine it is, and approve with your password. */
export function AtmApprove({ accountNumber, accountLabel }: { accountNumber: string; accountLabel: string }) {
  const [scanning, setScanning] = useState(false), [code, setCode] = useState(''), [terminal, setTerminal] = useState<Terminal | null>(null)
  const [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('')
  const found = useCallback(async (c: string) => {
    setScanning(false); setError(''); setDone('')
    try { const r = await api<{ terminal: Terminal }>('atm-lookup', { code: c }); setCode(c); setTerminal(r.terminal) }
    catch (e) { setError(msg(e)); setCode(''); setTerminal(null) }
  }, [])
  async function approve(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try { const r = await api<{ message: string }>('atm-approve', { code, accountNumber, password }); setDone(r.message); setTerminal(null); setCode(''); setPassword('') }
    catch (er) { setError(msg(er)) } finally { setBusy(false) }
  }
  return <div className={`${card} space-y-5`}>
    <h2 className="text-2xl font-semibold">Use an ATM</h2>
    <p className="text-sm leading-6 text-[var(--muted)]">No card or PIN needed. Scan the code on the ATM screen, check it is the right machine, then approve with your password. You will take cash from {accountLabel}.</p>
    {error && <Banner tone="error">{error}</Banner>}{done && <Banner tone="ok">{done}</Banner>}
    {scanning && <QrScanner parse={parseAtmPayload} hint="Point the camera at the code on the ATM screen." onResult={c => void found(c)} onClose={() => setScanning(false)} />}
    {!terminal && <button type="button" className={primary} onClick={() => { setScanning(true); setError('') }}>Scan the ATM screen</button>}
    {terminal && <form onSubmit={approve} className="space-y-4" noValidate>
      <div className="rounded-xl border border-[var(--line)] p-4"><p className="text-xs font-semibold text-[var(--muted)]">THIS ATM</p><p className="mt-1 text-lg font-semibold">{terminal.name}</p><p className="text-sm text-[var(--muted)]">{terminal.address || 'Location not set'} · {terminal.terminalId}</p></div>
      <p className="text-sm text-[var(--muted)]">Only approve if you are standing at this machine.</p>
      <PasswordField value={password} onChange={setPassword} />
      <div className="flex flex-wrap gap-3"><button className={primary} disabled={busy || !password}>{busy ? 'Approving…' : 'Approve and continue at the ATM'}</button><button type="button" className={secondary} onClick={() => { setTerminal(null); setCode(''); setPassword('') }}>Cancel</button></div>
    </form>}
    <p className="text-xs leading-5 text-[var(--muted)]">Manshya will never ask you to approve an ATM you are not standing at. If someone asks you to scan a code for them, do not.</p>
  </div>
}
