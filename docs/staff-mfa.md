# Staff two-step sign-in (Phase 8, part 3: privileged access)

Every staff account signs in with a password **and** a 6-digit code from an authenticator app (Google Authenticator,
Microsoft Authenticator, Authy, 1Password and similar). Codes follow RFC 6238 (SHA-1, 30 seconds); no third-party code.

## What a staff member sees
1. Sign in at `/admin` as before.
2. The dashboard says **access paused** and links to `/staff/security`.
3. First time: **Set it up now**, add the key to the authenticator app, enter the code. Ten one-time **recovery
   codes** are shown once: store them offline.
4. Every later sign-in: enter the newest code (or a recovery code) at `/staff/security`.

A confirmed session lasts `STAFF_MFA_SESSION_HOURS` (default 12, 1 to 24). Signing in again needs a new code.

## What is enforced
- **Until the session is confirmed, the account has no staff rights at all.** Every access rule (`isStaff`, `roleOf`,
  `hasRole`), staff page and staff API treats it as a non-staff user. It can only read its own admin record and use
  `/staff/security`. Direct `collection === 'admins'` checks were replaced with `isStaff` everywhere except sign-out and the second-step page itself.
- A code can be used once (no replay), with one step of clock drift either way.
- 5 wrong codes lock the second step for 15 minutes, and the staff member is emailed.
- Secrets are stored sealed with AES-256-GCM under a key derived from the server secret; recovery codes as keyed hashes.
  Nobody (not even a super admin) can read or set these fields through the admin panel or API.
- Set-up is allowed only once. A lost phone needs a **reset by another super admin**, with a written reason (the staff
  member is emailed). A super admin cannot reset their own.
- Every event (set-up started, enrolled, confirmed, failed, locked, recovery code used, reset) is written to
  **Security → Staff security events**, readable by compliance and audit, and immutable.
- Folders and Tags are now staff-only (Payload's default let any signed-in customer use them).

## Rollout (important)
On the first start of this release **every staff member loses access until they set up two-step sign-in** at
`/staff/security`. Tell staff before deploying. The first super admin should set up first, so they can reset others.

## Break glass
If every super admin has lost both their authenticator and recovery codes, set `STAFF_MFA_REQUIRED=false` in Railway,
redeploy, reset the accounts, then remove the setting at once. `/staff/security` shows a warning while it is off.
Leaving it off is a critical finding.

## Effect on money, approvals and audit
No balances, postings or approvals change. Staff decisions still need the same roles and two-person rules; they now
also need a confirmed session. Rolling back the migration is refused once anyone has set it up.
