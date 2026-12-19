import { APIError, type CollectionConfig } from 'payload'
import { hasRole, hasRoleField, noField } from './banking-access'
import { notesFromJournal } from '../lib/atm'
import { cashAccountOfPosting, inLedgerTransaction, postAdjustment, reverseAtmCashWithdrawal } from '../lib/ledger'
import { cashSendDispensed, cashSendNotPaid } from '../lib/staff-money'
import { addNotification, ownerId } from '../lib/alerts'
import { formatMoney } from '../lib/money'
import { currencyOf, formatLedgerAmount } from '../lib/currency'

/** Journal of everything an ATM did. The money itself lives in the ledger (transactions); this records the machine side. */
export const ATMTransactions: CollectionConfig = {
  slug: 'atm-transactions',
  labels: { singular: 'ATM transaction', plural: 'ATM transactions' },
  admin: { group: 'ATM network', useAsTitle: 'reference', defaultColumns: ['reference', 'terminal', 'type', 'status', 'amount', 'createdAt'] },
  access: { create: () => false, read: hasRole('operations', 'teller', 'branch-admin', 'compliance', 'support', 'system-operator', 'audit'), update: hasRole('operations'), delete: () => false },
  hooks: {
    /** Staff settle a payout the machine never confirmed. Only that decision can be saved; everything else stays locked. */
    beforeChange: [async ({ context, data, originalDoc, req }) => {
      if (!req.user || context?.atmSettlement === true) return data // the ATM host API updates its own journal; only staff actions are settled below
      const decision = data.resolution as string | undefined, note = String(data.resolutionNote ?? '').trim()
      delete data.resolution
      if (!originalDoc || originalDoc.status !== 'unconfirmed') throw new APIError('Only a transaction marked "Machine did not confirm" can be resolved.', 409)
      if (decision !== 'cash-paid' && decision !== 'cash-not-paid') throw new APIError('Choose whether the cash was paid out or not.', 400)
      if (note.length < 10) throw new APIError('Write what you checked (for example the cash count or camera) so there is a record.', 400)
      data.resolvedBy = req.user?.id; data.resolvedAt = new Date().toISOString()
      if (decision === 'cash-paid') {
        // The completion is decided from a fresh read in one transaction; the sender's Cash Send notice follows it.
        await inLedgerTransaction(req.payload, undefined, async r => {
          const fresh = await req.payload.findByID({ collection: 'atm-transactions', id: originalDoc.id, req: r as typeof req, overrideAccess: true, depth: 0 })
          if (fresh.status !== 'unconfirmed') throw new APIError('This payout was settled meanwhile. Reload it before deciding.', 409)
          await req.payload.update({ collection: 'atm-transactions', id: originalDoc.id, req: r as typeof req, overrideAccess: true, depth: 0, context: { atmSettlement: true }, data: { status: 'completed', resolvedBy: req.user?.id, resolvedAt: data.resolvedAt, resolutionNote: note } as never })
        })
        await cashSendDispensed(req.payload, originalDoc) // after the completion committed; best effort
        data.status = 'completed'; return data
      }
      const account = typeof originalDoc.account === 'object' ? originalDoc.account.id : originalDoc.account
      const terminal = typeof originalDoc.terminal === 'object' ? originalDoc.terminal.id : originalDoc.terminal
      if (originalDoc.type === 'deposit' || originalDoc.type === 'transfer') throw new APIError('Only cash payouts can be reversed here.', 409)
      // A withdrawal from a quote (any banknote currency, with fees): everything taken comes back and the notes return
      // to the cassettes of their currency, in one transaction, once.
      if (originalDoc.quote) {
        await reverseAtmCashWithdrawal(req.payload, req, { transactionId: originalDoc.id, onlyUnconfirmed: true, reason: `ATM cash was not paid out`, resolution: { resolvedBy: req.user?.id, resolvedAt: data.resolvedAt, resolutionNote: note } })
        try {
          const acc = await req.payload.findByID({ collection: 'accounts', id: account, depth: 0, overrideAccess: true })
          await addNotification(req.payload, undefined, ownerId(acc.owner), 'ATM withdrawal returned', `${formatLedgerAmount(originalDoc.amount, currencyOf(acc.currency))} from ATM withdrawal ${originalDoc.reference} (fees included) has been returned to account ${acc.accountNumber}, because the machine did not pay out the cash.`, 'money')
        } catch (error) { req.payload.logger.warn(`[atm] return notice for ${originalDoc.reference} not saved: ${error instanceof Error ? error.message : 'unknown error'}`) }
        data.status = 'reversed'
        return data
      }
      // Since the ATM cash cut-over a payout came out of cash in ATMs (1020): the notes go back with the money. An older
      // payout has no ATM cash line to unwind, so the notes stay as recorded and the next cassette count corrects them.
      const contra = await cashAccountOfPosting(req.payload, req, originalDoc.ledgerReference)
      const plan = notesFromJournal(originalDoc.notes)
      // Every note of the payout goes back (all denominations, not only K20 to K100), in the payout's currency.
      const cassette = contra === '1020' ? { atmId: terminal, notes: plan, direction: 'add' as const, currency: 'ZMW' as const } : undefined
      await postAdjustment(req.payload, req, { accountId: account, kind: 'reversal', direction: 'credit', contra, cassette, amount: originalDoc.amount, reason: `ATM cash was not paid out (${originalDoc.reference})`, relatedReference: originalDoc.ledgerReference ?? undefined,
        // The settlement commits with the refund; a refund that already committed is completed without a second credit.
        then: async (_refund, r) => { const fresh = await req.payload.findByID({ collection: 'atm-transactions', id: originalDoc.id, req: r as typeof req, overrideAccess: true, depth: 0 }); if (fresh.status !== 'unconfirmed') throw new APIError('This payout was settled meanwhile. Reload it before deciding.', 409); await req.payload.update({ collection: 'atm-transactions', id: originalDoc.id, req: r as typeof req, depth: 0, overrideAccess: true, context: { atmSettlement: true }, data: { status: 'reversed', resolvedBy: req.user?.id, resolvedAt: new Date().toISOString(), resolutionNote: note } as never }) } })
      // The refund and the settlement have committed: what follows is best effort and never undoes them.
      await cashSendNotPaid(req.payload, originalDoc)
      try {
        const acc = await req.payload.findByID({ collection: 'accounts', id: account, depth: 0, overrideAccess: true })
        await addNotification(req.payload, undefined, ownerId(acc.owner), 'ATM withdrawal returned', `${formatMoney(originalDoc.amount)} from ATM withdrawal ${originalDoc.reference} has been returned to account ${acc.accountNumber}, because the machine did not pay out the cash.`, 'money')
      } catch (error) { req.payload.logger.warn(`[atm] return notice for ${originalDoc.reference} not saved: ${error instanceof Error ? error.message : 'unknown error'}`) }
      data.status = 'reversed'
      return data
    }],
  },
  fields: [
    { name: 'reference', access: { update: noField }, type: 'text', required: true, unique: true, index: true },
    { name: 'terminal', access: { update: noField }, type: 'relationship', relationTo: 'atms', required: true, index: true },
    { name: 'type', access: { update: noField }, type: 'select', required: true, index: true, options: ['withdrawal', 'cash-code', 'deposit', 'transfer'] },
    { name: 'status', access: { update: noField }, type: 'select', required: true, index: true, options: [
      { label: 'Authorised, waiting for the machine', value: 'authorized' }, { label: 'Cash paid out', value: 'completed' }, { label: 'Declined', value: 'declined' },
      { label: 'Machine did not confirm. Check and reverse if cash was not paid', value: 'unconfirmed' }, { label: 'Reversed to the customer', value: 'reversed' },
    ] },
    { name: 'account', access: { update: noField }, type: 'relationship', relationTo: 'accounts', index: true },
    { name: 'owner', access: { update: noField }, type: 'relationship', relationTo: 'users', index: true },
    { name: 'amount', label: 'Amount', access: { update: noField }, type: 'number', min: 0, admin: { components: { Cell: '/components/admin/KwachaCell#KwachaCell' }, description: 'Ngwee (100 ngwee = K1).' } },
    { name: 'amountKwacha', type: 'text', virtual: true, access: { update: noField }, admin: { readOnly: true }, hooks: { afterRead: [({ siblingData }) => (Number(siblingData?.amount ?? 0) / 100).toFixed(2)] } },
    { name: 'notes', access: { update: noField }, type: 'json', admin: { description: 'Notes paid out or accepted, by denomination.' } },
    // Withdrawals from a quote (multi-currency engine): what the customer saw and approved. 'amount' is the account debit.
    { name: 'cashCurrency', access: { update: noField }, type: 'text', admin: { readOnly: true, description: 'Currency of the notes paid out.' } },
    { name: 'cashAmount', access: { update: noField }, type: 'number', admin: { readOnly: true, description: 'Notes paid out, in minor units of the cash currency.' } },
    { name: 'quote', access: { update: noField }, type: 'text', index: true, admin: { readOnly: true, description: 'The quote the customer approved (rate, fees and total).' } },
    { name: 'fees', access: { update: noField }, type: 'json', admin: { readOnly: true, description: 'Foreign exchange fee and ATM fee, in the account currency.' } },
    { name: 'ledgerReference', access: { update: noField }, type: 'text', index: true },
    { name: 'note', access: { update: noField }, type: 'text' },
  ],
}
