/**
 * The boundary between the customer screen and the machine's hardware.
 * A real ATM runtime (from the cash dispenser vendor) injects `window.manshyaAtmDevice`. Without one, the screen
 * uses the simulator below, so the whole flow can be tried and tested in a browser. The simulator moves no real cash.
 */
/** Notes by denomination: K10, K20, K50, K100, K200. */
export type Notes = { '10': number; '20': number; '50': number; '100': number; '200': number }
export const NO_NOTES: Notes = { '10': 0, '20': 0, '50': 0, '100': 0, '200': 0 }
export const NOTE_DENOMINATIONS = ['200', '100', '50', '20', '10'] as const
export interface AtmDevice {
  readonly simulated: boolean
  /** Pay out the notes (by denomination) in `currency` (ISO code; kwacha when left out). Resolve true only when the
   *  customer has been given every note. */
  dispense(notes: Record<string, number>, currency?: string): Promise<boolean>
  /** Count notes the customer put in the acceptor. Resolve with the counted notes (the machine, not the customer, counts). */
  acceptNotes?(): Promise<Notes>
  print?(lines: string[]): Promise<void>
}
declare global { interface Window { manshyaAtmDevice?: Omit<AtmDevice, 'simulated'> } }

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const simulator: AtmDevice = { simulated: true, async dispense() { await wait(2600); return true } }
export function getDevice(): AtmDevice {
  if (typeof window !== 'undefined' && window.manshyaAtmDevice) return { simulated: false, ...window.manshyaAtmDevice }
  return simulator
}
