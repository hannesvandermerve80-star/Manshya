/**
 * The boundary between the customer screen and the machine's hardware.
 * A real ATM runtime (from the cash dispenser vendor) injects `window.manshyaAtmDevice`. Without one, the screen
 * uses the simulator below, so the whole flow can be tried and tested in a browser. The simulator moves no real cash.
 */
/** Notes by denomination: K10, K20, K50, K100, K200. */
export type Notes = { '10': number; '20': number; '50': number; '100': number; '200': number }
export const NO_NOTES: Notes = { '10': 0, '20': 0, '50': 0, '100': 0, '200': 0 }
export const NOTE_DENOMINATIONS = ['200', '100', '50', '20', '10'] as const
import { bridgeHal, bridgeUrlAllowed, runtimeHal, simulatorHal, type AtmHal, type DeviceStatus } from './hal'
export type { AtmHal, DispenseOutcome } from './hal'

/** The original runtime contract, still supported (see hal.ts for how its results are read). */
export interface AtmDevice {
  /** Pay out the notes (by denomination) in `currency` (ISO code; kwacha when left out). Resolve true only when the
   *  customer has been given every note; false only when no note left the cassettes; throw when unsure. */
  dispense(notes: Record<string, number>, currency?: string): Promise<boolean>
  /** Count notes the customer put in the acceptor. Resolve with the counted notes (the machine, not the customer, counts). */
  acceptNotes?(): Promise<Notes>
  print?(lines: string[]): Promise<void>
  status?(): Promise<DeviceStatus>
}
declare global { interface Window { manshyaAtmDevice?: AtmDevice } }

const stored = (key: string) => { try { return window.localStorage.getItem(key) } catch { return null } }
/** The machine's hardware: the injected runtime, else the local device bridge, else the simulator. */
export function getDevice(): AtmHal {
  if (typeof window !== 'undefined' && window.manshyaAtmDevice) return runtimeHal(window.manshyaAtmDevice)
  const bridge = typeof window !== 'undefined' ? stored('manshya.atm.bridge') : null
  if (bridge && bridgeUrlAllowed(bridge)) return bridgeHal(bridge)
  return simulatorHal(() => { try { return JSON.parse(stored('manshya.atm.sim') ?? '{}') } catch { return {} } })
}
