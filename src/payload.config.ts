import { ATMs } from './collections/ATMs'
import { ATMTransactions } from './collections/ATMTransactions'
import { ATMSessions } from './collections/ATMSessions'
import fs from 'fs'
import path from 'path'
import { buildFigmaConfig } from '@payloadcms/figma'
import { buildConfig, type Config } from 'payload'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { en as adminLanguage } from '@payloadcms/translations/languages/en'
import { fileURLToPath } from 'url'
import { migrations } from './migrations'
import { Admins } from './collections/Admins'
import { roleOf } from './collections/banking-access'
import { Media } from './collections/Media'
import { Folders } from './collections/Folders'
import { Tags } from './collections/Tags'
import { Users } from './collections/Users'
import { Applications } from './collections/Applications'
import { ApplicationDocuments } from './collections/ApplicationDocuments'
import { SupportRequests } from './collections/SupportRequests'
import { OtpChallenges } from './collections/OtpChallenges'
import { Accounts } from './collections/Accounts'
import { Transactions } from './collections/Transactions'
import { Deposits } from './collections/Deposits'
import { CommitmentFees } from './collections/CommitmentFees'
import { WithdrawalRequests } from './collections/WithdrawalRequests'
import { Notifications } from './collections/Notifications'
import { Beneficiaries } from './collections/Beneficiaries'
import { BillPayments } from './collections/BillPayments'
import { ScheduledTransfers } from './collections/ScheduledTransfers'
import { LoanApplications } from './collections/LoanApplications'
import { Cards } from './collections/Cards'
import { Leaders } from './collections/Leaders'
import { WhatsappSessions } from './collections/WhatsappSessions'
import { PushSubscriptions } from './collections/PushSubscriptions'
import { careersCollections } from './collections/Careers'
import { openAllIfRequested, seedDraftVacancies } from './lib/careers-seed'
import { CashOutCodes } from './collections/CashOutCodes'
import { Adjustments } from './collections/Adjustments'
import { RiskFlags } from './collections/RiskFlags'
import { GlAccounts } from './collections/GlAccounts'
import { JournalEntries } from './collections/JournalEntries'
import { FxRates } from './collections/FxRates'
import { AccountRestrictions } from './collections/AccountRestrictions'
import { KycReviews } from './collections/KycReviews'
import { Devices } from './collections/Devices'
import { LoginEvents } from './collections/LoginEvents'
import { StaffSecurityEvents } from './collections/StaffSecurityEvents'
import { SecurityIncidents } from './collections/SecurityIncidents'
import { TreasuryTransfers } from './collections/TreasuryTransfers'
import { SettlementReconciliations } from './collections/SettlementReconciliations'
import { CashCurrencyPermissions } from './collections/CashCurrencyPermissions'
import { AtmFees } from './collections/AtmFees'
import { AtmQuotes } from './collections/AtmQuotes'
import { ensureAtmCashOpening, ensureGeneralLedger } from './lib/ledger'
import { ATMCashEvents } from './collections/ATMCashEvents'
import { Holds } from './collections/Holds'
import { CardTransactions } from './collections/CardTransactions'
import { GatewayMessages } from './collections/GatewayMessages'
import { SanctionsEntries } from './collections/SanctionsEntries'
import { ScreeningHits } from './collections/ScreeningHits'
import { ComplianceLog } from './collections/ComplianceLog'
import { TellerDrawers } from './collections/TellerDrawers'
import { TellerTransactions } from './collections/TellerTransactions'
import { prepareSqlite } from './lib/db-transactions'
import { isFigmaHosted } from './lib/hosting'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/**
 * The project runs in two modes:
 *  - Figma Make hosting: the platform injects FIGMA_* variables and supplies the
 *    database, storage and admin sign-in.
 *  - Standalone (local, Docker, any Node host): a local SQLite file (DATABASE_URL=file:...). A remote libSQL URL is not
 *    supported for money services: ledger postings need a transaction on one connection, so they refuse (503) there
 *    plus PAYLOAD_SECRET. Admin signs in with email and password.
 */
const onFigma = isFigmaHosted()

// In production the secret must come from the environment. Payload refuses to start
// without one, but the build step loads this file before any secret exists, so do not throw here.
const secret = process.env.PAYLOAD_SECRET || (process.env.NODE_ENV === 'production' ? undefined : 'development-only-secret-change-me')

const databaseUrl = process.env.DATABASE_URL || 'file:./data/manshya.db'
if (!onFigma && databaseUrl.startsWith('file:')) {
  // SQLite cannot create missing parent directories on first run.
  fs.mkdirSync(path.dirname(path.resolve(databaseUrl.slice('file:'.length))), { recursive: true })
}

const menuGroups = ['Banking operations', 'Compliance', 'Branch and teller', 'ATM network', 'Banking applications', 'Customer support', 'Finance', 'Treasury', 'Security', 'Website', 'Careers', 'Administration']
function byMenuGroup<T extends { admin?: { group?: unknown } }>(collections: T[]): T[] {
  const rank = (c: T) => { const i = menuGroups.indexOf(String(c.admin?.group ?? 'Administration')); return i === -1 ? menuGroups.length : i }
  return collections.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(x => x.c)
}

