# Manshya application portal — operations and launch boundaries

## What works

- Public banking information pages and responsive light/dark interfaces.
- Separate applicant email/password authentication using Payload-native password
  hashing and sessions. CMS staff continue to use the existing `/admin` login.
- Saved applications, private document uploads, review messages, and a persistent
  **demo** account number after submission.
- Customer profile-name updates, password changes, active-session timestamps,
  and sign-out-everywhere.
- Contact, business-demo enquiries, insurance enquiries, complaints, and application
  questions stored as private support requests with server-generated references.
- Signed-in applicants see their own requests and customer-visible staff replies.

## Staff workflow

Open `/admin` through your authorised CMS account. App-user accounts cannot access
the CMS. The **Banking applications** group contains applicants, applications,
and private documents. The **Customer support** group contains support requests.

Review an application and update its operational status. To request corrections,
choose `needs-information` and enter an `applicantMessage`. This field is visible
to the applicant; never include internal notes or confidential information.
The applicant can update the returned application, add documents, and resubmit.
The existing demo account number is preserved.

Support requests have `new`, `in-progress`, and `closed` states. The `reply` field
is customer-visible to the signed-in request owner. Anonymous requests remain
staff-only and are not automatically linked to a later signup.

## Security controls implemented

- Private collection reads filtered to the authenticated owner or CMS staff.
- Server-controlled ownership, application workflow, and reference numbers.
- HTTP-only session cookie, secure on HTTPS, isolated from CMS sessions.
- Current-password verification for password changes and global sign-out.
- Payload account lockout after repeated failed password attempts.
- Origin validation for application mutations, including malformed-origin rejection.
- JSON content-type and object-shape checks; streamed request-body size limits.
- Per-file size, MIME type, and signature checks; private upload cache headers.
- A bounded **per-instance** request-rate guard and a support-form honeypot.
- Browser security headers: a content security policy (own origin plus optional Google Analytics only; no framing by other sites), HSTS for two years, `X-Frame-Options`, `nosniff`, a restrictive permissions policy, cross-origin opener/resource policies. Account, application, staff and admin routes are sent `no-store`. The Figma Make preview (`FIGMA=1`) and `next dev` skip the anti-framing rules so the preview can embed the site.
- Fonts are bundled at build time with `next/font`, so visitors do not contact Google to read a page.
- The request-rate guard keys on `x-real-ip` (set by the platform) or the last `x-forwarded-for` entry; the first entry is client-supplied and is not trusted.
- `/.well-known/security.txt` (RFC 9116) lists the security contact; the expiry is regenerated on every request.
- TypeScript validation during production builds.
- Automated application/support validation tests.

The request-rate guard is not a distributed limiter: it resets when the process
restarts and cannot enforce one global quota across replicas. Configure managed
edge/WAF rate limiting and bot protection before public production use.

## Not a production banking system

This is an application and support portal with banking demonstration surfaces.
It does **not** hold money, maintain a financial ledger, issue real bank accounts,
execute transfers, approve loans or insurance, verify identity, or provide live FX.
Demo account numbers cannot receive deposits.

MFA, passkeys, biometric verification, SMS/email verification, email delivery,
email-based password recovery, malware scanning, sanctions/AML screening, and
real-time fraud detection are not integrated. Never represent them as enabled.
Use fictional or redacted documents until independent security review and an
appropriate identity-document processing setup have been completed.

Before launch, the bank must supply approved legal/regulatory text, licences,
deposit-protection terms, product rates/fees, contact details, support procedures,
and privacy/retention policies. Existing bracketed placeholders intentionally remain.
Obtain a professional security assessment, accessibility audit, and banking/
regulatory review. Confirm platform hosting, data residency, backup/recovery,
audit, monitoring, retention/deletion, and incident-response arrangements.

## Rendering and data freshness

Public information pages plus `/apply`, `/login`, `/dashboard`, and `/contact`
are static page shells. `/banking/*` handlers are request-time and private/no-store.
Application and support changes are read fresh when the customer refreshes the
dashboard or signs back in. Staff replies do not send email and are not pushed
automatically to an already-open tab.

## Verification

Run `node --test tests/validation.test.mjs` and `pnpm exec tsc --noEmit`.
Then run `figma make verify-deploy` in the managed environment and inspect its
production route table. `payload build` automatically regenerates Payload types.
Test sign-in, uploads, submission, review, password changes, sign-out, and
anonymous-access denial with fictional test data. Code rollback does not roll
back saved applications, users, files, or support requests.

