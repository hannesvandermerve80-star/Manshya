/**
 * Privacy Notice, Cookie Notice, Responsible AI, Modern Slavery Statement and Whistleblowing Policy for Manshya.
 *
 * DRAFT FOR LEGAL REVIEW: prepared against the Data Protection Act, 2021 (Act No. 3 of 2021)
 * and the Electronic Communications and Transactions Act, 2021 (Act No. 4 of 2021). Have a
 * Zambian advocate review it, and confirm your registration status with the Office of the
 * Data Protection Commissioner, before relying on it. The statements about what the site
 * stores and where it is hosted describe the software as built; update them if that changes.
 *
 * SOUTH AFRICAN SECTIONS: DRAFT FOR LEGAL REVIEW. The sections headed "Customers in South Africa"
 * were drafted against POPIA (Act 4 of 2013), PAIA (Act 2 of 2000), the Protected Disclosures Act
 * (Act 26 of 2000) and the Prevention and Combating of Trafficking in Persons Act (Act 7 of 2013).
 * A South African attorney must review them, and the information officer must be registered with
 * the Information Regulator, before they are relied on.
 */
import { phonesText } from './market'
const PHONES = phonesText()

export type LegalSection = { title: string; clauses: string[] }
export type LegalDoc = {
  slug: string
  title: string
  eyebrow: string
  intro: string
  version: string
  updated: string
  summaryTitle: string
  summary: string[]
  sections: LegalSection[]
}

const version = '1.0'
const updated = '29 November 2026'

