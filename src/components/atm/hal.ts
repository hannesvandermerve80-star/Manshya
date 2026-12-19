/**
 * ATM hardware abstraction layer (HAL). The customer screen speaks to the machine only through `AtmHal`, whatever the
 * hardware. Three implementations:
 *
 * - **Injected runtime:** a vendor runtime that sets `window.manshyaAtmDevice` (the original contract; boolean dispense
 *   results are mapped: true = paid, false = not paid, an exception = unknown).
 * - **Device bridge:** a local agent on the ATM PC that drives the devices through CEN/XFS (or the vendor's own API)
 *   and speaks the JSON protocol in docs/atm-device-bridge.md over a WebSocket on the machine itself
 *   (`ws://127.0.0.1:<port>`). Set once at installation in the kiosk's local storage (`manshya.atm.bridge`). Only
 *   loopback addresses are accepted, so the screen never sends device commands across the network.
 * - **Simulator:** for browsers and tests. Moves no real cash. Its outcome can be set for testing in local storage
 *   (`manshya.atm.sim`, e.g. {"dispense":"unknown"}).
 *
 * The services follow the XFS device classes: CDM (cash dispenser), CIM (cash-in), PTR (receipt printer), SIU (sensors).
 * Card reader and PIN pad are not used: customers approve each session in the Manshya app.
 *
 * A payout has three possible outcomes, and only two are safe to act on automatically:
 * - `paid`: the customer took the notes. The bank completes the payout.
 * - `not-paid`: no note left the cassettes. The bank refunds at once.
 * - `unknown`: anything else (notes presented but not taken and retracted, a jam, the device stopped answering). The
 *   bank neither refunds nor completes: staff settle it after counting the cassettes.
 */

export type DispenseOutcome = { result: 'paid' | 'not-paid' | 'unknown'; detail?: string }
export type DeviceStatus = { online: boolean; cdm: 'ok' | 'degraded' | 'fault' | 'absent'; cim: 'ok' | 'fault' | 'absent'; ptr: 'ok' | 'paper-low' | 'fault' | 'absent'; doorOpen?: boolean; detail?: string }

export interface AtmHal {
  readonly kind: 'runtime' | 'bridge' | 'simulator'
  readonly simulated: boolean
  status(): Promise<DeviceStatus>
  /** CDM: count, present and wait for the notes to be taken. */
  dispenseCash(notes: Record<string, number>, currency: string): Promise<DispenseOutcome>
  /** CIM: open the acceptor, count what the customer inserts; the machine counts, not the customer. */
  acceptNotes?(currency: string): Promise<Record<string, number>>
  /** PTR: print a receipt. */
  print?(lines: string[]): Promise<void>
}

// ---------------------------------------------------------------------------------------------------------------------
// Device bridge (JSON over a loopback WebSocket).
// ---------------------------------------------------------------------------------------------------------------------
export const BRIDGE_PROTOCOL = 1
type BridgeReply = { id: number; ok: boolean; outcome?: string; data?: unknown; error?: string }
type BridgeEvent = { event: string; data?: unknown }

/** Accept only a WebSocket on this machine. */
export function bridgeUrlAllowed(url: string): boolean {
  try { const u = new URL(url); return (u.protocol === 'ws:' || u.protocol === 'wss:') && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) } catch { return false }
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'readyState'> & { onmessage: ((e: { data: unknown }) => void) | null; onclose: (() => void) | null; onopen: (() => void) | null; onerror: (() => void) | null }

/**
 * Bridge client. `connect` makes the socket (injected so tests can use a fake). Timeouts: commands 20 s, the customer
 * taking the notes `presentTimeoutMs` (default 30 s).
 */
