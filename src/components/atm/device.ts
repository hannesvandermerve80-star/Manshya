/**
 * The boundary between the customer screen and the machine's hardware.
 * A real ATM runtime (from the cash dispenser vendor) injects `window.manshyaAtmDevice`. Without one, the screen
 * uses the simulator below, so the whole flow can be tried and tested in a browser. The simulator moves no real cash.
 */
export type Notes = { '20': number; '50': number; '100': number }
export interface AtmDevice {
  readonly simulated: boolean
  /** Pay out the notes. Resolve true only when the customer has been given every note. */
  dispense(notes: Notes): Promise<boolean>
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