export const privacyDoc: LegalDoc = {
  slug: 'privacy', title: 'Privacy Notice', eyebrow: 'MANSHYA LEGAL', version, updated,
  intro: 'How Manshya collects, uses, shares and protects your personal data, and the rights you have under the Data Protection Act, 2021 of Zambia and, for customers in South Africa, the Protection of Personal Information Act, 2013 (POPIA).',
  summaryTitle: 'The short version',
  summary: [
    'We collect only what we need to handle your application or enquiry, verify who you are and meet the law.',
    'We never sell your personal data.',
    'Your application and uploaded documents are visible only to you and to authorised Manshya staff.',
    'You can ask to see, correct or delete your data, and you can complain to the Data Protection Commissioner (Zambia) or the Information Regulator (South Africa).',
  ],
  sections: [
    { title: 'Who is responsible for your data', clauses: [
      'Manshya Bank Ltd, a division of VINK Group Pty Ltd (registration number 2018/079316/07), is the data controller for the personal data described in this notice.',
      `Our address is iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia. You can call us on ${PHONES} or use the Contact page and choose “General enquiry”, mentioning that your message is about privacy.`,
    ] },
    { title: 'What we collect', clauses: [
      'Account details: your name, email address and a password. We store passwords only in protected (hashed) form, so we cannot read them.',
      'Application details: your full name, phone number, date of birth, nationality, type and number of your identity document (NRC or passport), address, city and province, employment, source of funds, monthly income, whether you are a politically exposed person, the account type you want and your consent choices.',
      'Documents: the files you upload to support your application, such as proof of identity and proof of address, and their type and size.',
      'Enquiries: your name, email address, topic and message when you contact us.',
      'Technical data: our servers process your IP address and basic request information to deliver the site and keep it secure. We use two essential cookies: one keeps you signed in, and one recognises your device so that payments from a new device can be held until you confirm them. See our Cookie Notice.',
      'We do not collect biometric data, and we do not use advertising or tracking technologies on this site.',
    ] },
    { title: 'Why we use your data, and our lawful basis', clauses: [
      'To handle your application and enquiries, and to take steps at your request before we enter an agreement with you. Basis: contract and your request.',
      'To verify your identity, assess risk and meet our duties under laws on financial crime, including the Financial Intelligence Centre Act, 2010 and the Prohibition and Prevention of Money Laundering Act, 2001. Basis: legal obligation.',
      'To keep the site and your information secure, to prevent fraud and to protect our rights. Basis: our legitimate interests, which we balance against your rights.',
      'To tell you about your application. We will send you marketing only if you agree, and you can withdraw that agreement at any time. Basis: consent.',
      'Where we rely on your consent, you can withdraw it. Withdrawing does not affect what we did before, and it may mean we cannot continue with your application.',
    ] },
    { title: 'Who can see your data', clauses: [
      'You can see your own application and documents when you are signed in.',
      'Authorised Manshya staff can see applications and documents when they need to in order to review them. Access is limited by role, and the documents are not publicly accessible.',
      'We use service providers, for example to host the site, and they may process your data only on our instructions and under contract.',
      'If you apply for an account through WhatsApp, your messages, details and photos pass through WhatsApp, which is operated by Meta and has its own terms and privacy notice. We use the same information as for an online application. You can apply on our website instead, and reply STOP in the chat at any time.',
      'We may disclose data to regulators and authorities when the law requires or permits it, such as the Bank of Zambia, the Financial Intelligence Centre, law enforcement, the Zambia Revenue Authority and the courts, and to credit reference agencies where the law permits.',
      'We do not sell your personal data.',
    ] },
    { title: 'Where your data is kept', clauses: [
      'We host the site and its database with Railway, a cloud provider whose servers are located in the United States. This means your personal data is transferred and stored outside Zambia.',
      'The Data Protection Act, 2021 restricts transfers of personal data outside Zambia. We rely on the grounds the Act allows, including appropriate safeguards and your consent where required. By submitting an application you consent to this transfer, which we need to provide the service.',
      'We will tell you if we move the hosting, and we will review this notice when we do.',
    ] },
    { title: 'How long we keep your data', clauses: [
      'We keep your data for as long as we need it for the purposes above, and for any longer period that a law requires us to keep records, for example financial crime and tax record-keeping rules.',
      'If your application is not completed or is declined, we keep your data only as long as we need it to handle the application, to answer questions or disputes, and to meet the law. Then we delete it or make it anonymous.',
      'Enquiries are kept for as long as needed to deal with them and any follow-up.',
    ] },
    { title: 'How we protect your data', clauses: [
      'We use access controls, restricted staff roles, encrypted connections (HTTPS), hashed passwords, limits on login attempts and checks on the files you upload.',
      'No system is perfectly secure. If a breach affects your personal data, we will take steps to contain it and will notify the Data Protection Commissioner and affected people as the Act requires.',
      'Please keep your password secret and tell us at once if you think someone else has used your login.',
    ] },
    { title: 'Your rights', clauses: [
      'Under the Data Protection Act, 2021 you can ask us whether we hold your personal data and for a copy of it; ask us to correct data that is wrong or incomplete; object to or ask us to restrict some uses; ask us to delete data we no longer need or are not allowed to keep; and withdraw consent that you gave.',
      `To use a right, call ${PHONES} or use the Contact page. We may need to confirm who you are first. We will reply within the time the law allows.`,
      'Some rights are limited where the law requires us to keep or report information. For example, we cannot delete records we must keep for financial crime rules, and we may not be able to tell you about a report to the authorities.',
      'You can also complain to the Data Protection Commissioner, or go to court.',
    ] },
    { title: 'Children', clauses: [
      'Our services are for people aged 18 and over. We do not knowingly collect data from children. If you think a child has given us data, please contact us and we will delete it.',
    ] },
    { title: 'Customers in South Africa (draft for legal review)', clauses: [
      'If you are in South Africa or open a rand account, the Protection of Personal Information Act, 2013 (POPIA) also applies. Manshya is the responsible party for your personal information. Our information officer can be reached through the Contact page by choosing “General enquiry” and mentioning POPIA.',
      'We process your personal information only for the purposes in this notice, on the grounds POPIA allows: to conclude and perform our agreement with you, to comply with the law (including the Financial Intelligence Centre Act, 2001), to protect your legitimate interests and ours, or with your consent.',
      'Our systems are hosted outside South Africa (see “Where your data is kept”). Under section 72 of POPIA we transfer personal information outside South Africa only where the recipient is bound by law, binding corporate rules or an agreement that gives protection substantially similar to POPIA, or where another ground in section 72 applies.',
      'You can ask whether we hold personal information about you and for a copy of it, ask us to correct or delete it, and object to processing, as POPIA allows. You can request records under the Promotion of Access to Information Act, 2000 (PAIA); our PAIA manual will be published on this site.',
      'If there are reasonable grounds to believe your personal information has been accessed by an unauthorised person, we will notify you and the Information Regulator as POPIA requires.',
      'You can complain to the Information Regulator (South Africa) if you are not satisfied with how we handle your personal information.',
    ] },
    { title: 'Automated decisions', clauses: [
      'We do not currently make decisions about your application by automated means alone. A person reviews every application. If that changes, we will tell you and explain how you can ask for a person to review the decision. See our Responsible AI statement.',
    ] },
    { title: 'Changes to this notice', clauses: [
      'We will update this notice when our practices or the law change, and publish the new version here with its date. If a change significantly affects how we use your data, we will tell you.',
    ] },
  ],
}