## Running standalone (outside Figma Make)

Set the variables in `.env.example` (at minimum a long random `PAYLOAD_SECRET`), then:

```
pnpm install
pnpm build        # needs outbound access to fonts.googleapis.com for the admin UI fonts
pnpm start        # applies the bundled SQLite migrations on first start
```

Create the first admin at `/admin`. On Figma Make the `FIGMA_*` variables select the
platform database and sign-in automatically, and the standalone branch is not used.
After changing collections, run `pnpm payload migrate:create <name>` and commit the result.

## Railway

1. Add a **Volume** to the service, mounted at `/data`.
2. Set variables: `PAYLOAD_SECRET` (long random string), `DATABASE_URL=file:/data/manshya.db`,
   `UPLOAD_DIR=/data/uploads`, and `NEXT_PUBLIC_SITE_URL=https://<your-domain>` (set before the build; it is inlined at build time).
3. Generate a public domain under Settings → Networking, deploy, then create the first admin at `/admin`.
SQLite means one replica only; use a hosted database before scaling out.

## Accounts, ledger and verification

**Customer journey:** sign up, application, document upload, email and phone one-time codes, selfie, submit.
Submitting generates a 12-digit account number (`10` + 9 digits + Luhn check digit) with status `pending-approval`.

**Staff journey (Admin panel, group "Banking operations"):**
1. Review the application, documents and selfie. Setting the application to `approved` is refused unless the email and phone are verified and a selfie exists. Approval sets the account to `approved` and emails the customer.
2. When the customer's first payment arrives (bank transfer, mobile money, cash), create a record under **Deposits** with the account, amount in kwacha and the bank's own reference. This credits the ledger and makes the account `active`. The reference must be unique, so one payment cannot be credited twice.
3. **Withdrawal requests:** pay the customer outside the system, then set the request to `paid`. That posts the debit. Use `rejected` with a note to decline.

**Ledger rules:** balances are whole ngwee. `transactions` rows are immutable (no edit, no delete); corrections are new rows. Balances change only through `src/lib/ledger.ts`. Staff cannot edit a balance or force an account to `active`.

**Licence switch:** `BANKING_LIVE` must be `true` for deposits, transfers, withdrawals and recipient lookups. Leave it `false` until the Bank of Zambia licence is granted. When you switch it on, update the "licence registration in progress" notices on the site.

**Variables to set in Railway:** `BANKING_LIVE`, `RESEND_API_KEY`, `EMAIL_FROM`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (or `TWILIO_MESSAGING_SERVICE_SID`), optionally `DEPOSIT_INSTRUCTIONS`, `TRANSFER_LIMIT_ZMW`, `TRANSFER_DAILY_LIMIT_ZMW`, `RISK_LARGE_AMOUNT_ZMW`, `RISK_BURST_COUNT`. Without the email and SMS keys, verification codes cannot be sent and applications cannot be submitted.

## Homepage motion

The homepage uses GSAP + ScrollTrigger (scroll story, reveals, a pinned dashboard sequence on large screens) and Three.js (the 3D card and the globe). Both load on demand, render only while on screen, and are skipped or shown as a still frame when the visitor prefers reduced motion. If WebGL is unavailable, a static card or globe placeholder is shown instead. All dashboards, balances and payments on the homepage are labelled illustrations. The globe and its routes are labelled "not yet available". Land outlines come from Natural Earth (public domain) via `world-atlas`, baked into `motion/land-mask.ts`.

## Founding commitment fee (before the licence)

Approved customers may pay a K 250 **non-refundable** founding commitment fee while `BANKING_LIVE` is off. It is deliberately **not** a deposit: it never touches the ledger or a balance, earns nothing, and the account stays at K 0.00 with every money feature blocked.
1. The customer opens the dashboard, reads the terms, ticks the box, types `I UNDERSTAND` and confirms with their password. The time and Terms version are stored on the account.
2. They pay using their account number as the reference, to the details in `COMMITMENT_INSTRUCTIONS`.
3. Staff (teller or operations) record it under **Commitment fees**. The system refuses it unless the application is approved, the customer has accepted, the amount is exactly the fee, and no fee exists yet for the account. The customer is notified and emailed.
4. `/staff/reports` shows registered, approved, accepted and paid counts and the total, for investors and the Bank of Zambia.

