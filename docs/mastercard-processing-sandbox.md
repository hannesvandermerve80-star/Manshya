# Mastercard Processing Debit: sandbox client

Manshya's Mastercard Developers project ("Manshya") has **sandbox** credentials for **Mastercard Processing Debit**.

## What the API does

The API has one operation:

- `PUT /accounts/{account_contract_id}/stip-balance`

It sets the **STIP (Stand-In Processing) balance** of an account contract. That is the available balance Mastercard Processing uses to approve or decline card payments while the issuer's own systems cannot answer. Mastercard says to call it when Mastercard Processing would not otherwise know the available balance changed, for example after a top-up or a transfer into the account.

Account contracts are created in Mastercard Processing's card management system during onboarding. The sandbox accepts any contract id and returns mock responses, except `10001`, which it answers with `ACCOUNT_CONTRACT_DOES_NOT_EXIST`.

## What is built

- `src/lib/mastercard/oauth1.ts`: signs every request with OAuth 1.0a (RSA-SHA256 with `oauth_body_hash`).
- `src/lib/mastercard/jwe.ts`: encrypts request bodies as JWE (RSA-OAEP-256 with A256GCM; `kid` is the certificate's public-key fingerprint) and decrypts encrypted responses.
- `src/lib/mastercard/processing.ts`:
  - `sandboxConfig()` reads the keys from the environment.
  - `updateStipBalance()` sends the encrypted, signed update and returns `204`, or Mastercard's reason code and description.
- `scripts/mastercard-sandbox-keys.sh`: turns the credentials download into PEM files under `.mastercard/` and writes `.env.mastercard.local`. Both are git-ignored and readable only by you. OpenSSL asks for each keystore password itself.
- `scripts/mastercard-sandbox-check.ts`: runs the sandbox's documented test cases.

Everything uses Node's own crypto, so no new dependency handles the keys.

## Safety rules

- **Sandbox only.** The client knows only the sandbox URL and is refused when `NODE_ENV=production`, so no real customer's balance is ever sent to a test environment.
- **Keys stay out of the code.** They come from environment variables or files and are never in code, commits, logs or error messages. `*.p12` and `.mastercard/` are git-ignored.
- **Not yet called by the app.** Nothing in the app calls the client yet. Connecting it to real balances needs:
  1. a signed Mastercard Processing contract;
  2. production keys;
  3. account contracts from onboarding, mapped to Manshya accounts;
  4. a reviewed change that pushes the available balance after each ledger posting. That change must be reliable, with retries and a record of each update, and must handle expired holds.

## Run the sandbox check (on your computer)

```bash
scripts/mastercard-sandbox-keys.sh ~/Downloads/<credentials>.zip
node --import ./tests/helpers/ts-resolve.mjs --env-file=.env.mastercard.local scripts/mastercard-sandbox-check.ts
```

Expected output:

```
PASS  STIP balance update accepted (204), …
PASS  unknown account contract refused (404 ACCOUNT_CONTRACT_DOES_NOT_EXIST)
```

## Key expiry

The signing key expires on 12 January 2028. The encryption keys expire on 13 January 2028. Create replacements in the Mastercard Developers project before those dates.