export const cookiesDoc: LegalDoc = {
  slug: 'cookies', title: 'Cookie Notice', eyebrow: 'MANSHYA LEGAL', version, updated,
  intro: 'What cookies and similar technologies the Manshya website uses, and the choices you have.',
  summaryTitle: 'The short version',
  summary: [
    'We use two essential cookies, and only when you sign in.',
    'We do not use advertising, tracking or analytics cookies.',
    'You can clear cookies in your browser at any time. If you do, you will be signed out.',
  ],
  sections: [
    { title: 'What a cookie is', clauses: [
      'A cookie is a small text file that a website saves in your browser. Websites use cookies to remember you from one page to the next, for example to keep you signed in.',
    ] },
    { title: 'The cookies we use', clauses: [
      'Name: app-session. Purpose: keeps you signed in to your Manshya portal while you use it. It is set when you sign in or register and is removed when you sign out. It expires automatically after 2 hours.',
      'This cookie is strictly necessary. It is marked HttpOnly, so scripts on the page cannot read it, and Secure on our live site, so it travels only over encrypted connections. It is not used to track you or to show you advertising.',
      'Name: manshya-device. Purpose: recognises this browser as one of your devices, so that a payment or a security change from a browser you have not used before can be held until you confirm it. It is set when you sign in or register, holds a random number only (we store a scrambled form of it, never the number itself), and expires after 2 years unless you remove the device in Security settings or clear your cookies. It is marked HttpOnly and, on our live site, Secure.',
      'Because both cookies are strictly necessary to provide the service you asked for and to protect your account, they do not need your consent. This applies under the Electronic Communications and Transactions Act, 2021 (Zambia) and POPIA (South Africa).',
    ] },
    { title: 'What we do not use', clauses: [
      'We do not use advertising cookies, social media tracking pixels, or analytics cookies on this site.',
      'Your browser may store a small amount of data for convenience, such as whether you dismissed the cookie banner. Our site does not use it to identify you.',
      'If we later add analytics or any other optional cookie, we will update this notice and ask for your consent before the cookie is set.',
    ] },
    { title: 'Managing cookies', clauses: [
      'You can block or delete cookies in your browser settings. If you block the app-session cookie, you will not be able to sign in. If you clear the manshya-device cookie, the next sign-in from this browser is treated as a new device.',
      `For questions about cookies or your data, call ${PHONES} or use the Contact page. Our Privacy Notice explains how we handle your personal data.`,
    ] },
  ],
}

