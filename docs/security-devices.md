# Devices, sign-in records and new-device limits (Phase 8, part 1)

Protects customers against account takeover: a stolen password alone is not enough to move money out.

## How it works

- **Device cookie.** On sign-in or sign-up the browser gets a random 256-bit device id in the `manshya-device` cookie
  (httpOnly, SameSite=Lax, secure over HTTPS, 2 years). The server stores only an HMAC of it (`devices.idHash`, unique), never
  the id itself. One device id belongs to one customer; a reused id is refused.
- **First device trusted.** The first device a customer signs in from after this release is trusted. Every later
  device starts as **new**.
- **New device.** A new device becomes trusted when the customer confirms it with a one-time code sent to their
  verified email, or automatically after `NEW_DEVICE_HOURS` (default 24, between 1 and 168). The customer gets an
  in-app notification and an email when a new device signs in.
- **Limits on a new device.** Until trusted, a new device cannot: withdraw, send money to anyone but the
  customer's own accounts, save a beneficiary, send Cash Send codes, pay bills, create scheduled payments, change
  the contact email or phone, approve ATM withdrawals, see card details or change card security (card PIN-key
  retrieval excepted), set an app PIN or register a passkey. The refusal is a 403 with a message telling the
  customer how to confirm the device.
- **Revoked device.** A customer can remove a device from a trusted device (never the device in use). A removed
  device is signed out on its next request and never trusted again; signing in again creates a new device record.
- **Sign-in log.** Every sign-in (success or failure) is written to `login-events` with the device, a readable
  device name ("Chrome on Android"), the IP address and whether the device was new. A failed sign-in for an email
  that has no account stores only a keyed hash of the email.

## Staff access

`devices` and `login-events` are in the **Security** admin group, readable by support, compliance, operations and
audit. Nobody can create, edit or delete them through the admin or the API: only the server writes them, and sign-in
records are immutable.

## Effect on money, approvals and audit

No balances, postings or limits change. The device check runs before an action reaches the ledger, so a refused
action posts nothing. The sign-in log adds an audit trail; the migration's rollback is refused once any sign-in is
recorded.

## Deployment notes

- Migration `20261218_080153_devices_login_events` is additive (new tables, two columns on Payload's lock table).
- A signed-in browser with no device record (a session from before devices were recorded, or a cleared cookie) is
  recorded as a new device on its next request, never trusted automatically: an emailed code confirms it, or it is
  trusted 24 hours after first use. Wherever an action is limited, the app offers to confirm the device in place.
- Optional: `NEW_DEVICE_HOURS` to change the waiting time.