export function bridgeHal(url: string, opts: { connect?: (url: string) => Socket; commandTimeoutMs?: number; presentTimeoutMs?: number } = {}): AtmHal {
  if (!bridgeUrlAllowed(url)) throw new Error('The device bridge must run on this machine (ws://127.0.0.1).')
  const connect = opts.connect ?? (u => new WebSocket(u) as unknown as Socket)
  const commandTimeout = opts.commandTimeoutMs ?? 20_000, presentTimeout = opts.presentTimeoutMs ?? 30_000
  let socket: Socket | null = null, ready: Promise<Socket> | null = null, seq = 0
  const pending = new Map<number, (r: BridgeReply) => void>()
  const listeners = new Set<(e: BridgeEvent) => void>()
  const open = () => {
    if (socket && socket.readyState === 1 && ready) return ready
    ready = new Promise<Socket>((resolve, reject) => {
      const s = connect(url)
      s.onopen = () => { socket = s; resolve(s) }
      s.onerror = () => reject(new Error('The device bridge is not answering.'))
      s.onclose = () => { socket = null; ready = null; for (const [, done] of pending) done({ id: -1, ok: false, error: 'connection lost' }); pending.clear() }
      s.onmessage = e => {
        let m: unknown
        try { m = JSON.parse(String(e.data)) } catch { return }
        if (!m || typeof m !== 'object') return
        const msg = m as Partial<BridgeReply & BridgeEvent>
        if (typeof msg.id === 'number' && pending.has(msg.id)) { pending.get(msg.id)!(msg as BridgeReply); pending.delete(msg.id) }
        else if (typeof msg.event === 'string') for (const l of listeners) l(msg as BridgeEvent)
      }
    })
    return ready
  }
  const command = async (cmd: string, args: Record<string, unknown> = {}, timeout = commandTimeout): Promise<BridgeReply> => {
    const s = await open()
    const id = ++seq
    return new Promise(resolve => {
      const timer = setTimeout(() => { pending.delete(id); resolve({ id, ok: false, error: 'timeout' }) }, timeout)
      pending.set(id, r => { clearTimeout(timer); resolve(r) })
      s.send(JSON.stringify({ v: BRIDGE_PROTOCOL, id, cmd, ...args }))
    })
  }
  const waitEvent = (names: string[], timeout: number) => new Promise<BridgeEvent | null>(resolve => {
    const l = (e: BridgeEvent) => { if (names.includes(e.event)) { listeners.delete(l); clearTimeout(t); resolve(e) } }
    const t = setTimeout(() => { listeners.delete(l); resolve(null) }, timeout)
    listeners.add(l)
  })
  return {
    kind: 'bridge', simulated: false,
    async status() {
      const r = await command('status').catch(() => null)
      if (!r || !r.ok || !r.data || typeof r.data !== 'object') return { online: false, cdm: 'absent', cim: 'absent', ptr: 'absent', detail: r?.error ?? 'no answer' }
      return { online: true, ...(r.data as Omit<DeviceStatus, 'online'>) }
    },
    async dispenseCash(notes, currency) {
      let d: BridgeReply
      try { d = await command('dispense', { currency, notes }) } catch { return { result: 'not-paid', detail: 'bridge not reachable before dispensing' } }
      // The agent answers "not-dispensed" only when no note left the cassettes; any other failure may have moved notes.
      if (!d.ok) return d.outcome === 'not-dispensed' ? { result: 'not-paid', detail: d.error } : { result: 'unknown', detail: `dispense: ${d.error ?? 'failed'}` }
      const taken = waitEvent(['itemsTaken'], presentTimeout + commandTimeout)
      const p = await command('present')
      if (!p.ok) return { result: 'unknown', detail: `present: ${p.error ?? 'failed'}` }
      if (await taken) return { result: 'paid' }
      // Not taken in time: pull the notes back in (to the retract bin). They are not back in the cassettes, so the
      // payout is left for staff to settle after a count rather than refunded on a guess.
      const back = await command('retract')
      return { result: 'unknown', detail: back.ok ? 'notes not taken; retracted' : `notes not taken; retract: ${back.error ?? 'failed'}` }
    },
    async acceptNotes(currency) {
      const start = await command('cashInStart', { currency })
      if (!start.ok) throw new Error('The note acceptor is not available.')
      const r = await command('cashIn', {}, 120_000)
      if (!r.ok || !r.data || typeof r.data !== 'object') { await command('cashInRollback'); throw new Error('The machine could not count your notes.') }
      return r.data as Record<string, number>
    },
    async print(lines) { await command('print', { lines: lines.map(l => String(l).slice(0, 48)) }) },
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Injected runtime and simulator.
// ---------------------------------------------------------------------------------------------------------------------
type LegacyDevice = { dispense(notes: Record<string, number>, currency?: string): Promise<boolean>; acceptNotes?(): Promise<Record<string, number>>; print?(lines: string[]): Promise<void>; status?(): Promise<DeviceStatus> }

export function runtimeHal(d: LegacyDevice): AtmHal {
  return {
    kind: 'runtime', simulated: false,
    status: () => (d.status ? d.status() : Promise.resolve({ online: true, cdm: 'ok', cim: d.acceptNotes ? 'ok' : 'absent', ptr: d.print ? 'ok' : 'absent' })),
    async dispenseCash(notes, currency) {
      try { return (await d.dispense(notes, currency)) ? { result: 'paid' } : { result: 'not-paid' } } catch (e) { return { result: 'unknown', detail: e instanceof Error ? e.message.slice(0, 80) : 'device error' } }
    },
    ...(d.acceptNotes ? { acceptNotes: () => d.acceptNotes!() } : {}),
    ...(d.print ? { print: (l: string[]) => d.print!(l) } : {}),
  }
}

export function simulatorHal(settings: () => { dispense?: DispenseOutcome['result']; delayMs?: number } = () => ({})): AtmHal {
  return {
    kind: 'simulator', simulated: true,
    status: async () => ({ online: true, cdm: 'ok', cim: 'ok', ptr: 'absent', detail: 'simulator' }),
    async dispenseCash() {
      const s = settings()
      await new Promise(r => setTimeout(r, Math.min(Math.max(s.delayMs ?? 2600, 0), 10_000)))
      const result = s.dispense === 'not-paid' || s.dispense === 'unknown' ? s.dispense : 'paid'
      return result === 'paid' ? { result } : { result, detail: 'simulated' }
    },
  }
}