export const responsibleAiDoc: LegalDoc = {
  slug: 'responsible-ai', title: 'Responsible AI', eyebrow: 'MANSHYA PRINCIPLES', version, updated,
  intro: 'How we will use artificial intelligence in banking, and the limits we set for ourselves.',
  summaryTitle: 'Where we stand today',
  summary: [
    'We do not currently use AI to decide on your application. A person reviews every application.',
    'If we introduce AI features, they will follow the commitments on this page.',
    'You will be told when you are dealing with AI, and you can ask for a person.',
  ],
  sections: [
    { title: 'Our current position', clauses: [
      'Manshya’s website and application portal do not currently use AI to make or recommend decisions about you. People review applications and answer enquiries.',
      'Some of the products described on our website, such as an assistant that helps you understand your spending, are plans for the future. They are not available today, and we will not launch them until we are licensed and have followed these commitments.',
    ] },
    { title: 'Our commitments', clauses: [
      'People stay in charge. AI will assist our staff and customers. It will not be the only basis for a decision that significantly affects you, such as refusing an account or a loan. A person will review those decisions.',
      'We will be open. You will be told when you are dealing with AI rather than a person, and AI-generated content will be labelled.',
      'We will explain. If AI contributes to a material decision about you, we will tell you in plain words what the main reasons were and how you can ask for a review.',
      'We will protect your data. We will not sell your personal data and we will not use your data to train models for other organisations. We will use only the data we need, and will tell you in our Privacy Notice how it is used.',
      'We will test for fairness. Before we use a model that affects customers, we will test it for unfair bias, for example against people of a particular sex, language, region or age, and we will monitor it afterwards.',
      'We will keep it safe. We will test AI features for errors and abuse, restrict what they can do, and require your approval before an AI feature moves money or changes your account.',
      'You choose. Optional AI features will be switched off until you turn them on, and you can turn them off again.',
    ] },
    { title: 'The law that applies', clauses: [
      'Our use of personal data in any AI feature is governed by the Data Protection Act, 2021, including its rules on automated decision-making and on transfers of data outside Zambia, and by the Electronic Communications and Transactions Act, 2021. We will also follow guidance from the Bank of Zambia and other regulators.',
      'For customers in South Africa (draft for legal review): POPIA also applies, including section 71, which limits decisions based solely on automated processing that have legal or similarly significant effects, and section 72 on transfers outside South Africa. We will also follow guidance from the Prudential Authority and the Financial Sector Conduct Authority.',
    ] },
    { title: 'Questions and concerns', clauses: [
      `If you think an AI feature has treated you unfairly or made a mistake, tell us. Call ${PHONES} or use the Contact page. A person will look into it. You may also complain to the Bank of Zambia or the Data Protection Commissioner.`,
    ] },
  ],
}