**Take legal advice before collecting any money.** Taking money from the public ahead of a licence, and making a fee non-refundable, carry regulatory and consumer-protection risk. Ask counsel and the Bank of Zambia to confirm the arrangement, and whether a refund is needed if the licence is refused. Terms v1.1 clause "Founding commitment fee" holds the wording.

## Banking features and staff roles

**Customer features (dashboard):** everyday and savings accounts (up to 5 savings pots with goals), instant transfers between own accounts and to other Manshya customers, saved beneficiaries, withdrawals and payments to other banks or mobile money (staff-paid), bill payments (staff-paid), debit card requests with block, unblock, lost and online or international controls, in-app notifications with email alerts, transaction filters, CSV statements, profile changes (address; email and phone confirmed by a code), alert preferences, and password reset by an emailed code.

**Staff roles (Admins → Role).** The first administrator is a super admin; accounts that existed before roles keep full access. Only a super admin creates staff or changes roles.
- *Super admin*: everything. *Operations*: approve applications, process withdrawals, bill payments and cards. *Teller*: record deposits, view accounts. *Compliance*: review risk flags, freeze or restrict accounts, reports. *Support*: answer customer enquiries, read-only accounts.
- Fees, refunds and reversals are recorded under **Adjustments** and post new ledger rows. Original rows are never changed.
- **Risk flags** are raised for large amounts, bursts of transfers and large withdrawals. Reports (staff only): `/staff/reports`, with a transactions CSV export.

**Staff-processed items:** withdrawals, other-bank and mobile money payments, bill payments and card issuing have no automatic rail. Staff pay or issue them outside the system, then mark the record paid or issued, which posts the ledger entry and notifies the customer.

**Not built:** a separate transaction PIN (the account password is re-entered to confirm money movements), SMS alerts, real card issuing or card PIN change, direct biller or interbank integrations, and automated face matching.

**Known limits:** payments are serialised by an in-process lock, which is correct for one instance on one SQLite volume. Moving to several instances needs row-level locking. Transfers are between Manshya accounts only; payments to other banks and mobile money need a payment provider. Selfies are compared by staff, not by automated face matching or liveness detection. Back up the `/data` volume regularly: it holds the ledger.

## Verification codes switched off (OTP_VERIFICATION=off)

While this variable is `off`, email and SMS codes are not required. Email ownership and phone ownership are **not proven**: staff must check them during review. New contact details are saved after password confirmation only and are not marked verified. Password reset by emailed code is disabled (customers are directed to phone support). Remove the variable to restore codes once Resend (verified domain, `EMAIL_FROM`) and Twilio are configured.

## Cards and cash codes
- Cards: customers choose Visa or Mastercard; staff issue in `/admin` (Cards). No card numbers, CVV or PINs are stored. A card processor connects only through `src/lib/card-processor.ts` (see `CARDS-ATM-PARTNER-CHECKLIST.md`).
- Cash codes (`cash-out-codes`): one-time 8-digit code, shown once, stored only as a keyed hash, valid 24 hours, at most 2 open per account, `CASH_OUT_LIMIT_ZMW` per code (default 5000). Staff open the code in `/admin`, type the code the customer reads out into "Presented code", set status to collected. Only then is the debit posted. Check the customer's ID at the counter.

## Leadership page (/leadership)
Board and executive profiles come from the **Board and executive team** collection in `/admin` (Website group). Every planned Board and executive position (`src/lib/positions.ts`) always shows as a card marked "To be confirmed". To fill a card, add a person, pick the **Position** they fill and tick "Show on website"; they appear only when ticked, so publish only verified, approved biographies and photographs. The page shows "will be announced" until people are added. Committee names, governance levels and principles are fixed text in `LeadershipPage.tsx`; confirm they match the bank's actual governance before launch.

## Careers and recruitment portal

**Pages:** `/careers`, `/careers/jobs/<slug>`, `/careers/apply/<slug>`, `/careers/track-application`. Public data comes from `/careers-api/*`.

**Who does what**
- The **HR** staff role (set by a super admin on the staff account) manages Careers in the admin panel: Vacancies, Job applications, Recruitment documents and the Recruitment audit log. Other roles cannot see applicants.
- All suggested positions are created once as **drafts** the first time the system starts with no vacancies. Nothing is public until an HR administrator sets a vacancy to **Open** and gives it a closing date. A vacancy past its closing date shows as closed.
- Vacancies marked **Demonstration vacancy** cannot be opened on a production site.
- The document checklist on each vacancy is filled in from its category when created and can be edited. The apply form always reads the checklist stored on the vacancy.

