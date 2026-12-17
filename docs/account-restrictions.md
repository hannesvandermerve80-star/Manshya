# Account restrictions (Phase 5)

A restriction holds an account short of closing it. Use it for court orders, fraud, investigations or FIC instructions.

| Kind | Effect |
|---|---|
| No debits | Nothing leaves: transfers, payouts, bill payments, Cash Send, new card authorisations and fees are refused. |
| No credits | Nothing arrives: deposits and transfers in are refused, and incoming bank and mobile money credits go to suspense. |
| No movement | Both of the above. |

Under any kind, these still post:
- staff corrections (reversals and adjustments), so mistakes can still be put right
- captures of card payments authorised before the hold, because the bank already committed those funds to the card scheme

## Two people, every time
1. A compliance or operations officer requests the restriction (Compliance > Account restrictions) and records the reason and any legal reference. Nothing is in force yet.
2. A different officer approves it, and from then on it is in force. Rejecting it needs a reason.
3. To lift it, an officer records why. The restriction stays in force until a different officer approves the lift, or turns it down, which leaves the restriction active.

Restrictions are never edited or deleted. The account, kind and reason are fixed when the restriction is requested, and every step records who did it and when. The customer is told that the account is restricted (not why) and again when it is lifted. The app shows a hold banner on the account.

Reading restrictions is limited to compliance, operations and audit staff, because the reasons are internal.

Migration `20261217_151138_account_restrictions` is additive and atomic. Rolling it back is refused while any restriction exists.
