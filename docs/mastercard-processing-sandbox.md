# Mastercard Processing: card issuing (sandbox)

Manshya's Mastercard Developers project "Manshya Bank" has **sandbox** credentials for Mastercard Processing:

- **Core**: clients, account contracts, card contracts (card issuing) and card status.
- **Debit**: the stand-in (STIP) balance.
- **Authentication, Credit and Digital** are also in the project, but nothing here uses them yet.

Mastercard Processing acts as Manshya's issuer processor. Manshya keeps the customer, the account and the money, while Mastercard Processing's card management system (CMS) holds the card.

## How a card is issued

1. **The customer requests a card.** In the app they choose a Mastercard debit card, as before.
2. **Operations marks the request issued.** In the back office, Operations sets the card to **Issued**. With the Mastercard programme connected, staff do not type any digits. Manshya orders the card with Mastercard Processing's "Order a Virtual Card" flow:
   1. `POST /clients` creates the customer as a client, numbered `MNS_<customer id>`. This step is skipped if the customer already has a Mastercard card.
   2. `POST /accounts` creates the account contract, numbered `MNS_<account number>`. This step is skipped if the account already has a card.
   3. `POST /cards` creates the card contract.
   4. `GET /cards/{id}` reads the masked card number and expiry.

   Manshya stores only the reference (`mpc:<client>.<account>.<card>`), the **last 4 digits** and the **expiry**. It never stores the full card number, CVC2 or PIN. Each step carries a stable `Idempotency-Key` derived from the card reference, so a retry within 24 hours never creates a second client, account or card.
3. **The customer manages the card.** When they activate, block, unblock or report the card lost, Manshya makes the change at Mastercard Processing **first**:
   - Activating a new card calls `PUT /cards/{id}/active`.
   - Every other change calls `PUT /cards/{id}/status`.

   If Mastercard Processing does not confirm, Manshya changes nothing and shows an error.

Status codes are configured for each issuer at onboarding. The defaults are the generic codes below, and each can be changed with `MASTERCARD_STATUS_ACTIVE`, `_BLOCKED`, `_LOST` and `_CANCELLED`.

| Manshya status | Default code | Meaning |
|---|---|---|
| Active | `00` | Active |
| Blocked | `05` | Do not honour (temporary) |
| Lost | `41` | Lost (permanent) |
| Cancelled | `57` | Deactivated on the issuer's request (permanent) |

## Safety

- **Sandbox only.** The client knows only `sandbox.api.mastercard.com` and is refused when `NODE_ENV=production`. On the live site the card programme stays disconnected, and staff keep issuing cards by hand. No real customer data goes to a test environment.
- **Signed and encrypted.** Every request is signed with OAuth 1.0a (RSA-SHA256 with a body hash). Its body is encrypted with JWE (RSA-OAEP-256 with A256GCM), and responses are decrypted with the service's Mastercard encryption key.
- **Keys stay out of the repository.** They come from environment variables or files, never from code, commits, logs or errors. `*.p12` and `.mastercard/` are git-ignored.
- **Mastercard only.** The programme issues Mastercard cards only, so a Visa request cannot be issued through it.
- **Live issuing needs more.** It requires a signed Mastercard Processing contract, production keys, the product codes and status codes from onboarding, and a separate, reviewed production adapter.

## Set up on your computer (or a staging server)

```bash
scripts/mastercard-sandbox-keys.sh ~/Downloads/<credentials>.zip   # OpenSSL asks for each keystore password
node --import ./tests/helpers/ts-resolve.mjs --env-file=.env.mastercard.local scripts/mastercard-sandbox-check.ts
```

The check orders a sandbox card, blocks and unblocks it, and confirms that card contract `10001` is refused. The download has no Debit client-encryption certificate, so the check skips Debit.

To run the app against the sandbox, start it with the variables from `.env.mastercard.local`. On a staging deploy, set them in that service's environment. Never set them on production.

