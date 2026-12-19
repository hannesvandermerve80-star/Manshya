# ATM device bridge protocol (version 1)

The ATM screen (a web page in the kiosk browser) never drives hardware directly. On a production ATM a small **device
bridge agent**, supplied with or written for the machine, runs on the ATM PC. It drives the devices through CEN/XFS
(or the vendor's own API) and talks to the screen over a WebSocket **on the machine itself**.

- Address: `ws://127.0.0.1:<port>` (or `localhost`, `[::1]`). The screen refuses any other host.
- Configured once at installation: in the kiosk browser's local storage, `manshya.atm.bridge = "ws://127.0.0.1:7801"`.
- Messages are JSON text frames. The screen sends commands; the agent answers each command and may send events.
- The agent must listen on loopback only and accept connections only from the kiosk browser.

Implementation on the screen: `src/components/atm/hal.ts` (`bridgeHal`). Tests: `tests/atm-hal.test.mjs`.

## Commands

Every command: `{ "v": 1, "id": <number>, "cmd": "<name>", ...arguments }`.
Every answer: `{ "id": <same>, "ok": true|false, "outcome"?: "...", "data"?: ..., "error"?: "short text" }`.
The screen waits 20 seconds for an answer, then treats the command as failed.

| Command | XFS equivalent | Arguments | Answer |
|---|---|---|---|
| `status` | `WFS_INF_CDM_STATUS`, `WFS_INF_CIM_STATUS`, `WFS_INF_PTR_STATUS`, `WFS_INF_SIU_STATUS` | none | `data: { cdm: "ok"\|"degraded"\|"fault"\|"absent", cim: ..., ptr: "ok"\|"paper-low"\|"fault"\|"absent", doorOpen?: bool }` |
| `dispense` | `WFS_CMD_CDM_DISPENSE` | `currency` (ISO code), `notes` `{ "<denomination>": <count> }` | `ok: true` when the notes are counted and stacked. On failure, `outcome: "not-dispensed"` **only** if no note left the cassettes. |
| `present` | `WFS_CMD_CDM_PRESENT` | none | `ok: true` when the shutter opened with the notes |
| `retract` | `WFS_CMD_CDM_RETRACT` | none | `ok: true` when the notes went to the retract bin |
| `cashInStart` | `WFS_CMD_CIM_CASH_IN_START` | `currency` | `ok` |
| `cashIn` | `WFS_CMD_CIM_CASH_IN` | none (waits up to 120 s) | `data: { "<denomination>": <count> }`, counted by the machine |
| `cashInRollback` | `WFS_CMD_CIM_CASH_IN_ROLLBACK` | none | `ok` (notes returned to the customer) |
| `print` | `WFS_CMD_PTR_PRINT_FORM` / raw data | `lines`: up to 48 characters each | `ok` |

## Events

`{ "event": "<name>", "data"?: ... }`

| Event | XFS equivalent | Meaning |
|---|---|---|
| `itemsTaken` | `WFS_SRVE_CDM_ITEMSTAKEN` | The customer took the presented notes |
| `itemsPresented` | `WFS_SRVE_CDM_ITEMSPRESENTED` | Optional |
| `deviceError` | `WFS_SYSE_HARDWARE_ERROR` | Optional, `data: { device, detail }` |
| `doorOpen` | `WFS_SRVE_SIU_PORT_STATUS` | Optional |

## How a payout is decided

1. `dispense`. If it fails with `outcome: "not-dispensed"`, the payout is **not paid**: the bank refunds at once.
   Any other failure is **unknown**.
2. `present`. If it fails, **unknown**.
3. Wait for `itemsTaken` (30 seconds). If it arrives, **paid**.
4. Otherwise `retract`. The notes are in the retract bin, not the cassettes, so the payout is **unknown**.

**Unknown** payouts are never refunded or completed automatically: the transaction is marked unconfirmed with the
reason, and staff settle it (cash paid, or cash not paid) after counting the cassettes and the retract bin.

## Without a bridge

- A vendor runtime may instead set `window.manshyaAtmDevice` (`dispense` resolving true = paid, false = no note left
  the cassettes, throwing = unknown).
- In a normal browser the screen uses the simulator, which moves no cash. For testing, set
  `manshya.atm.sim = {"dispense":"paid"|"not-paid"|"unknown","delayMs":0}` in local storage.
