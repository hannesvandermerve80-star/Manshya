import { mastercardRequest, toApiAmount, type ProcessingConfig } from './client'

/**
 * Mastercard Processing Debit: set the STIP (Stand-In Processing) balance of an account contract, the available
 * balance Mastercard Processing uses for authorisations while Manshya cannot answer. PUT /accounts/{id}/stip-balance.
 */
export async function updateStipBalance(config: ProcessingConfig, input: { accountContractId: number; balanceNgwee: number; currency?: string; lastAuthorizationId?: string; referenceDate?: Date }) {
  if (!Number.isSafeInteger(input.accountContractId) || input.accountContractId < 1 || input.accountContractId > 999_999_999_999_999_999) throw new Error('Invalid account contract id.')
  const currency = input.currency ?? 'ZMW'
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Invalid currency.')
  if (input.lastAuthorizationId !== undefined && input.lastAuthorizationId.length > 32) throw new Error('Invalid last authorization id.')
  const body: Record<string, unknown> = { balanceAmount: toApiAmount(input.balanceNgwee), balanceCurrency: currency }
  if (input.lastAuthorizationId) body.lastAuthorizationId = input.lastAuthorizationId
  if (input.referenceDate) body.referenceDate = input.referenceDate.toISOString().replace(/\.\d{3}Z$/, 'Z')
  return mastercardRequest<null>(config, 'debit', { method: 'PUT', path: `/accounts/${input.accountContractId}/stip-balance`, body })
}