export const modernSlaveryDoc: LegalDoc = {
  slug: 'modern-slavery-statement', title: 'Modern Slavery and Human Trafficking Statement', eyebrow: 'MANSHYA PRINCIPLES', version, updated,
  intro: 'Our commitment to preventing slavery, forced labour, child labour and human trafficking in our business, our supply chain and the financial services we provide.',
  summaryTitle: 'Our position in brief',
  summary: [
    'We have zero tolerance for slavery, servitude, forced or compulsory labour, child labour and human trafficking in any form.',
    'Manshya is a bank licensed by the Bank of Zambia. This statement describes the controls we have in place and the ones we are still building, and we will not describe anything as done until it is.',
    'We will use our position as a bank to detect and report the financial flows that fund trafficking, and we will protect anyone who raises a concern.',
  ],
  sections: [
    { title: 'Who we are and scope of this statement', clauses: [
      'Manshya is a division of VINK Group Pty Ltd, with its office at iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia. Manshya Bank is licensed by the Bank of Zambia.',
      'This statement covers Manshya and the people who work for us, our suppliers and contractors, and our customers’ accounts to the extent that they are used to move the proceeds of exploitation. It is published voluntarily. We are guided by the standard of the United Kingdom Modern Slavery Act, 2015 (section 54) and the Australian Modern Slavery Act, 2018, although we are not currently required to publish under either.',
      'It will be reviewed and approved by our board, and re-published at least once a year once we are operating.',
    ] },
    { title: 'The standards we follow', clauses: [
      'Zambian law: Article 14 of the Constitution of Zambia (protection from slavery and forced labour), the Anti-Human Trafficking Act, 2008, the Employment Code Act, 2019 (including its rules on child labour, forced labour and discrimination), the Financial Intelligence Centre Act, 2010 and the Prohibition and Prevention of Money Laundering Act, 2001.',
      'International standards: the International Labour Organization (ILO) core conventions, including Forced Labour (No. 29) and its 2014 Protocol, Abolition of Forced Labour (No. 105), Minimum Age (No. 138), Worst Forms of Child Labour (No. 182), Freedom of Association (No. 87), Right to Organise and Collective Bargaining (No. 98), Equal Remuneration (No. 100) and Discrimination (No. 111).',
      'Also: the Universal Declaration of Human Rights, the UN Protocol to Prevent, Suppress and Punish Trafficking in Persons (the Palermo Protocol), the UN Guiding Principles on Business and Human Rights, and the OECD Due Diligence Guidance for Responsible Business Conduct.',
      'South African law (draft for legal review): section 13 of the Constitution of the Republic of South Africa (no slavery, servitude or forced labour), the Prevention and Combating of Trafficking in Persons Act, 2013, the Basic Conditions of Employment Act, 1997 (including its prohibition of child labour and forced labour) and the Employment Equity Act, 1998.',
    ] },
    { title: 'Our business and where the risks are', clauses: [
      'Our own workforce. We will employ people in Zambia on written contracts under the Employment Code Act. Direct risk is low, but we recognise that recruitment agencies, outsourced services and overseas or migrant workers can carry higher risk.',
      'Our supply chain. The suppliers a bank typically relies on are cleaning, security, catering, construction and fit-out, printing, card manufacture, technology and call-centre services. We treat cleaning, security, construction, catering and outsourced labour as higher risk. We have not yet appointed most of these suppliers, so we can apply these controls from the first contract.',
      'Our products. Financial services can be misused to launder the money earned from trafficking, to pay recruiters or traffickers, or to hold victims’ earnings. Common warning signs include one person controlling several accounts or cards, accounts opened for people who do not seem to know about them, wages paid and withdrawn straight away by a third party, and unusual payments for travel and accommodation.',
    ] },
    { title: 'Our policies', clauses: [
      'We will adopt and keep under review: this statement; a Supplier Code of Conduct; a Recruitment and Employment Policy; an Anti-Money-Laundering and Counter-Terrorist-Financing Policy; and a Whistleblowing Policy (published on this website).',
      'Our Recruitment and Employment Policy prohibits charging recruitment fees to workers, keeping workers’ identity documents, deducting wages as a penalty or to create debt, and employing anyone under the legal minimum age. Every worker must be free to leave and to end their employment on notice.',
      'Our board holds overall responsibility. A named senior officer will be accountable for carrying these commitments out, and we will report to the board at least once a year.',
    ] },
    { title: 'Due diligence on suppliers', clauses: [
      'Before we sign a contract we will check who the supplier is, where it works and who owns it, and we will ask about its employment practices. Higher-risk suppliers will complete a short questionnaire and, where appropriate, we will ask for evidence such as payroll and registration with the National Pension Scheme Authority.',
      'Our standard contract terms will require suppliers to comply with the law and with our Supplier Code of Conduct, to pass the same requirements on to their own suppliers, to tell us promptly of any concern, to allow us to check compliance, and will give us the right to end the contract if they do not meet them.',
      'Where we find a problem we will first work with the supplier to put it right, with a deadline. We will end the relationship if it is not corrected, or if the problem is serious. Where a victim is identified, the victim’s safety and wellbeing come before our commercial interests.',
    ] },
    { title: 'Our role as a bank: financial crime and trafficking', clauses: [
      'We will carry out customer due diligence on every customer before opening an account. Our account opening already requires verified identity documents, a selfie, and checked email and mobile number, and staff review every application.',
      'We will monitor accounts for suspicious activity, including the warning signs listed above. Our system already flags unusually large amounts and bursts of transfers for staff review, and staff can restrict an account while it is investigated.',
      'Where we suspect that an account is being used for trafficking or the laundering of its proceeds, we will report it to the Financial Intelligence Centre and, where required, to law enforcement. We may not be able to tell the customer that we have done so, because the law prohibits “tipping off”.',
      'We will not provide financial services where we cannot satisfy ourselves about the source of funds, and we will give staff guidance on recognising and escalating the signs of trafficking.',
    ] },
    { title: 'Training and culture', clauses: [
      'Everyone who joins Manshya will receive an introduction to this statement. Staff who open accounts, review applications, monitor transactions, buy goods and services, or recruit will receive deeper training on the signs of modern slavery and how to escalate a concern, repeated at least yearly.',
      'We want people to speak up. No one will be penalised for raising a good-faith concern, even if it turns out to be mistaken. See our Whistleblowing Policy.',
    ] },
    { title: 'How we will measure progress', clauses: [
      'We will track and report on measures such as: the share of higher-risk suppliers that have completed due diligence; the share of staff trained; the number of concerns raised and how they were resolved; and the number of suspicious activity reports made, without disclosing anything that the law requires us to keep confidential.',
      'Because we have not yet opened for business, we have no results to report. We will publish them in the first annual update after we start operating, including the things that did not go to plan.',
    ] },
    { title: 'Reporting a concern', clauses: [
      `If you believe that Manshya, one of our suppliers or someone using our services is involved in slavery, forced or child labour or trafficking, tell us. Call ${PHONES}, use the Contact page, or write to the Compliance Officer at our office address. You can do this anonymously, and we will protect you. See the Whistleblowing Policy for how we handle reports.`,
      'If someone is in immediate danger, call the Zambia Police Service. You may also report trafficking to the Anti-Human Trafficking Secretariat of the Ministry of Home Affairs, or the Zambia Police Service Victim Support Unit.',
    ] },
    { title: 'Approval', clauses: [
      'This statement was approved by the management of Manshya, a division of VINK Group Pty Ltd, on the date shown on this page. It has not yet been through independent legal review. It will be reviewed by the board and re-published at least once a year.',
    ] },
  ],
}

