/**
 * Loan terms. Pure functions, checked against independent results in tests/golden (scripts/golden/generate.py).
 *
 * The monthly instalment of an annuity loan: principal × r / (1 − (1 + r)^−n), with r the yearly rate / 12 and n the
 * term in months, rounded UP to the ngwee so the instalments always repay the loan. At 0% it is principal / n, rounded
 * up.
 *
 * Worked in exact integer arithmetic. With r = a / b (the yearly rate to 6 decimals, a = rate × 10^6,
 * b = 1200 × 10^6): instalment = ceil(P × a × (a + b)^n / (b × ((a + b)^n − b^n))). Floating point, used before,
 * rounded up one ngwee too many whenever the exact instalment is a whole number of ngwee (for example K1,200.00 over
 * one month at 1.25%: exactly K1,201.25, but 120 126 ngwee in floating point).
 */
export function loanInstalment(principal: number, termMonths: number, yearlyRatePct: number): number {
  if (!Number.isSafeInteger(principal) || principal <= 0 || !Number.isSafeInteger(termMonths) || termMonths <= 0 || !Number.isFinite(yearlyRatePct) || yearlyRatePct < 0) throw new Error('Invalid loan terms.')
  const P = BigInt(principal), n = BigInt(termMonths)
  const a = BigInt(Math.round(yearlyRatePct * 1_000_000)), b = 1_200_000_000n
  if (a === 0n) return Number((P + n - 1n) / n)
  const grown = (a + b) ** n, base = b ** n
  const num = P * a * grown, den = b * (grown - base)
  return Number((num + den - 1n) / den)
}

/**
 * Earlier floating-point formulas, kept only to complete a payout that was already booked with one of them (the
 * instalment may then differ by a ngwee from the exact one). Never used for a new payout.
 */
export function loanInstalmentFloat(principal: number, termMonths: number, yearlyRatePct: number): number {
  const r = yearlyRatePct / 100 / 12
  return Math.ceil(r === 0 ? principal / termMonths : (principal * r) / -Math.expm1(-termMonths * Math.log1p(r)))
}
export function loanInstalmentEarlier(principal: number, termMonths: number, yearlyRatePct: number): number {
  const r = yearlyRatePct / 100 / 12
  return Math.ceil(r === 0 ? principal / termMonths : (principal * r) / (1 - (1 + r) ** -termMonths))
}
