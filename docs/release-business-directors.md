# Release note: Business account directors

This release adds a list of other directors to Business account requests. The customer making the request is the first director. Each other director has a full name, an NRC or passport number and an optional phone number. It also stops the app asking a signed-in customer again for the name and email they already gave.

Migration `20261213_140749_business_directors` is additive. It adds two tables and changes no existing rows. No money moves and the ledger is not touched.

## Before approving a Business account

Operations or Compliance open the account in the back office and check every director against the company register and that director's ID. Only operations and compliance staff can see director ID numbers and phone numbers; other staff roles cannot. The customer cannot change the list after submitting it. A wrong list means a new request.

## If this release has to be rolled back

An older release does not know about directors. Running it against the upgraded database is unsafe for Business accounts in two ways:

- **Intake.** An older server accepts a Business request but drops its directors. The customer is still told it was requested.
- **Review.** An older back office does not show directors already saved. Staff could approve a Business account without seeing them.

So, while an older release is running:

1. **Hold Business intake.** Do not accept new Business account requests. Ask customers to wait or to call.
2. **Hold Business approvals.** Do not approve any pending Business account. That includes ones submitted on this release, whose directors are saved but hidden.
3. **Roll forward, then review.** Once a release with directors is running again, the saved directors are visible again. Review each pending Business account in full before approving it.
4. **Reconcile dropped lists.** A Business request accepted by an older server has no directors. Staff cannot tell this from a request that listed none. Before approving any Business account requested while the older release was running, contact the customer and confirm the directors. If there are other directors, ask for a new request.

The schema rollback itself is refused while any director is recorded. Roll forward with a fix instead.

## Support requests with a one-character account name

A request sent from the app uses the customer's account name, which can be one character. The current back office keeps that name when staff update the request. An older back office requires two characters and refuses status or reply updates to such a request. While an older back office is running, handle these requests by phone or email, and update them after rolling forward.

## Open forms during the upgrade

App forms now send the id of the customer who opened them. A form left open from before the upgrade has no id, so the server asks the customer to reload the app and send it again. This is expected. Nothing is saved from the refused request.
