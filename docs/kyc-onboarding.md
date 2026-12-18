# Onboarding and KYC per country (Phase 6, part 1)

Rules live in `src/lib/kyc.ts`. Thresholds and weights are a technical starting point for compliance and legal counsel to confirm before going live.

## Country of the applicant
The applicant chooses Zambia or South Africa when they start. That choice decides:

| | Zambia (ZM) | South Africa (ZA) |
|---|---|---|
| Identity document | NRC (123456/78/9) or passport | SA ID or passport |
| Phone | +260 and 9 digits | +27 and 9 digits |
| Provinces | The 10 Zambian provinces | The 9 South African provinces |
| First account currency | ZMW | ZAR |

An SA ID number is checked in three ways: it must contain a real date of birth that matches the one given, the citizenship digit must be 0 or 1, and the Luhn check digit must be right. On submission the applicant's country is fixed on their profile, so their rules, limits and currencies follow it. Existing customers and applications are Zambia.

## Documents
Every applicant uploads an identity document, proof of address (3 months old or newer) and a selfie. A Business application also needs the company registration certificate (PACRA or CIPC) and a shareholding or beneficial ownership declaration listing everyone with 25% or more. An application cannot be submitted until every required document is there.

## Customer risk rating
The rating is worked out when the application is submitted, from what was declared. The applicant cannot set or change it.

- A politically exposed person (PEP) is always high risk and must explain their source of wealth.
- Otherwise points add up:
  - foreign national: 2
  - business account: 1
  - source of funds "Other": 1
  - high declared income: 1, or 2 when the applicant is neither employed nor self-employed
- The total gives the rating: 0 to 1 is low, 2 to 3 medium, 4 or more high.

The score, the rating and the factors behind it are kept on the application.

## Enhanced due diligence (EDD)
1. A high-risk application cannot be approved until compliance records EDD as approved. The record says what was checked: source of wealth, adverse media and senior management sign-off.
2. EDD is recorded once, by a compliance officer, who is recorded as the person who did it.
3. The application is then approved by a different staff member (operations or super admin).

## Sanctions at approval
At approval the applicant is screened against the sanctions list again. Any open or confirmed match stops the approval until compliance clears it.

## Migration
Migration `20261218_064215_kyc_onboarding` adds the new fields; existing applications are Zambia. Applications already submitted but not yet decided are rated straight away, so a high-risk applicant in the queue also needs EDD. The migration runs in one transaction. Rolling it back is refused once South African applications or EDD records exist.

## Beneficial owners (part 2)
A Business application lists everyone who owns 25% or more of the business, and anyone who controls it, up to 10 people. For each person it records their name, nationality, identity document (checked like the applicant's), share and role, and whether they are a PEP. Shares may not add up to more than 100%. A PEP owner makes the application high risk. At approval every owner is screened against the sanctions list, and a match stops the approval.

## Document checks (part 2)
1. Operations or compliance staff accept or reject each uploaded document. A rejection needs a reason.
2. Accepting a proof of address requires the date on the document.
3. Only the check itself changes: the file, its type, the owner and the application stay as uploaded. Who checked the document and when is recorded.
4. Approval needs every required document accepted, and a proof of address dated 92 days or less before approval (`PROOF_OF_ADDRESS_DAYS`).

## Periodic reviews (part 2)
At approval the customer gets their risk rating and a first review date: one year for high risk, two for medium and three for low (`KYC_REVIEW_MONTHS_HIGH`, `_MEDIUM` and `_LOW`).

`/staff/reports/kyc-reviews` lists the reviews that are overdue or due within 30 days, highest risk first. Compliance records each review in Compliance > KYC reviews. A review records:
- what was checked
- the outcome: no change, rating changed, restricted or exit
- any new rating, which sets the next due date

Reviews are never edited or deleted.

When the migration runs, existing customers get their onboarding rating (low where none was recorded) and a review date counted from their approval. A date already in the past becomes today, so those customers show as due.

## WhatsApp
WhatsApp applications offer Everyday and Savings. Business accounts are opened on the website, because they need company documents and owner details.

## Still to come
- PEP and sanctions list feeds from a provider (these need an external contract)
- Electronic identity checks (Home Affairs in South Africa, the national registration office in Zambia) through a verification provider
- Onboarding through WhatsApp for South Africa