export const whistleblowingDoc: LegalDoc = {
  slug: 'whistleblowing', title: 'Whistleblowing Policy', eyebrow: 'MANSHYA GOVERNANCE', version, updated,
  intro: 'How to raise a serious concern about wrongdoing at or involving Manshya, and how we protect you when you do.',
  summaryTitle: 'The short version',
  summary: [
    'Anyone can raise a concern: employees, contractors, suppliers, customers and members of the public.',
    'You can report openly, confidentially or anonymously, by phone or in writing.',
    'We will not tolerate retaliation. We will acknowledge your report promptly, investigate it fairly and tell you the outcome where we can.',
  ],
  sections: [
    { title: 'Purpose and principles', clauses: [
      'Manshya wants to hear about wrongdoing early, from the people best placed to see it. This policy sets out how to raise a concern, what we will do about it, and how we protect the person who raises it.',
      'It is based on recognised good practice: ISO 37002 (Whistleblowing management systems), the principles of the EU Whistleblower Directive (2019/1937), the UK Public Interest Disclosure Act, 1998, the ILO and OECD guidance on protecting whistleblowers, and the Zambian Public Interest Disclosure (Protection of Whistleblowers) Act, 2010. We apply these standards to everyone, whether or not a particular law covers them.',
      'We follow five principles: confidentiality, protection from retaliation, fair and impartial investigation, independence from the people involved, and proportionality.',
      'For people in South Africa (draft for legal review), the Protected Disclosures Act, 2000 also protects employees and workers who make a disclosure in good faith, and this policy is applied consistently with it.',
    ] },
    { title: 'Who can raise a concern', clauses: [
      'Anyone: current and former employees, directors, job applicants, contractors, agency workers, interns, volunteers, suppliers and their workers, customers and members of the public.',
    ] },
    { title: 'What you can report', clauses: [
      'Any serious suspected wrongdoing, past, present or likely, including: fraud, bribery or corruption; money laundering, terrorist financing or sanctions breaches; theft or misuse of customer money or data; breaches of banking, data-protection, consumer-protection or employment law; misreporting or concealing information from the Bank of Zambia or another regulator; modern slavery, forced or child labour and human trafficking; harassment, discrimination or abuse; threats to health, safety or the environment; conflicts of interest; deliberately hiding any of these; and retaliation against someone who has raised a concern.',
      'You do not need proof. You only need a reasonable belief that what you are reporting is true. If you are wrong, but you reported honestly, you are still protected.',
      `This policy is not for ordinary complaints about a product or service. Use the Contact page or call ${PHONES} for those. Personal grievances at work follow the staff grievance procedure, unless they involve wrongdoing of the kind listed above.`,
    ] },
    { title: 'How to raise a concern', clauses: [
      `By telephone: call ${PHONES} and ask to speak to the Compliance Officer about a confidential matter.`,
      'In writing: write to the Compliance Officer, Manshya, iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia, marking the envelope “Private and confidential: whistleblowing”. You may also send it through the Contact page, choosing the topic that fits and marking it confidential.',
      'If your concern is about the Compliance Officer or senior management, address it to the Chairperson of the board of VINK Group Pty Ltd at the same address.',
      'We will set up an independent reporting line, run by a third party, before we open for business, and will publish its details here. Until then, the channels above apply.',
      'Include what happened, when and where, who was involved, how you know, and any documents. Do not investigate it yourself, do not confront the people involved and do not break the law to obtain evidence.',
    ] },
    { title: 'Confidentiality and anonymity', clauses: [
      'We will keep your identity confidential. It will be shared only with the few people who need it to deal with the report, or where the law requires it, for example to a court, regulator or the police. We will tell you first when we can.',
      'You may report anonymously. We will act on anonymous reports as far as we can, but it is harder to investigate when we cannot ask you questions, and we cannot tell you the outcome. You may want to give us a way to reach you that does not reveal who you are.',
      'Please keep the matter confidential yourself, so that you do not alert the people involved or prejudice the investigation.',
    ] },
    { title: 'Protection from retaliation', clauses: [
      'We will not allow anyone to dismiss, demote, suspend, threaten, harass, discriminate against, cancel a contract with, or otherwise disadvantage you because you raised a concern in good faith, or helped someone else to do so. Retaliation is serious misconduct and will lead to disciplinary action, which may include dismissal, and may be a criminal offence.',
      'If you think you are being treated badly because you raised a concern, tell the Compliance Officer or the Chairperson straight away. We will treat that as a new report.',
      'Protection does not cover knowingly false or malicious reports. Making one is misconduct. Raising a concern does not protect you from action over your own wrongdoing, although we will take your cooperation into account.',
    ] },
    { title: 'What happens next', clauses: [
      'Acknowledgement: we will confirm that we have received your report within 7 days, where we can contact you.',
      'Assessment: the Compliance Officer will decide whether it falls under this policy and who should look into it. Someone with a conflict of interest will not be involved. Serious matters will be referred to the board.',
      'Investigation: it will be fair, independent and proportionate. The person accused will be told of the allegations and given a chance to respond, as the law and the need to protect evidence allow. We may use outside investigators.',
      'Feedback: within 3 months we will tell you what action we have taken or plan to take, as far as the law and the confidentiality of others allow. We cannot always share details, especially about disciplinary action against other people.',
      'Outcome: where wrongdoing is found we will take action, which may include disciplinary action, ending a contract, repairing harm to customers and reporting to the Bank of Zambia, the Financial Intelligence Centre, the Anti-Corruption Commission, the police or another authority. We will look at what failed and fix it.',
      'Records: we will keep a confidential record of each report and how it was handled, for as long as the law requires, and the board will receive a summary at least once a year with no names.',
    ] },
    { title: 'Reporting outside Manshya', clauses: [
      'We would like the chance to put things right first, but you are free to go directly to the authorities, and you will not be penalised for doing so. Depending on the matter, these include the Bank of Zambia, the Financial Intelligence Centre, the Anti-Corruption Commission, the Zambia Police Service, the Office of the Data Protection Commissioner, the Competition and Consumer Protection Commission and the Labour Department.',
      'If you want advice before you speak up, you can talk in confidence to an advocate or a trade union representative. This is lawful and does not breach this policy.',
    ] },
    { title: 'Personal data', clauses: [
      'We will handle the personal data in a report in line with the Data Protection Act, 2021 and our Privacy Notice, and use it only to deal with the report. We will keep it for no longer than needed and restrict access to those who must see it.',
    ] },
    { title: 'Responsibility and review', clauses: [
      'The board is responsible for this policy. The Compliance Officer runs it day to day and is independent of the business lines. All managers must pass on any concern they receive to the Compliance Officer at once.',
      'We will train our people on this policy, review it every year and after any significant case, and publish the updated version here. It has not yet been through independent legal review.',
    ] },
  ],
}

