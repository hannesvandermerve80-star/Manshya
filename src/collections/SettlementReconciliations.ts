import { APIError, type CollectionConfig } from 'payload'
import { randomBytes } from 'node:crypto'
import { hasRole, isStaff, noField, roleOf } from './banking-access'
import { computeReconciliation, decideReconciliation } from '../lib/settlement-recon-server'
import { isReconAccount, lusakaDay, parseExplanations, parseManualMatches, parseStatementCsv, RECON_ACCOUNTS, signedMinor, statementProblem, type StatementLine } from '../lib/settlement-recon'

const idOf = (v: unknown) => (v && typeof v === 'object' ? (v as { id: number | string }).id : (v as number | string))
const MAX_BALANCE = 10_000_000_000_000 // 100 000 000 000.00
/** The stored record without the fields Payload manages itself, to return from the hook. */
const kept = (doc: Record<string, unknown>) => { const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = doc; return rest }
const canPrepare = (role: string | null) => ['treasury', 'finance', 'super-admin'].includes(role ?? '')

function balanceOf(v: unknown, what: string): number {
  const n = signedMinor(v)
  if (n === null || Math.abs(n) > MAX_BALANCE) throw new APIError(`Enter the statement's ${what} balance (for example 125000.00, or -250.00).`, 400)
  return n
}

function parsed<T>(r: T | { error: string }): T {
  if (r && typeof r === 'object' && 'error' in r) throw new APIError((r as { error: string }).error, 400)
  return r as T
}

/**
 * Settlement reconciliations (Phase 9, part 3). Treasury or finance records a statement from the settlement bank, a
 * mobile money operator or the card scheme; it is matched against the ledger account that mirrors it (1030, 1040,
 * 2400). The preparer adds manual matches and explains what stays unmatched; a different treasury or finance officer
 * approves it (or rejects it). Reconciliations never post: differences are corrected with adjustments or treasury
 * transfers. Decided reconciliations never change, and nobody deletes them.
 */
