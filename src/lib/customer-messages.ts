/**
 * The short confirmations the app shows after a customer action. Kept in one place so the wording stays consistent and
 * is checked by the security suite. None of them may reveal more than the customer's own request (the password reset
 * message never says whether an email is registered).
 */
export const messages = {
  resetCodeSent: 'If the email is registered, a code was sent.',
  billPending: (reference: string, biller: string) => `Payment ${reference} to ${biller} pending.`,
  loanReceived: (reference: string) => `Application ${reference} received.`,
  accountRequested: (type: string) => `${type} account requested.`,
  scheduled: 'Scheduled.',
  cashSendExists: (reference: string) => `Cash Send ${reference} already exists. Lost the code? Cancel it and send again.`,
  withdrawalPending: (reference: string) => `Withdrawal ${reference} pending.`,
}