**Applicant data**
- Applicants have no account. Their uploads are private: the file route needs an HR sign-in, files are sent as downloads and never cached.
- Tracking needs the reference **and** the email address. A wrong reference and a wrong email give the same answer. Only the status, a message written for the applicant, interview details, and document requests are shown. Internal notes and review comments are never returned.
- Status changes email the applicant once email is working, and are written to the audit log either way ("applicant email sent / not sent").
- Set `CAREERS_HR_EMAIL` to be told about each new application. `CAREERS_MAX_UPLOAD_MB` (default 10, maximum 25) sets the per-document limit. `CAREERS_RETENTION_MONTHS` (default 12) sets each application's "retain until" date.

**Limits to know about (be honest with applicants and regulators)**
- Uploads are checked for type, size and file signature, and PDFs with scripts and Word files with macros are refused. This is **not antivirus scanning**. Add a scanning service before large-scale use.
- Encryption of stored files is whatever the hosting volume provides. The app does not encrypt files itself.
- Retention is recorded, not enforced: HR must review and delete applications after their "retain until" date.
- The audit log records vacancy, status and document-review changes. It does not record who merely viewed or downloaded a file.
- HR reports and exports use the admin panel's list views and export. There is no separate dashboard.
- Regulated roles (Board and executive) collect extra declarations and documents. That is the bank's own fit-and-proper screening. It is **not** a submission to the Bank of Zambia, and nothing is approved automatically.
- The data-protection wording and retention period need review by your advocate against the Zambian Data Protection Act.

## Applying for an account on WhatsApp

People can open an application by chatting with Manshya on WhatsApp. It uses the same validation, the same `applications` records, the same documents and the same staff review as the website. Nothing is approved by the chat: a submitted application waits for staff like any other. The website offers an "Apply on WhatsApp" button only when the bot is connected.

**How it works.** Meta (WhatsApp Business Cloud API) sends each message to `/whatsapp/webhook`. The request is accepted only if its `X-Hub-Signature-256` matches the app secret, checked on the exact bytes received. The conversation (`src/lib/whatsapp-flow.ts`) collects the same fields as the website form, and each answer goes through the same validation (NRC format, 18+, provinces, and so on). When the person accepts the terms and privacy notice, a user and a draft application are created (`channel = whatsapp`) and the number is recorded as verified (WhatsApp proves they hold it). They then send an ID photo, proof of address and a selfie, which are checked (JPG/PNG/PDF, up to 5 MB, real file signature) and stored as application documents. On "Submit" the application is submitted exactly as on the website. They receive a reference (MSH-…) and a one-time link to `/claim-account`, where they set a password and continue online. The link works once, for 7 days; only a hash is stored. Sending WEBSITE issues a fresh link. Other keywords: STATUS, HELP, RESTART, STOP.

**Things to know.**
- The selfie sent over WhatsApp is an ordinary photo, not the live capture the website uses. Staff must compare it with the ID document by eye, as for any application.
- Photos pass through Meta (WhatsApp). The opening message says so and links the privacy notice. The privacy notice should mention WhatsApp and Meta as a channel; have your advocate review that wording.
- If verification codes are switched on (no `OTP_VERIFICATION=off`), the email still has to be confirmed on the website, so the application is left as a draft and the person is sent the link to finish it.
- Only Zambian (+260) numbers can apply on WhatsApp. Others are pointed to the website.
- Half-finished conversations are forgotten after 30 days; after 7 days of silence they restart. Retried deliveries are ignored (message ids are remembered).
- Decision notices (approved / declined) are also sent on WhatsApp, best effort. WhatsApp only allows free-text messages within 24 hours of the person's last message, so a later notice may not be delivered; the email and in-app notices are unchanged. To message people after 24 hours reliably, create a message template in Meta Business Manager (needs Meta approval) and ask for it to be added.