export const accessibilityDoc: LegalDoc = {
  slug: 'accessibility-statement', title: 'Accessibility statement', eyebrow: 'MANSHYA ACCESSIBILITY', version, updated,
  intro: 'We want everyone to be able to use Manshya. This page says what we do, what we have not done yet, and how to tell us when something does not work for you.',
  summaryTitle: 'The short version',
  summary: [
    'We build for keyboards, screen readers, large text and small phone screens, and we test as we go.',
    'We have not had an independent accessibility audit, so we do not claim to meet any formal standard.',
    `If you cannot use something, call ${PHONES} and we will help you do it another way.`,
  ],
  sections: [
    { title: 'What we do', clauses: [
      'Pages can be used with a keyboard, with visible focus, and work with text enlarged and on phone-sized screens.',
      'Forms have labels and error messages that say what to fix. Colours are chosen for readable contrast, and animation respects the reduced-motion setting on your device.',
      'You can do everything that matters by phone or by message, not only on the website.',
    ] },
    { title: 'What we have not done yet', clauses: [
      'We have not commissioned an independent accessibility audit or tested with a wide range of assistive technology users. Some parts may not work as well as we want.',
      'Our app does not yet offer voice banking or a dedicated simple mode.',
    ] },
    { title: 'Tell us about a problem', clauses: [
      `Call ${PHONES} or use the contact form and tell us the page, what you were trying to do and what got in the way. We will help you complete what you needed and use your report to fix the problem.`,
    ] },
  ],
}

