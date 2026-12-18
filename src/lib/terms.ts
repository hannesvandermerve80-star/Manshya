/**
 * Manshya Terms and Conditions (Zambia).
 *
 * DRAFT FOR LEGAL REVIEW: this text was prepared as a working draft against the Zambian
 * statutes named below. It must be reviewed and approved by a Zambian advocate (and
 * checked against the Bank of Zambia's licensing conditions) before it is relied on.
 * Points that are drafting choices rather than statutory requirements are marked
 * "DRAFTING CHOICE" in comments so counsel can adjust them.
 *
 * Statutes referred to (confirm commencement status and current text with counsel):
 *  - Banking and Financial Services Act, 2017, and the Banking and Financial Services Act, 2026
 *    (Act No. 9 of 2026), which on its commencement replaces the 2017 Act
 *  - Zambia Deposit Insurance Corporation Act, 2026 (Act No. 11 of 2026), once in force
 *  - Data Protection Act, 2021 (Act No. 3 of 2021)
 *  - Electronic Communications and Transactions Act, 2021 (Act No. 4 of 2021)
 *  - Financial Intelligence Centre Act, 2010 (Act No. 46 of 2010), as amended
 *  - Prohibition and Prevention of Money Laundering Act, 2001 (Act No. 14 of 2001)
 *  - Cyber Security Act, 2025 and Cyber Crimes Act, 2025
 *  - Competition and Consumer Protection Act, 2010
 *
 * SOUTH AFRICA: the section "Customers in South Africa" is a separate DRAFT FOR LEGAL REVIEW by a
 * South African attorney, against: Banks Act, 1990; Financial Sector Regulation Act, 2017; Financial
 * Intelligence Centre Act, 2001; Protection of Personal Information Act, 2013; Electronic
 * Communications and Transactions Act, 2002; National Credit Act, 2005; Consumer Protection Act, 2008
 * (to the extent it applies to financial services); Currency and Exchanges Act, 1933 and the Exchange
 * Control Regulations. No South African banking licence has been granted: do not change the
 * regulatory-status clause until it has.
 */
export const termsMeta = { version: '1.2', updated: '5 December 2026' }

import { phonesText } from './market'
const PHONES = phonesText()

export type TermsSection = { title: string; clauses: string[] }

export const termsSummary = [
  'Manshya Bank is licensed by the Bank of Zambia. Accounts and products are subject to our approval of your application and to the product terms we give you.',
  'Your application records your interest. It does not open an account or oblige either of us until we approve it. The K 250 founding commitment fee paid by early customers is NON-REFUNDABLE and is not a deposit.',
  'We must verify who you are under Zambian anti-money-laundering law, and we may be unable to tell you why if we refuse or report something.',
  'We handle your personal data under the Data Protection Act, 2021, and you have rights over it.',
  'Zambian law governs these Terms, and you can complain to us first and then to the authorities.',
  'If you are a customer in South Africa, a separate section applies to you: South African banking services are subject to regulatory approval, and South African law governs your use of them.',
]

