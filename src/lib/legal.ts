/**
 * Privacy Notice, Cookie Notice and Responsible AI statement for Manshya.
 *
 * DRAFT FOR LEGAL REVIEW: prepared against the Data Protection Act, 2021 (Act No. 3 of 2021)
 * and the Electronic Communications and Transactions Act, 2021 (Act No. 4 of 2021). Have a
 * Zambian advocate review it, and confirm your registration status with the Office of the
 * Data Protection Commissioner, before relying on it. The statements about what the site
 * stores and where it is hosted describe the software as built; update them if that changes.
 */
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
  intro: 'How Manshya collects, uses, shares and protects your personal data, and the rights you have under the Data Protection Act, 2021 of Zambia.',
  summaryTitle: 'The short version',
  summary: [
    'We collect only what we need to handle your application or enquiry, verify who you are and meet the law.',
    'We never sell your personal data.',
    'Your application and uploaded documents are visible only to you and to authorised Manshya staff.',
    'You can ask to see, correct or delete your data, and you can complain to the Data Protection Commissioner.',
  ],
  sections: [
    { title: 'Who is responsible for your data', clauses: [
      'Manshya Bank Ltd, a division of VINK Group Pty Ltd (registration number 2018/079316/07), is the data controller for the personal data described in this notice.',
      'Our address is iMpandala Farmhouse, Shiwa Ng’andu Estate, Off Great North Road, Shiwa Ng’andu District, Muchinga Province, Zambia. You can call us on +260 955 548 500 or use the Contact page and choose “General enquiry”, mentioning that your message is about privacy.',
    ] },
    { title: 'What we collect', clauses: [
      'Account details: your name, email address and a password. We store passwords only in protected (hashed) form, so we cannot read them.',
      'Application details: your full name, phone number, date of birth, nationality, type and number of your identity document (NRC or passport), address, city and province, employment, source of funds, monthly income, whether you are a politically exposed person, the account type you want and your consent choices.',
      'Documents: the files you upload to support your application, such as proof of identity and proof of address, and their type and size.',
      'Enquiries: your name, email address, topic and message when you contact us.',
      'Technical data: our servers process your IP address and basic request information to deliver the site and keep it secure. We use one essential cookie to keep you signed in. See our Cookie Notice.',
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
      'To use a right, call +260 955 548 500 or use the Contact page. We may need to confirm who you are first. We will reply within the time the law allows.',
      'Some rights are limited where the law requires us to keep or report information. For example, we cannot delete records we must keep for financial crime rules, and we may not be able to tell you about a report to the authorities.',
      'You can also complain to the Data Protection Commissioner, or go to court.',
    ] },
    { title: 'Children', clauses: [
      'Our services are for people aged 18 and over. We do not knowingly collect data from children. If you think a child has given us data, please contact us and we will delete it.',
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
    'We use one essential cookie, and only after you sign in.',
    'We do not use advertising, tracking or analytics cookies.',
    'You can clear cookies in your browser at any time. If you do, you will be signed out.',
  ],
  sections: [
    { title: 'What a cookie is', clauses: [
      'A cookie is a small text file that a website saves in your browser. Websites use cookies to remember you from one page to the next, for example to keep you signed in.',
    ] },
    { title: 'The cookie we use', clauses: [
      'Name: app-session. Purpose: keeps you signed in to your Manshya portal while you use it. It is set when you sign in or register and is removed when you sign out. It expires automatically after 2 hours.',
      'This cookie is strictly necessary. It is marked HttpOnly, so scripts on the page cannot read it, and Secure on our live site, so it travels only over encrypted connections. It is not used to track you or to show you advertising.',
      'Because it is strictly necessary to provide the service you asked for, it does not need your consent.',
    ] },
    { title: 'What we do not use', clauses: [
      'We do not use advertising cookies, social media tracking pixels, or analytics cookies on this site.',
      'Your browser may store a small amount of data for convenience, such as whether you dismissed the cookie banner. Our site does not use it to identify you.',
      'If we later add analytics or any other optional cookie, we will update this notice and ask for your consent before the cookie is set.',
    ] },
    { title: 'Managing cookies', clauses: [
      'You can block or delete cookies in your browser settings. If you block the app-session cookie, you will not be able to sign in.',
      'For questions about cookies or your data, call +260 955 548 500 or use the Contact page. Our Privacy Notice explains how we handle your personal data.',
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
    ] },
    { title: 'Questions and concerns', clauses: [
      'If you think an AI feature has treated you unfairly or made a mistake, tell us. Call +260 955 548 500 or use the Contact page. A person will look into it. You may also complain to the Bank of Zambia or the Data Protection Commissioner.',
    ] },
  ],
}

export const legalDocs: Record<string, LegalDoc> = { Privacy: privacyDoc, Cookies: cookiesDoc, 'Responsible AI': responsibleAiDoc }