export const feesDoc: LegalDoc = {
  slug: 'fees-and-rates', title: 'Fees and rates', eyebrow: 'MANSHYA PRICING', version, updated,
  intro: 'What we charge, what we do not charge automatically, and where you will see the exact amount before you agree to anything.',
  summaryTitle: 'The short version',
  summary: [
    'We do not take any fee from your account automatically. A charge appears only as a labelled "Bank charge" on your statement with the reason.',
    'Interest on savings is paid into the account each month only while Manshya has announced a savings rate, and the rate can change. Ask us for the current rate and terms before you lock money.',
    'Loan rates, fees and total cost, and foreign exchange prices, are given to you in writing before you accept.',
  ],
  sections: [
    { title: 'Everyday banking', clauses: [
      'Opening an account, receiving money, transfers between Manshya accounts, scheduled transfers and moving money between your own accounts are not charged by the system.',
      'If our team ever applies a charge, it shows on your statement as "Bank charge" with the reason, you are notified, and a second member of staff must approve it before it is taken.',
    ] },
    { title: 'Limits that protect you', clauses: [
      'Your dashboard shows the limit for one transfer and for a day. The first payment to someone you have not paid before is capped until they have been a saved beneficiary for 24 hours.',
    ] },
    { title: 'Savings and fixed deposits', clauses: [
      'Savings accounts and fixed-deposit locks do not carry a fee from us. Interest is paid monthly on the daily balance of a savings account only while Manshya has announced a savings rate. The rate can change, and you can ask us for the current rate and terms before you lock money.',
    ] },
    { title: 'Foreign exchange', clauses: [
      'Reference rates on the website are mid-market rates for information only. Your quote from our treasury team states the exact rate and any margin or fee before you agree.',
    ] },
    { title: 'Loans', clauses: [
      'Applying is free. If we offer a loan, the interest rate, fees and total you repay are given to you in writing before you accept.',
    ] },
    { title: 'Third-party costs', clauses: [
      'Your mobile network, internet provider or the party you pay (for example a utility) may charge you separately. We do not control those charges.',
    ] },
  ],
}

export const legalDocs: Record<string, LegalDoc> = { Privacy: privacyDoc, Cookies: cookiesDoc, 'Responsible AI': responsibleAiDoc, 'Modern slavery statement': modernSlaveryDoc, Whistleblowing: whistleblowingDoc, 'Accessibility statement': accessibilityDoc, 'Fees and rates': feesDoc }
