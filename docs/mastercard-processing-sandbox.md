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

## Not built yet

- **Showing card details to the cardholder.** This is Mastercard's "Display card details" flow: the app generates a key pair, and Mastercard encrypts the PAN and CVC2 to the app's public key, so Manshya's server never sees them.
- **PIN management.**
- **Physical cards.**
- **Pushing the STIP balance after each ledger posting.** This needs the Debit client-encryption certificate.

## Key expiry

The signing and encryption keys expire in January 2028. Create replacements in the Mastercard Developers project before then.