export const termsSections: TermsSection[] = [
  {
    title: 'Introduction and acceptance',
    clauses: [
      'These Terms and Conditions (“Terms”) govern your access to and use of the Manshya website, application portal and any services we make available through them (together, the “Services”) and the accounts and products we provide to you.',
      'By creating a login, submitting an application or continuing to use the Services, you agree to these Terms. If you do not agree, please do not use the Services.',
      'Product terms, fee schedules and pricing guides that we publish or give to you form part of these Terms. If they conflict with these Terms, the product terms apply to that product.',
      'In these Terms, a reference to a law includes that law as amended, re-enacted or replaced from time to time, and “including” means “including without limitation”.',
    ],
  },
  {
    title: 'Who we are',
    clauses: [
      'Manshya Bank Ltd (“Manshya”, “we”, “us”, “our”) is a division of VINK Group Pty Ltd, registration number 2018/079316/07.',
      `Our registered office is iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia. You can reach us on ${PHONES} or through the Contact page on our website.`,
    ],
  },
  {
    title: 'Our regulatory status',
    clauses: [
      `Manshya Bank is licensed by the Bank of Zambia to carry on banking business under Zambian banking law. You can ask us for our licence details by calling ${PHONES}.`,
      'Submitting an application records your interest. It does not open a bank account until we approve it, and it does not oblige us to provide any product or you to take one.',
            'Descriptions of products on our website show what we intend to offer. They are subject to regulatory requirements and to our approval of your application. Some features described may not yet be available.',
    ],
  },
  {
    title: 'Founding commitment fee (paid before launch)',
    clauses: [
      'Before launch, customers whose applications were approved could pay a one-off founding commitment fee of K 250 (the “Fee”). Paying it was optional, and it is no longer offered to new customers. Its purpose was to reserve your place.',
      'THE FEE IS NON-REFUNDABLE. We will not return it if you change your mind, if you never use the account, or if our licence, launch or banking system is delayed or does not proceed. [DRAFTING CHOICE: counsel to confirm that a non-refundable fee of this kind is lawful and fair under the Competition and Consumer Protection Act, 2010, and whether any refund should apply if a licence is finally refused.]',
      'The Fee is not a deposit. It is a fee for reserving your place. It is not added to your account balance, it earns no interest, it is not covered by deposit insurance, and it cannot be withdrawn, transferred or spent. Your account balance will show K 0.00. Your dashboard shows the Fee as “paid, non-refundable” so that you can see that we received it.',
      'Paying the Fee does not make an account active. You can make transactions only once your account is active and money services are switched on for it.',
      'We will record your acceptance of this clause, the version of these Terms and the time before we confirm any payment. We will not record a Fee unless you have accepted it. Each account carries one Fee. We will confirm to you when we receive it.',
      'We will not use the Fee to give you any product, interest or rate. We will tell you how to activate your account, which will require the opening deposit described in the product terms. The Fee does not count towards it. [DRAFTING CHOICE]',
      'If we pay you a refund in error, or you pay more than the Fee, we will return the excess.',
    ],
  },
  {
    title: 'Eligibility and your login',
    clauses: [
      'You must be at least 18 years old and able to enter into a binding contract under Zambian law. If you apply for a business, you must have authority to bind that business.',
      'The information you give us must be true, complete and up to date. Please tell us promptly if it changes.',
      `Keep your login details secret. You are responsible for activity under your login unless it results from our failure to protect your information. Tell us immediately on ${PHONES} if you suspect that someone else has used your login.`,
      'Apply only for yourself or for a business you are authorised to represent.',
    ],
  },
  {
    title: 'Applications and documents',
    clauses: [
      'We may ask for proof of identity and address, information about your income and the source of your funds, and, for businesses, company and ownership documents.',
      'Documents you upload are used to assess your application, to verify your identity and to meet our legal obligations. You may upload PDF, JPG or PNG files of up to 5 MB each.',
      'We may approve or decline an application, or ask for more information. We will act reasonably and in line with the law. We may be unable to give reasons where the law prevents us.',
      'Your application reference identifies your application only. It is not a bank account number.',
      'Approval of any product depends on our licensing status, our risk and affordability assessment, and the compliance checks described in clause 6.',
    ],
  },
  {
    title: 'Identification and financial crime compliance',
    clauses: [
      'We must comply with the Financial Intelligence Centre Act, 2010 (as amended), the Prohibition and Prevention of Money Laundering Act, 2001 and related laws, regulations and directives. This includes identifying and verifying our customers and, where relevant, their beneficial owners, and identifying politically exposed persons.',
      'You agree to give us the information and documents we reasonably request, and you agree that we may verify them with official and other sources as the law permits.',
      'We may delay, refuse, suspend, restrict or close an application, service or account, and may refuse or reverse a payment where the law permits, if we need to do so to comply with a law, court order, sanction or regulatory direction, or if we reasonably suspect unlawful activity.',
      'The law may require us to report suspicious activity to the Financial Intelligence Centre and other authorities without telling you. We may be prohibited from telling you that we have done so or why we have acted.',
      'You must not use the Services for any unlawful purpose, including money laundering, the financing of terrorism, fraud or evading sanctions.',
    ],
  },
  {
    title: 'Acceptable use of the Services',
    clauses: [
      'You must not interfere with the Services or try to gain unauthorised access to them, introduce malicious code, copy or scrape the Services by automated means, impersonate another person, or abuse our staff.',
      'Unauthorised access to systems, online fraud and similar conduct may be offences under the Cyber Crimes Act, 2025 and other laws. We may report them to the authorities.',
      'We may suspend or restrict your access if we reasonably believe you have breached these Terms or that your login or our systems are at risk.',
    ],
  },
  {
    title: 'Electronic communications and signatures',
    clauses: [
      'In line with the Electronic Communications and Transactions Act, 2021, you agree that we and you may enter into agreements, give notices and give instructions, consents and signatures electronically, and that these have legal effect as the Act allows.',
      'We may give you notices by email, text message, the contact details you gave us, or a message in the portal. A notice we send electronically is treated as received when we send it, unless we receive a message that it failed to deliver. A notice we post is treated as received seven days after posting. [DRAFTING CHOICE]',
      'Please keep your contact details up to date. We are not responsible if you do not receive a notice because the details you gave us were out of date.',
      'Where the law requires a document to be on paper or signed by hand, we will tell you.',
    ],
  },
  {
    title: 'Cards and trademarks',
    clauses: [
      'Visa and Mastercard debit cards for Manshya account holders.',
      'Visa and Mastercard are trademarks of their owners.',
    ],
  },
  {
    title: 'Accounts and services',
    clauses: [
      'Once we have approved your application, your account and each product will also be governed by the product terms we give you. Accounts are held in Zambian kwacha (ZMW) unless we agree otherwise.',
      'We act on instructions given through our approved channels and verified under our security procedures. We may refuse an instruction that is unclear, unlawful or not properly authorised. Cut-off times for payments will be published.',
      'Please check your statements and notifications promptly and tell us about errors or unauthorised transactions as soon as you can. Nothing in this clause limits your rights under the law.',
      'We will correct our own errors. If we credit an amount to you in error, you must repay it and we may reverse it.',
      'Accounts with no customer-initiated activity for the period stated in the product terms may be treated as dormant. Unclaimed balances will be dealt with as Zambian law requires.',
      'Where the law and the product terms allow, we may set off amounts you owe us against money we hold for you, after giving you notice where the law requires it.',
      'You may close an account by giving us notice. We may close an account on reasonable notice, or immediately where the law, a financial crime risk or a serious breach requires it. Joint account holders are jointly and severally liable unless we agree otherwise in writing.',
    ],
  },
  {
    title: 'Fees, interest and charges',
    clauses: [
      'Our charges and how we show them to you are set out on our Fees and rates page. Fees, interest rates and charges are shown to you before you commit.',
      'We will not introduce or increase a consumer charge without any approval or notice that the law or the Bank of Zambia requires. Where the law sets no period, we will give you at least 30 days’ notice. [DRAFTING CHOICE]',
      'You are responsible for taxes and duties that apply to your account or transactions. We will deduct or collect them where the law requires.',
      'The way interest is calculated and paid will be set out in the product terms.',
    ],
  },
  {
    title: 'Credit products',
    clauses: [
      'All credit is subject to approval, an assessment of your ability to repay, and our credit policy. Before you accept an offer we will show you the interest rate, fees, the total amount payable and the repayment schedule.',
      'We may obtain information about you from, and share information about your credit with, licensed credit reference agencies as the law permits, and with your consent where the law requires it.',
      'When we collect a debt we will not harass or abuse you or use deceptive or misleading practices.',
      'You may repay early. Any early-repayment terms will be stated in your credit agreement.',
      'If you are struggling to repay, please contact us early so that we can discuss the options with you. We cannot promise any particular outcome.',
    ],
  },
  {
    title: 'Security, cards and digital channels',
    clauses: [
      'Never share your PIN, password or one-time codes with anyone. We will never ask for your password or PIN by phone, email or message.',
      `Tell us immediately on ${PHONES} if a card, device or credential is lost, stolen or compromised. We will block it as soon as reasonably practicable after you tell us.`,
      'You are not liable for transactions made after you have told us about the loss or compromise. Before then, you are liable only if you acted fraudulently or with gross negligence, or failed to follow these security duties, subject to the law and the product terms. [DRAFTING CHOICE]',
      'We may apply security measures such as identity checks, device checks and limits to protect you and us.',
    ],
  },
  {
    title: 'Your information and privacy',
    clauses: [
      'We are a data controller under the Data Protection Act, 2021. We process your personal data to assess and manage your application and relationship with us, to meet our legal obligations, to prevent fraud and financial crime, and to run and improve our services. We rely on the lawful grounds the Act provides, including your consent, performance of a contract, compliance with a legal obligation and our legitimate interests.',
      'Under the Act you have rights over your personal data, including to be told how we use it, to access it, to have it corrected, to object to certain uses and, where the Act allows, to have it erased. To use these rights, contact us. You may also complain to the Data Protection Commissioner.',
      'We keep your personal data secure and only for as long as we need it, including for any period the law requires us to keep records.',
      'We may share your information with service providers working for us under contract, with regulators and authorities such as the Bank of Zambia, the Financial Intelligence Centre, the Zambia Revenue Authority and the courts, with credit reference agencies, and with other companies in our group, in each case only as the law permits. We will transfer personal data outside Zambia only as the Act allows.',
      'We keep information about your affairs confidential. We disclose it only where you agree, where the law requires or permits it, or where it is otherwise lawful to do so.',
      'We use two essential cookies, to keep you signed in and to recognise your device, and no advertising or tracking cookies. We will ask for your consent before using any optional cookie. See our Cookie Notice at /cookies and our Privacy Notice at /privacy, which also explains how we handle your personal data in more detail.',
    ],
  },
  {
    title: 'Deposit protection',
    clauses: [
      'Deposit protection applies only as provided by Zambian law, up to the coverage limit that law sets. Ask us, before you open an account, for the current position, the limit and what is covered.',
      'The founding commitment fee is not a deposit and is not protected.',
    ],
  },
  {
    title: 'Intellectual property',
    clauses: [
      'The content of the Services, including our name, logo, designs and text, belongs to us, our group or our licensors. You may view and print it for your own personal use. You may not copy, adapt or use it commercially without our written consent.',
    ],
  },
  {
    title: 'Availability, accuracy and our responsibility',
    clauses: [
      'We aim to keep the Services available, but we cannot promise they will be uninterrupted or error-free. We may suspend them for maintenance or security.',
      'Information on the Services is general. It is not financial, legal or tax advice. Calculators and illustrations are estimates only and are not offers.',
      'Nothing in these Terms excludes or limits any liability that cannot be excluded or limited under Zambian law, including liability for fraud, or any right you have under the Competition and Consumer Protection Act, 2010.',
      'Subject to the previous clause, we are not liable for indirect or consequential loss, for loss of profit, for loss caused by events beyond our reasonable control, or for loss caused by your breach of these Terms.',
      'The Services may link to other websites. We are not responsible for their content.',
    ],
  },
  {
    title: 'Suspension and ending',
    clauses: [
      'You may stop using the Services at any time and ask us to close your login, subject to any records we must keep by law.',
      'We may suspend or end your access on reasonable notice, or immediately where the law, a risk to security or your breach of these Terms requires it.',
      'Clauses that by their nature should continue after these Terms end will continue.',
    ],
  },
  {
    title: 'Changes to the Services and these Terms',
    clauses: [
      'We may change these Terms to reflect changes in the law, regulatory requirements, our products or our security, or to make them clearer. We will publish the new version on our website with its date.',
      'If a change is to your disadvantage, we will tell you at least 30 days before it takes effect unless the law or a regulator requires it sooner. You may close your account before the change takes effect without penalty, subject to amounts you owe us. [DRAFTING CHOICE]',
      'If you keep using the Services after a change takes effect, you accept the change.',
    ],
  },
  {
    title: 'Complaints',
    clauses: [
      `If you are unhappy with our Services, please tell us first. Call ${PHONES}, use the Contact page and choose “Complaint” as the topic, or write to our registered office.`,
      'We will acknowledge your complaint, look into it fairly and reply in writing, and explain how you can take it further if you are still not satisfied.',
      'If we do not resolve your complaint, you may take it to the Bank of Zambia, which supervises banks, to the Competition and Consumer Protection Commission, to the Data Protection Commissioner for personal data matters, or to the courts of Zambia.',
    ],
  },
  {
    title: 'Events beyond our control',
    clauses: [
      'We are not in breach of these Terms if we are delayed or prevented from performing because of an event beyond our reasonable control, such as a power or network failure, natural disaster, strike, or act of government, as long as we take reasonable steps to limit the effect.',
    ],
  },
  {
    title: 'General',
    clauses: [
      'These Terms, the product terms and any privacy notice we publish are the whole agreement between us about the Services.',
      'If any part of these Terms is found to be unenforceable, the rest continues to apply. If we do not enforce a right straight away, we do not give it up.',
      'You may not transfer your rights under these Terms without our written consent. We may transfer ours to another company in our group or to a successor, as the law permits and with notice to you.',
      'These Terms are written in English, and we will communicate with you in English.',
    ],
  },
  {
    title: 'Governing law and jurisdiction',
    clauses: [
      'These Terms, and any dispute arising out of or in connection with them or the Services, are governed by the laws of the Republic of Zambia.',
      'Subject to clause 19 and any rights you have that cannot be excluded, the courts of the Republic of Zambia have jurisdiction over any dispute. We are willing to consider mediation before either of us goes to court.',
    ],
  },
  {
    title: 'Customers in South Africa (draft for legal review)',
    clauses: [
      'This section applies if you live in South Africa or hold a rand (ZAR) account. Where it differs from the rest of these Terms, this section applies to you.',
      'Regulatory status: South African banking services are subject to regulatory approval. Manshya is not registered as a bank under the Banks Act, 1990. Until the approvals needed are granted, we may limit or decline South African applications and services, and we will tell you before any change that affects you.',
      'Deposit protection: rand balances are covered by the Corporation for Deposit Insurance only if they are held with a bank that is a member of it. Manshya is not a member, so rand balances are not covered by it today.',
      'Identification: we verify who you are and keep records as the Financial Intelligence Centre Act, 2001 requires, and we may be unable to tell you why if we refuse or report something.',
      'Your personal information: we process it under the Protection of Personal Information Act, 2013 as set out in our Privacy Notice, including the section for customers in South Africa.',
      'Electronic communications: you agree that we may communicate with you and conclude agreements electronically, as the Electronic Communications and Transactions Act, 2002 allows.',
      'Credit: loans are not offered to customers in South Africa today. Any future credit agreement will follow the National Credit Act, 2005, including its pre-agreement disclosures and affordability assessment.',
      'Currency exchange: conversions between rand and kwacha follow the Exchange Control Regulations and are reported as they require.',
      'Complaints: tell us first, using the Contact page. If you are not satisfied with our answer, you may refer the complaint to the National Financial Ombud Scheme South Africa or to the Financial Sector Conduct Authority, as they allow.',
      'Governing law: for customers in South Africa, the laws of the Republic of South Africa govern these Terms and the courts of South Africa have jurisdiction, without taking away any protection you have that cannot be excluded. DRAFTING CHOICE for counsel to confirm.',
    ],
  },
  {
    title: 'Contact us',
    clauses: [
      `Manshya Bank Ltd, a division of VINK Group Pty Ltd, iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia. Telephone: ${PHONES}.`,
    ],
  },
]

/** Plain text of the full Terms, used for the downloadable copy and for review. */
export function termsAsText(): string {
  const out: string[] = [`MANSHYA TERMS AND CONDITIONS · Version ${termsMeta.version} · Last updated ${termsMeta.updated}`, '']
  termsSections.forEach((section, i) => {
    out.push(`${i + 1}. ${section.title.toUpperCase()}`)
    section.clauses.forEach((clause, j) => out.push(`${i + 1}.${j + 1} ${clause}`))
    out.push('')
  })
  return out.join('\n')
}