export const SettlementReconciliations: CollectionConfig = {
  slug: 'settlement-reconciliations',
  labels: { singular: 'Settlement reconciliation', plural: 'Settlement reconciliations' },
  admin: { group: 'Treasury', useAsTitle: 'reference', defaultColumns: ['reference', 'account', 'currency', 'periodTo', 'status', 'balanced', 'preparedBy'], description: 'Statements from the settlement bank, mobile money operators and the card scheme, matched against the ledger. Prepared by one person, approved by another.' },
  access: { read: hasRole('treasury', 'finance', 'audit', 'compliance', 'operations', 'risk', 'bank-admin'), create: hasRole('treasury', 'finance'), update: hasRole('treasury', 'finance'), delete: () => false },
  hooks: {
    beforeChange: [async ({ data, operation, originalDoc, req, context }) => {
      if (context?.reconDecision === true) return data
      if (!isStaff(req) || !canPrepare(roleOf(req))) throw new APIError('Only treasury or finance prepare and approve settlement reconciliations.', 403)
      const today = lusakaDay(new Date())
      if (operation === 'create') {
        const account = data.account
        if (!isReconAccount(account)) throw new APIError('Choose the account the statement is for (1030, 1040 or 2400).', 400)
        const currency = String(data.currency ?? '')
        if (!(RECON_ACCOUNTS[account].currencies as readonly string[]).includes(currency)) throw new APIError(`Account ${account} is kept in ${RECON_ACCOUNTS[account].currencies.join(' or ')} only.`, 400)
        const counterparty = String(data.counterparty ?? '').trim()
        const statementReference = String(data.statementReference ?? '').trim()
        if (counterparty.length < 2 || counterparty.length > 120) throw new APIError('Name who issued the statement.', 400)
        if (statementReference.length < 2 || statementReference.length > 80) throw new APIError('Give the statement number or reference.', 400)
        const dup = await req.payload.count({ collection: 'settlement-reconciliations', req, overrideAccess: true, where: { and: [{ account: { equals: account } }, { currency: { equals: currency } }, { statementReference: { equals: statementReference } }, { status: { not_equals: 'rejected' } }] } })
        if (dup.totalDocs) throw new APIError('This statement has already been recorded for this account.', 409)
        const periodFrom = String(data.periodFrom ?? '').slice(0, 10), periodTo = String(data.periodTo ?? '').slice(0, 10)
        const opening = balanceOf(data.openingMajor, 'opening'), closing = balanceOf(data.closingMajor, 'closing')
        const { lines } = parsed(parseStatementCsv(String(data.statementCsv ?? '')))
        const problem = statementProblem({ periodFrom, periodTo, opening, closing, lines }, today)
        if (problem) throw new APIError(problem, 400)
        const { manual } = parsed(parseManualMatches(data.manualMatchInput))
        const { explanations } = parsed(parseExplanations(data.explanationInput))
        const differenceNote = String(data.differenceNote ?? '').trim().slice(0, 300) || null
        const result = await computeReconciliation(req.payload, req, { account, currency, periodFrom, periodTo, closing, lines, manual, explanations })
        return {
          reference: `REC-${randomBytes(5).toString('hex').toUpperCase()}`, status: 'open', preparedBy: req.user!.id,
          account, currency, counterparty, statementReference, periodFrom, periodTo, opening, closing, lines,
          manualMatches: manual, explanations, differenceNote, result, balanced: result.summary.unexplainedDifference === 0,
          manualMatchInput: null, explanationInput: null, statementCsv: null, openingMajor: null, closingMajor: null,
        }
      }
      if (!originalDoc || originalDoc.status !== 'open') throw new APIError('This reconciliation has already been decided and cannot be changed.', 409)
      const isPreparer = String(idOf(originalDoc.preparedBy)) === String(req.user!.id)
      if (data.status === 'approved' || data.status === 'rejected') {
        if (isPreparer) throw new APIError('A different staff member must approve this. You cannot approve your own reconciliation.', 403)
        const note = String(data.decisionNote ?? '').trim()
        if (note.length > 200) throw new APIError('Keep the decision note to 200 characters.', 400)
        if (data.status === 'rejected' && note.length < 5) throw new APIError('Say why you are rejecting this reconciliation.', 400)
        if (operation !== 'update') return data
        const done = await decideReconciliation(req.payload, req, { id: originalDoc.id, decision: data.status, decidedBy: req.user!.id, note })
        const keys = ['status', 'decidedBy', 'decidedAt', 'decisionNote', 'result', 'balanced'] as const
        return { ...kept(originalDoc), ...Object.fromEntries(keys.map(k => [k, (done as unknown as Record<string, unknown>)[k] ?? originalDoc[k] ?? null])) }
      }
      // Working on an open reconciliation: only its preparer, and only the matches, explanations and difference note.
      if (!isPreparer && roleOf(req) !== 'super-admin') throw new APIError('Only the preparer works on an open reconciliation. Approve or reject it instead.', 403)
      const manual = data.manualMatchInput === undefined || data.manualMatchInput === null ? originalDoc.manualMatches ?? [] : parsed(parseManualMatches(data.manualMatchInput)).manual
      const explanations = data.explanationInput === undefined || data.explanationInput === null ? originalDoc.explanations ?? {} : parsed(parseExplanations(data.explanationInput)).explanations
      const differenceNote = data.differenceNote === undefined ? originalDoc.differenceNote ?? null : String(data.differenceNote ?? '').trim().slice(0, 300) || null
      const result = await computeReconciliation(req.payload, req, { id: originalDoc.id, account: originalDoc.account, currency: originalDoc.currency, periodFrom: originalDoc.periodFrom, periodTo: originalDoc.periodTo, closing: originalDoc.closing, lines: originalDoc.lines as StatementLine[], manual, explanations })
      return { ...kept(originalDoc), manualMatches: manual, explanations, differenceNote, result, balanced: result.summary.unexplainedDifference === 0, status: 'open', manualMatchInput: null, explanationInput: null, statementCsv: null, openingMajor: null, closingMajor: null }
    }],
  },
  fields: [
    { name: 'reference', type: 'text', unique: true, index: true, access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'account', type: 'select', required: true, index: true, access: { update: noField }, options: Object.entries(RECON_ACCOUNTS).map(([value, a]) => ({ label: `${value} ${a.label}`, value })) },
    { name: 'currency', type: 'select', required: true, index: true, access: { update: noField }, options: ['ZMW', 'ZAR'] },
    { name: 'counterparty', type: 'text', required: true, maxLength: 120, access: { update: noField }, admin: { description: 'Who issued the statement: the settlement bank, the mobile money operator or the card scheme.' } },
    { name: 'statementReference', type: 'text', required: true, index: true, maxLength: 80, access: { update: noField }, admin: { description: 'The statement number or reference.' } },
    { type: 'row', fields: [
      { name: 'periodFrom', type: 'text', required: true, index: true, access: { update: noField }, admin: { description: 'First day (YYYY-MM-DD, Lusaka time).' } },
      { name: 'periodTo', type: 'text', required: true, index: true, access: { update: noField }, admin: { description: 'Last day (YYYY-MM-DD). At most 92 days.' } },
    ] },
    { type: 'row', fields: [
      { name: 'openingMajor', type: 'text', virtual: true, access: { update: noField }, admin: { description: 'Opening balance on the statement, e.g. 125000.00.' } },
      { name: 'closingMajor', type: 'text', virtual: true, access: { update: noField }, admin: { description: 'Closing balance on the statement.' } },
    ] },
    { name: 'statementCsv', type: 'textarea', virtual: true, access: { update: noField }, admin: { description: 'The statement lines as CSV with a header row: date, reference, amount (or credit and debit), description. Amounts are signed from our books\u2019 side: positive increases the account (money into the settlement bank or mobile money float, more owed to the card scheme).' } },
    { name: 'manualMatchInput', type: 'textarea', virtual: true, admin: { description: 'Manual matches, one per row: "3, 4 = JE-120, JE-121" (statement lines, C1 for a carried line, = journal references). Replaces the current manual matches.' } },
    { name: 'explanationInput', type: 'textarea', virtual: true, admin: { description: 'One per row: "L3: bank charges, adjustment requested" or "JE-120: on next statement". Every unmatched line and ledger item needs one before approval. Replaces the current explanations.' } },
    { name: 'differenceNote', type: 'textarea', maxLength: 300, admin: { description: 'Required before approval when there is an unexplained difference: what it is and how it will be cleared.' } },
    { name: 'opening', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Minor units.' } },
    { name: 'closing', type: 'number', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Minor units.' } },
    { name: 'lines', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'manualMatches', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'explanations', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true } },
    { name: 'result', type: 'json', access: { create: noField, update: noField }, admin: { readOnly: true, description: 'Matches, unmatched lines and ledger items, and the summary. Computed by the server.' } },
    { name: 'balanced', type: 'checkbox', index: true, access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar', description: 'No unexplained difference.' } },
    { name: 'status', type: 'select', defaultValue: 'open', index: true, options: ['open', 'approved', 'rejected'], admin: { position: 'sidebar' } },
    { name: 'decisionNote', type: 'text', maxLength: 200, admin: { position: 'sidebar' } },
    { name: 'preparedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decidedBy', type: 'relationship', relationTo: 'admins', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
    { name: 'decidedAt', type: 'date', access: { create: noField, update: noField }, admin: { readOnly: true, position: 'sidebar' } },
  ],
}