| Variable | Purpose |
|---|---|
| `MASTERCARD_PROCESSING=sandbox`, `CARD_PROCESSOR=mastercard-processing-sandbox` | Turn the programme on |
| `MASTERCARD_CONSUMER_KEY`, `MASTERCARD_SIGNING_KEY[_FILE]` | Request signing |
| `MASTERCARD_CORE_ENCRYPTION_CERT[_FILE]`, `MASTERCARD_CORE_DECRYPTION_KEY[_FILE]` | Core payload encryption |
| `MASTERCARD_ACCOUNT_PRODUCT_CODE`, `MASTERCARD_CARD_PRODUCT_CODE` | Products. The sandbox uses the documented examples; live codes come from onboarding. |
| `MASTERCARD_CLIENT_PREFIX` (default `MNS_`), `MASTERCARD_CLIENT_TYPE` (default `PR`), `MASTERCARD_CURRENCY` (default `ZMW`) | Optional settings |

## Cardholder services

These appear on an active Mastercard card in the app (Set PIN also on an issued card). Each one needs the App PIN, is limited to 10 requests a minute per customer, and is refused for any card the customer does not own.

| Service | Mastercard Processing call | What Manshya's server sees |
|---|---|---|
| Card details (number, expiry, CVC2) | `GET /cards/{id}` with `Customer-Public-Rsa-Key`, `POST /cards/{id}/card-verification-codes/searches` | Ciphertext only. A response with the number or CVC2 in clear is refused, not forwarded. |
| Show PIN | `POST /cards/{id}/pins/searches` with `Customer-Public-Rsa-Key` | Ciphertext only: the card number and ZPK encrypted to the device key, and the PIN block under the ZPK. |
| Set PIN | `GET /public-keys?data_type_to_secure=PIN_BLOCK`, then `PUT /cards/{id}/pin` with `Key-Index` | An ISO 9564 format 1 PIN block already encrypted to Mastercard Processing's key. |
| Order physical card | `POST /cards/{id}/plastics` with `reissueType: REISSUE` | Nothing secret. The card's PIN must be set first. |

How the device side works (`src/lib/card-crypto.ts`):

- For each request the app makes a one-time RSA-2048 key pair with WebCrypto and sends the public key as hex X.509 DER, in capitals.
- It decrypts with RSA PKCS #1 v1.5, which Mastercard Processing uses and WebCrypto does not offer, and then with TDES-CBC (zero IV, double-length key as K1 K2 K1).
- It reads the PIN from the ISO 9564 format 0 block using the card number.
- Values stay on screen for 30 seconds. Nothing is stored or logged on the device or the server.

A physical order is claimed with one conditional database update (`cards.physical_ordered_at`) before Mastercard is called, so a second plastic is never ordered. If Mastercard refuses the order, the claim is released. The Mastercard request also carries an idempotency key derived from the card reference. Migration `20261214_130106_card_physical_order` adds the column. It is additive and safe to retry, and rolling it back is refused once any physical card has been ordered.

## STIP balance

If Manshya cannot answer an authorisation, Mastercard Processing decides it against the account's STIP balance.

What the job sends:

- For every account with a Mastercard Processing card (issued, active or blocked), it sends the spendable balance: balance minus active holds, never below zero.
- An account that is not active gets zero.

When it runs:

- After scheduled transfers and interest, in the 15-minute scheduler.
- When `POST /banking-jobs/sync-stip` is called with `CRON_SECRET`.

The job only reads the ledger and moves no money.

The STIP balance can be up to 15 minutes old. Mastercard Processing uses it only while Manshya is unreachable.

Until the Debit keys (`MASTERCARD_DEBIT_ENCRYPTION_CERT` and `MASTERCARD_DEBIT_DECRYPTION_KEY`) are configured, the job does nothing. The credentials download did not include a Debit client-encryption certificate, so add one to the Mastercard Developers project for the Debit service and run `scripts/mastercard-sandbox-keys.sh` again.

## Not built yet

- Live issuing: this needs a signed Mastercard Processing contract, production keys and production product codes, and it will be added as a separate reviewed adapter.
- The device crypto has been tested only against a local fake that follows the published sandbox samples. Run the sandbox check against the real sandbox once before relying on it.

## Key expiry

The signing and encryption keys expire in January 2028. Create replacements in the Mastercard Developers project before then.