**Setting it up (done by the account owner, in Meta's tools).**
1. Create a Meta developer app of type Business, add the WhatsApp product, and link it to the VINK Group Pty Ltd Meta Business account (business verification is needed to go live).
2. Add the Manshya WhatsApp number and note its **Phone number ID**. Create a **System User** access token with `whatsapp_business_messaging` and `whatsapp_business_management` permissions (a permanent token, not the 24-hour test token).
3. Copy the **App secret** (App settings > Basic).
4. In Railway set `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any long random string you make up) and `WHATSAPP_NUMBER` (digits, for example 260955548500). Never put these in the repository or in chat.
5. In the Meta app's WhatsApp > Configuration, set the callback URL to `https://<your site>/whatsapp/webhook`, the verify token to the same `WHATSAPP_VERIFY_TOKEN`, and subscribe to the **messages** field.
6. Message the number from a Zambian phone and test a full application. Until step 4 is complete the website shows no WhatsApp button and the webhook answers 503.

`WHATSAPP_API_BASE` exists only so tests can point at a mock server; leave it unset in production.

## Mobile app (installable web app)

The Manshya mobile app is an installable web app (a PWA) at `/app`. It uses the same sign-in, accounts, payments and security rules as the website, so there is one set of money logic to protect. On Android, Chrome offers "Add to home screen" (and the app shows its own button); on iPhone, Safari > Share > "Add to Home Screen". It then opens full screen with the Manshya icon. It follows the phone's light or dark setting.

**Screens.** Home (balance, quick actions, recent activity), Pay (send money, send cash, cash code, withdraw, bills, receive), Cards, Activity (transactions, statements) and More (notifications, savings, saved people, account letter, settings and security, call us, sign out). Money services stay locked while the banking licence is not held, with the same wording as the website.

**What is and is not kept on the phone.** The service worker (`public/sw.js`) keeps only the app's own scripts, styles and icons, plus an offline page. It never stores balances, transactions or any API response, never touches non-GET requests, and always fetches the app page fresh. `/app` and `/sw.js` are served with no-store headers. Offline, the app shows a plain "You are offline" page. Nothing works offline, by design.

**App lock (PIN and fingerprint or face).** In More > "App lock and phone alerts" a customer can set a 6-digit PIN and/or add the phone's own fingerprint or face unlock (a WebAuthn passkey: Manshya stores only a public key, never biometrics). The app locks after a minute in the background or five idle minutes; with a lock set, fifteen minutes away signs out completely. While locked, the server treats that device as signed out: balances and every money operation are refused until the PIN or passkey unlocks it. It never replaces the password: signing in always needs the password, and setting or changing a PIN, adding or removing a passkey all re-ask the password. The PIN is a salted scrypt hash. Five wrong PINs remove the PIN and end the session. Trivial PINs (000000, 123456, 121212) are refused. Limits: the lock is a signed cookie, so it is a guard for a phone left unattended, not a substitute for the phone's own screen lock; without a lock set, the app signs out after five idle minutes.

**Phone alerts (Web Push).** Customers can turn on alerts for a phone (iPhone needs the app installed to the home screen first). The alert text is always generic ("You have a new notification"), never amounts, names or account numbers, because lock screens can be read by others. It needs a VAPID key pair in the environment: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and optionally `VAPID_SUBJECT` (a `mailto:` address). Without them the option is hidden. Create the pair with `npx web-push generate-vapid-keys` and keep the private key in Railway only. Gone subscriptions are removed automatically. Delivery is best effort; the in-app and email notices are unchanged.

**Not built:** a separate transaction PIN (the account password is re-entered to confirm money movements), SMS alerts, real card issuing or card PIN change, direct biller or interbank integrations, and automated face matching.

**Known limits:** payments are serialised by an in-process lock, which is correct for one instance on one SQLite volume. Moving to several instances needs row-level locking. Transfers are between Manshya accounts only; payments to other banks and mobile money need a payment provider. Selfies are compared by staff, not by automated face matching or liveness detection. Back up the `/data` volume regularly: it holds the ledger.

## Verification codes switched off (OTP_VERIFICATION=off)

While this variable is `off`, email and SMS codes are not required. Email ownership and phone ownership are **not proven**: staff must check them during review. New contact details are saved after password confirmation only and are not marked verified. Password reset by emailed code is disabled (customers are directed to phone support). Remove the variable to restore codes once Resend (verified domain, `EMAIL_FROM`) and Twilio are configured.

## Cards and cash codes
- Cards: customers choose Visa or Mastercard; staff issue in `/admin` (Cards). No card numbers, CVV or PINs are stored. A card processor connects only through `src/lib/card-processor.ts` (see `CARDS-ATM-PARTNER-CHECKLIST.md`).
- Cash codes (`cash-out-codes`): one-time 8-digit code, shown once, stored only as a keyed hash, valid 24 hours, at most 2 open per account, `CASH_OUT_LIMIT_ZMW` per code (default 5000). Staff open the code in `/admin`, type the code the customer reads out into "Presented code", set status to collected. Only then is the debit posted. Check the customer's ID at the counter.

## Leadership page (/leadership)
Board and executive profiles come from the **Board and executive team** collection in `/admin` (Website group). Every planned Board and executive position (`src/lib/positions.ts`) always shows as a card marked "To be confirmed". To fill a card, add a person, pick the **Position** they fill and tick "Show on website"; they appear only when ticked, so publish only verified, approved biographies and photographs. The page shows "will be announced" until people are added. Committee names, governance levels and principles are fixed text in `LeadershipPage.tsx`; confirm they match the bank's actual governance before launch.

## Careers and recruitment portal

**Pages:** `/careers`, `/careers/jobs/<slug>`, `/careers/apply/<slug>`, `/careers/track-application`. Public data comes from `/careers-api/*`.

**Who does what**
- The **HR** staff role (set by a super admin on the staff account) manages Careers in the admin panel: Vacancies, Job applications, Recruitment documents and the Recruitment audit log. Other roles cannot see applicants.
- All suggested positions are created once as **drafts** the first time the system starts with no vacancies. Nothing is public until an HR administrator sets a vacancy to **Open** and gives it a closing date. A vacancy past its closing date shows as closed.
- Vacancies marked **Demonstration vacancy** cannot be opened on a production site.
- The document checklist on each vacancy is filled in from its category when created and can be edited. The apply form always reads the checklist stored on the vacancy.

**Applicant data**
- Applicants have no account. Their uploads are private: the file route needs an HR sign-in, files are sent as downloads and never cached.
- Tracking needs the reference **and** the email address. A wrong reference and a wrong email give the same answer. Only the status, a message written for the applicant, interview details, and document requests are shown. Internal notes and review comments are never returned.
- Status changes email the applicant once email is working, and are written to the audit log either way ("applicant email sent / not sent").
- Set `CAREERS_HR_EMAIL` to be told about each new application. `CAREERS_MAX_UPLOAD_MB` (default 10, maximum 25) sets the per-document limit. `CAREERS_RETENTION_MONTHS` (default 12) sets each application's "retain until" date.

**Limits to know about (be honest with applicants and regulators)**
- Uploads are checked for type, size and file signature, and PDFs with scripts and Word files with macros are refused. This is **not antivirus scanning**. Add a scanning service before large-scale use.
- Encryption of stored files is whatever the hosting volume provides. The app does not encrypt files itself.
- Retention is recorded, not enforced: HR must review and delete applications after their "retain until" date.
- The audit log records vacancy, status and document-review changes. It does not record who merely viewed or downloaded a file.
- HR reports and exports use the admin panel's list views and export. There is no separate dashboard.
- Regulated roles (Board and executive) collect extra declarations and documents. That is the bank's own fit-and-proper screening. It is **not** a submission to the Bank of Zambia, and nothing is approved automatically.
- The data-protection wording and retention period need review by your advocate against the Zambian Data Protection Act.

## Applying for an account on WhatsApp

People can open an application by chatting with Manshya on WhatsApp. It uses the same validation, the same `applications` records, the same documents and the same staff review as the website. Nothing is approved by the chat: a submitted application waits for staff like any other. The website offers an "Apply on WhatsApp" button only when the bot is connected.

**How it works.** Meta (WhatsApp Business Cloud API) sends each message to `/whatsapp/webhook`. The request is accepted only if its `X-Hub-Signature-256` matches the app secret, checked on the exact bytes received. The conversation (`src/lib/whatsapp-flow.ts`) collects the same fields as the website form, and each answer goes through the same validation (NRC format, 18+, provinces, and so on). When the person accepts the terms and privacy notice, a user and a draft application are created (`channel = whatsapp`) and the number is recorded as verified (WhatsApp proves they hold it). They then send an ID photo, proof of address and a selfie, which are checked (JPG/PNG/PDF, up to 5 MB, real file signature) and stored as application documents. On "Submit" the application is submitted exactly as on the website. They receive a reference (MSH-…) and a one-time link to `/claim-account`, where they set a password and continue online. The link works once, for 7 days; only a hash is stored. Sending WEBSITE issues a fresh link. Other keywords: STATUS, HELP, RESTART, STOP.

**Things to know.**
- The selfie sent over WhatsApp is an ordinary photo, not the live capture the website uses. Staff must compare it with the ID document by eye, as for any application.
- Photos pass through Meta (WhatsApp). The opening message says so and links the privacy notice. The privacy notice should mention WhatsApp and Meta as a channel; have your advocate review that wording.
- If verification codes are switched on (no `OTP_VERIFICATION=off`), the email still has to be confirmed on the website, so the application is left as a draft and the person is sent the link to finish it.
- Only Zambian (+260) numbers can apply on WhatsApp. Others are pointed to the website.
- Half-finished conversations are forgotten after 30 days; after 7 days of silence they restart. Retried deliveries are ignored (message ids are remembered).
- Decision notices (approved / declined) are also sent on WhatsApp, best effort. WhatsApp only allows free-text messages within 24 hours of the person's last message, so a later notice may not be delivered; the email and in-app notices are unchanged. To message people after 24 hours reliably, create a message template in Meta Business Manager (needs Meta approval) and ask for it to be added.

**Setting it up (done by the account owner, in Meta's tools).**
1. Create a Meta developer app of type Business, add the WhatsApp product, and link it to the VINK Group Pty Ltd Meta Business account (business verification is needed to go live).
2. Add the Manshya WhatsApp number and note its **Phone number ID**. Create a **System User** access token with `whatsapp_business_messaging` and `whatsapp_business_management` permissions (a permanent token, not the 24-hour test token).
3. Copy the **App secret** (App settings > Basic).
4. In Railway set `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (any long random string you make up) and `WHATSAPP_NUMBER` (digits, for example 260955548500). Never put these in the repository or in chat.
5. In the Meta app's WhatsApp > Configuration, set the callback URL to `https://<your site>/whatsapp/webhook`, the verify token to the same `WHATSAPP_VERIFY_TOKEN`, and subscribe to the **messages** field.
6. Message the number from a Zambian phone and test a full application. Until step 4 is complete the website shows no WhatsApp button and the webhook answers 503.

`WHATSAPP_API_BASE` exists only so tests can point at a mock server; leave it unset in production.

## Mobile app (installable web app)

The Manshya mobile app is an installable web app (a PWA) at `/app`. It uses the same sign-in, accounts, payments and security rules as the website, so there is one set of money logic to protect. On Android, Chrome offers "Add to home screen" (and the app shows its own button); on iPhone, Safari > Share > "Add to Home Screen". It then opens full screen with the Manshya icon. It follows the phone's light or dark setting.

**Screens.** Home (balance, quick actions, recent activity), Pay (send money, send cash, cash code, withdraw, bills, receive), Cards, Activity (transactions, statements) and More (notifications, savings, saved people, account letter, settings and security, call us, sign out). Money services stay locked while the banking licence is not held, with the same wording as the website.

**What is and is not kept on the phone.** The service worker (`public/sw.js`) keeps only the app's own scripts, styles and icons, plus an offline page. It never stores balances, transactions or any API response, never touches non-GET requests, and always fetches the app page fresh. `/app` and `/sw.js` are served with no-store headers. Offline, the app shows a plain "You are offline" page. Nothing works offline, by design.

**Session safety.** The app signs the person out after 5 minutes with no use, or 5 minutes in the background, and ends the server session too. There is no biometric or PIN lock yet; it relies on the phone's own lock screen. Do not describe it as having either.

**Not built:** native iOS/Android store apps. They need Apple and Google developer accounts and a licensed institution behind the listing, and cannot be tested without real devices. The installable app covers the same screens; wrap it for the stores (for example with Capacitor) once the licence and store accounts exist.

## Licensed operation (December 2026)

Manshya Bank is licensed by the Bank of Zambia, and the site says so without a licence number. Add the number and date to the footer, Terms and account letters when they are supplied. Money features run while `BANKING_LIVE=true` is set on the host; remove it to switch money services off. The founding commitment fee is no longer offered to new customers (it only appears for people who already paid). The Terms were updated for a licensed bank, but counsel must still review the deposit-protection wording, fees and the founding-fee clauses before the next version is published.
