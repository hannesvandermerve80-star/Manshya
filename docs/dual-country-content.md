# Website and app content for South Africa and Zambia

The public site and customer screens serve both countries. Country details come from `src/lib/market.ts`.

## How the country is chosen
- Public pages: a **South Africa / Zambia** switch in the header (and in the mobile menu). The first visit guesses from the
  browser's time zone (Johannesburg, Maseru, Mbabane → South Africa; otherwise Zambia). A choice is remembered on that
  device only (local storage); nothing is sent to the server.
- Signed-in screens, statements, proofs of payment and confirmation letters use the **account's currency** (ZAR → South
  Africa, ZMW → Zambia), not the switch.

## What changes by country
Regulatory line, phone number, address, currency symbol in the calculators, FX home currency (rand or kwacha), loan
amounts, and a note listing services that are kwacha-only today (loans, debit cards, bill payments, Cash Send, ATM cash,
mobile money payouts).

## Regulatory wording
No South African banking licence has been granted, so the site never claims one. Default South African wording:
"South African banking services are subject to regulatory approval." Zambia keeps "Licensed by the Bank of Zambia."
Change the South African line only when the regulator's decision allows, with `NEXT_PUBLIC_ZA_REGULATORY_STATEMENT`.

## Settings (public, set in Railway; a rebuild is needed because Next.js inlines them)
- `NEXT_PUBLIC_ZA_PHONE`: South African phone number. Until set, South African visitors see the Zambian number.
- `NEXT_PUBLIC_ZA_ADDRESS`: South African office address. Until set, the Zambian address is shown.
- `NEXT_PUBLIC_ZA_REGULATORY_STATEMENT`: see above.

## Legal documents
Terms, Privacy Notice, Cookie Notice, Responsible AI, Modern Slavery Statement and Whistleblowing Policy have new
sections for South Africa (POPIA, PAIA, FICA, ECTA, NCA, Protected Disclosures Act, Trafficking in Persons Act,
NFO and FSCA complaints, CODI). They are marked **draft for legal review** and must be reviewed by a South African
attorney before they are relied on. The Cookie Notice now also lists the device cookie added in Phase 8.
