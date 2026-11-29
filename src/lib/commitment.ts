/**
 * Pre-licence founding commitment fee.
 *
 * This is a one-off, NON-REFUNDABLE fee paid before Manshya holds a banking licence. It is not a deposit:
 * it is never added to an account balance, earns no interest, is not protected by deposit insurance and
 * cannot be spent or withdrawn. It is recorded separately from the ledger, and the customer must accept
 * the terms below before staff can record a payment. Have counsel review the wording before collecting any money.
 */
export const COMMITMENT_TERMS_VERSION = '1.1'
export const commitmentFeeNgwee = () => {
  const zmw = Number(process.env.COMMITMENT_FEE_ZMW)
  return Number.isFinite(zmw) && zmw > 0 ? Math.round(zmw * 100) : 25000
}
export const COMMITMENT_PHRASE = 'I UNDERSTAND'
export const commitmentPoints = (fee: string) => [
  `The founding commitment fee is ${fee}. It is NON-REFUNDABLE. We will not give it back if you change your mind, if we are delayed, or if you never use the account.`,
  `It is not a deposit. It is not added to your balance, earns no interest and is not protected by deposit insurance. Your account balance stays K 0.00.`,
  `You cannot make any transaction until Manshya is granted a banking licence by the Bank of Zambia and has built and approved its banking system. That includes deposits, transfers, withdrawals, bill payments and cards. We cannot say when, or whether, that will happen.`,
  `The fee reserves your place and shows investors and regulators that customers are ready for Manshya. It does not buy a banking product or any promise of a launch date.`,
]
