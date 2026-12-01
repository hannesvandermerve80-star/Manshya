# Cards (Visa / Mastercard) and ATM: what Manshya needs before it can go live

This is a working checklist, not legal advice. Confirm every item with your advocate and the Bank of Zambia (BoZ).
Manshya does **not** hold a banking licence. Nothing below may be offered to the public as available until it is granted.

## 1. What the software already does
- Customers choose Visa or Mastercard when they request a debit card. The request is recorded and staff manage it in `/admin` (Cards).
- `src/lib/card-processor.ts` is the single place a card processor connects. It is off until `CARD_PROCESSOR` is set **and** an adapter is added. Until then staff enter the last 4 digits and expiry by hand from the partner's portal.
- The system never stores full card numbers, CVV or PINs and must not be changed to do so (PCI DSS).
- Cash codes let a customer take cash out with a one-time 8-digit code, paid by staff or an agent. The same code is what an ATM partner would accept later. Settings: `CASH_OUT_LIMIT_ZMW` (default 5000 per code), codes last 24 hours, only a keyed hash is stored.
- All money services stay locked until `BANKING_LIVE` is switched on after the licence.

## 2. Regulatory (Bank of Zambia)
- [ ] Banking licence under the Banks and Financial Services Act (application in progress).
- [ ] BoZ approval for the payment systems you will run (National Payment Systems Act): card issuing, ATM operation, mobile/agent cash services.
- [ ] Agent banking approval and agent due-diligence rules if third parties pay out cash.
- [ ] Anti-money-laundering programme: registered with the Financial Intelligence Centre, a Money Laundering Reporting Officer, KYC and transaction-monitoring procedures, suspicious-transaction reporting.
- [ ] Data-protection compliance (Data Protection Act, 2021): registration and a data-processing agreement with every processor.
- [ ] Consumer-protection terms, fee schedule and complaints procedure approved or filed as BoZ requires.

## 3. Card schemes and processing
You cannot issue Visa or Mastercard cards alone. Choose one route:
- **Sponsor / BIN-sponsorship bank:** a licensed bank that already belongs to the scheme issues cards under your brand. Fastest. Ask for their fees, minimum volumes and settlement times.
- **Direct scheme membership:** apply to Visa and to Mastercard as an issuer. Needs the licence, capital, and a processor.
Whichever route, also obtain:
- [ ] A card issuer-processor (card management, authorisation, 3-D Secure, tokenisation) with an API we can connect in `card-processor.ts`.
- [ ] Card production and delivery partner (or instant digital issuing).
- [ ] PCI DSS compliance evidence from you and each partner. Using the processor's hosted card display keeps card data out of this system.
- [ ] Chargeback and dispute procedures, and a fraud-monitoring service.
- [ ] A settlement account at BoZ or with your sponsor bank.
- [ ] Scheme logo and branding rules approved before any use of the Visa or Mastercard marks. Do not use those logos on the site until you are permitted.

## 4. ATM network
- **Use an existing shared network:** join a national or bank switch so Manshya cards work at existing ATMs. Ask your sponsor bank and the national switch operator about membership.
- **Own ATMs:** buy or lease machines, appoint a cash-in-transit and servicing company, and get a hardware security module (HSM) for PIN handling. Needs BoZ approval.
- [ ] PIN management through the processor (never in this app).
- [ ] Cardless ATM withdrawal: ask the ATM partner to accept our 8-digit cash codes. The app will need an authenticated endpoint for the ATM switch to verify and collect a code. This is not built because it depends on the partner's message format and security rules.
- [ ] ATM cash limits, fees and daily withdrawal caps.

## 5. Before switching anything on
1. Licence and payment-system approvals in hand.
2. Signed processor and sponsor contracts, test cards working in the partner's test environment.
3. Add the partner adapter, set `CARD_PROCESSOR`, test end to end with staff cards.
4. Security review of the integration and penetration test.
5. Update the terms and the website wording, then set `BANKING_LIVE=true`.