const baseConfig: Omit<Config, 'db' | 'editor' | 'secret'> = {
  admin: {
    user: Admins.slug,
    constrainWidth: true,
    // Built-in avatar: Gravatar would send a hash of each staff email to a third party (and the CSP blocks it).
    avatar: 'default',
    // Manshya back office: brand theme, logo and sign-in notice (src/components/admin).
    components: {
      graphics: { Logo: '/components/admin/Logo#Logo', Icon: '/components/admin/Icon#Icon' },
      beforeLogin: ['/components/admin/LoginNotice#LoginNotice'],
    },
    meta: {
      titleSuffix: ' · Manshya back office',
      robots: 'noindex, nofollow',
      icons: [
        { rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', url: '/favicon-32.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', url: '/apple-touch-icon.png' },
      ],
    },
    dashboard: {
      widgets: [
        { slug: 'manshya-welcome', label: 'Welcome', Component: '/components/admin/widgets/Welcome#WelcomeWidget', minWidth: 'large' },
        { slug: 'manshya-work', label: 'Open work', Component: '/components/admin/widgets/WorkQueue#WorkQueueWidget', minWidth: 'medium' },
        { slug: 'manshya-status', label: 'System status', Component: '/components/admin/widgets/SystemStatus#SystemStatusWidget', minWidth: 'small', maxWidth: 'medium' },
      ],
      // Greeting first, then the work waiting, then (for roles that run money services) the service status.
      // Each staff member can still rearrange their own dashboard; this is the starting layout.
      defaultLayout: ({ req }) => {
        const role = roleOf(req)
        const runsMoney = role === 'super-admin' || role === 'operations' || role === 'compliance'
        return [
          { widgetSlug: 'manshya-welcome', width: 'full' },
          { widgetSlug: 'manshya-work', width: runsMoney ? 'large' : 'full' },
          ...(runsMoney ? [{ widgetSlug: 'manshya-status', width: 'small' } as const] : []),
          { widgetSlug: 'activity', width: 'full' },
          { widgetSlug: 'collections', width: 'full' },
        ]
      },
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  i18n: {
    fallbackLanguage: 'en',
    supportedLanguages: { 'en': adminLanguage },
  },
  // Menu groups appear in this order (stable within a group): the day-to-day banking work first, administration last.
  collections: byMenuGroup([Admins, Media, Folders, Tags, Users, Applications, ApplicationDocuments, SupportRequests, OtpChallenges, Accounts, Transactions, Deposits, CommitmentFees, WithdrawalRequests, Notifications, Beneficiaries, BillPayments, Cards, CashOutCodes, ATMs, ATMTransactions, ATMSessions, ATMCashEvents, Holds, CardTransactions, GatewayMessages, SanctionsEntries, ScreeningHits, ComplianceLog, TellerDrawers, TellerTransactions, Leaders, WhatsappSessions, PushSubscriptions, ...careersCollections, Adjustments, RiskFlags, ScheduledTransfers, LoanApplications, GlAccounts, JournalEntries, FxRates, AccountRestrictions, KycReviews, Devices, LoginEvents, StaffSecurityEvents, SecurityIncidents, TreasuryTransfers, SettlementReconciliations, CashCurrencyPermissions, AtmFees, AtmQuotes]),
  onInit: async payload => {
    // First: SQLite in WAL mode with a busy timeout, before anything writes.
    await prepareSqlite(payload, databaseUrl)
    // Chart of accounts, then the one-time cut-over of existing balances onto the general ledger. It needs a database
    // with transactions; without one it refuses and logs, and money services stay unavailable (see inLedgerTransaction).
    try { await ensureGeneralLedger(payload) } catch (error) { payload.logger.error(`[gl] general ledger not ready: ${error instanceof Error ? error.message : 'unknown error'}`) }
    // After the general ledger: bring the notes already in ATM cassettes onto cash in ATMs (1020), once.
    try { await ensureAtmCashOpening(payload) } catch (error) { payload.logger.error(`[gl] ATM cash not on the ledger: ${error instanceof Error ? error.message : 'unknown error'}`) }
    await seedDraftVacancies(payload)
    await openAllIfRequested(payload)
    // Optional first super-admin from ADMIN_EMAIL / ADMIN_PASSWORD. Created only if no admin with that email exists; never overwritten.
    const email = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase(), password = process.env.ADMIN_PASSWORD ?? ''
    if (!email || password.length < 12) return
    try {
      const existing = await payload.count({ collection: 'admins', overrideAccess: true, where: { email: { equals: email } } })
      if (existing.totalDocs) return
      await payload.create({ collection: 'admins', overrideAccess: true, data: { email, password, role: 'super-admin' } })
      payload.logger.info('[admin] first super admin created from ADMIN_EMAIL')
    } catch (error) { payload.logger.error(`[admin] could not create admin: ${error instanceof Error ? error.message : 'unknown error'}`) }
  },
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  localization: {
    locales: [{ code: 'en', label: 'English' }],
    fallback: true,
    defaultLocale: 'en',
  },
  plugins: [mcpPlugin({})],
}

export default onFigma
  ? buildFigmaConfig({ ...baseConfig, figma: {} })
  : buildConfig({
      ...baseConfig,
      secret: secret as string,
      // Payload's own transactions stay off (several hooks write without passing their request). Ledger postings open
      // their own database transaction instead: see inSqliteTransaction in src/lib/db-transactions.ts.
      db: sqliteAdapter({ client: { url: databaseUrl }, prodMigrations: migrations }),
      editor: lexicalEditor(),
    })
