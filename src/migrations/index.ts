import * as migration_20261128_132249_initial from './20261128_132249_initial';
import * as migration_20261129_033757_banking_ledger from './20261129_033757_banking_ledger';
import * as migration_20261129_085205_spec_features from './20261129_085205_spec_features';
import * as migration_20261129_135943_commitment_fee from './20261129_135943_commitment_fee';
import * as migration_20261130_183346_cards_cashout from './20261130_183346_cards_cashout';
import * as migration_20261201_051140_leaders from './20261201_051140_leaders';
import * as migration_20261201_053818_leader_slot from './20261201_053818_leader_slot';
import * as migration_20261201_213618_careers from './20261201_213618_careers';
import * as migration_20261202_063511_careers_selfie from './20261202_063511_careers_selfie';
import * as migration_20261202_220314_whatsapp from './20261202_220314_whatsapp';
import * as migration_20261204_042648_app_lock_push from './20261204_042648_app_lock_push';
import * as migration_20261206_050439_adjustment_approval from './20261206_050439_adjustment_approval';
import * as migration_20261206_050851_payout_approval from './20261206_050851_payout_approval';
import * as migration_20261206_081109_scheduled_transfers from './20261206_081109_scheduled_transfers';
import * as migration_20261206_081309_account_lock from './20261206_081309_account_lock';
import * as migration_20261206_081356_loan_applications from './20261206_081356_loan_applications';
import * as migration_20261207_215654_loans_interest from './20261207_215654_loans_interest';
import * as migration_20261208_060725_accounts_three_types from './20261208_060725_accounts_three_types';
import * as migration_20261210_194447_cards_controls from './20261210_194447_cards_controls';
import * as migration_20261210_212012_atm_network from './20261210_212012_atm_network';
import * as migration_20261211_062719_atm_resolution from './20261211_062719_atm_resolution';
import * as migration_20261211_203250_general_ledger from './20261211_203250_general_ledger';
import * as migration_20261212_092135_atm_cash_management from './20261212_092135_atm_cash_management';
import * as migration_20261212_095016_card_holds from './20261212_095016_card_holds';
import * as migration_20261212_111013_card_token_unique from './20261212_111013_card_token_unique';
import * as migration_20261212_121402_card_token_fingerprint from './20261212_121402_card_token_fingerprint';
import * as migration_20261212_152438_payment_holds from './20261212_152438_payment_holds';
import * as migration_20261212_153249_payment_gateway from './20261212_153249_payment_gateway';
import * as migration_20261212_154157_compliance from './20261212_154157_compliance';
import * as migration_20261212_155717_teller_cash from './20261212_155717_teller_cash';
import * as migration_20261213_050847_cash_send_beneficiaries from './20261213_050847_cash_send_beneficiaries';
import * as migration_20261213_140749_business_directors from './20261213_140749_business_directors';
import * as migration_20261214_130106_card_physical_order from './20261214_130106_card_physical_order';
import * as migration_20261217_143654_multi_currency from './20261217_143654_multi_currency';
import * as migration_20261217_151138_account_restrictions from './20261217_151138_account_restrictions';
import * as migration_20261218_064215_kyc_onboarding from './20261218_064215_kyc_onboarding';
import * as migration_20261218_071932_kyc_part2 from './20261218_071932_kyc_part2';
import * as migration_20261218_073601_atm_notes_10_200 from './20261218_073601_atm_notes_10_200';
import * as migration_20261218_080153_devices_login_events from './20261218_080153_devices_login_events';
import * as migration_20261218_084330_fraud_scoring from './20261218_084330_fraud_scoring';
import * as migration_20261218_182329_staff_mfa from './20261218_182329_staff_mfa';
import * as migration_20261218_204441_atm_fx_foundation from './20261218_204441_atm_fx_foundation';
import * as migration_20261218_212014_atm_cassettes from './20261218_212014_atm_cassettes';
import * as migration_20261218_214353_atm_fx_withdraw from './20261218_214353_atm_fx_withdraw';
import * as migration_20261218_233923_atm_global_reports from './20261218_233923_atm_global_reports';
import * as migration_20261219_072014_atm_integration from './20261219_072014_atm_integration';
import * as migration_20261219_102403_security_incidents from './20261219_102403_security_incidents';
import * as migration_20261219_115752_treasury_transfers from './20261219_115752_treasury_transfers';
import * as migration_20261219_163309_staff_roles_extra from './20261219_163309_staff_roles_extra';
import * as migration_20261219_170608_settlement_reconciliations from './20261219_170608_settlement_reconciliations';

export const migrations = [
  {
    up: migration_20261128_132249_initial.up,
    down: migration_20261128_132249_initial.down,
    name: '20261128_132249_initial',
  },
  {
    up: migration_20261129_033757_banking_ledger.up,
    down: migration_20261129_033757_banking_ledger.down,
    name: '20261129_033757_banking_ledger',
  },
  {
    up: migration_20261129_085205_spec_features.up,
    down: migration_20261129_085205_spec_features.down,
    name: '20261129_085205_spec_features',
  },
  {
    up: migration_20261129_135943_commitment_fee.up,
    down: migration_20261129_135943_commitment_fee.down,
    name: '20261129_135943_commitment_fee',
  },
  {
    up: migration_20261130_183346_cards_cashout.up,
    down: migration_20261130_183346_cards_cashout.down,
    name: '20261130_183346_cards_cashout',
  },
  {
    up: migration_20261201_051140_leaders.up,
    down: migration_20261201_051140_leaders.down,
    name: '20261201_051140_leaders',
  },
  {
    up: migration_20261201_053818_leader_slot.up,
    down: migration_20261201_053818_leader_slot.down,
    name: '20261201_053818_leader_slot',
  },
  {
    up: migration_20261201_213618_careers.up,
    down: migration_20261201_213618_careers.down,
    name: '20261201_213618_careers',
  },
  {
    up: migration_20261202_063511_careers_selfie.up,
    down: migration_20261202_063511_careers_selfie.down,
    name: '20261202_063511_careers_selfie',
  },
  {
    up: migration_20261202_220314_whatsapp.up,
    down: migration_20261202_220314_whatsapp.down,
    name: '20261202_220314_whatsapp',
  },
  {
    up: migration_20261204_042648_app_lock_push.up,
    down: migration_20261204_042648_app_lock_push.down,
    name: '20261204_042648_app_lock_push',
  },
  {
    up: migration_20261206_050439_adjustment_approval.up,
    down: migration_20261206_050439_adjustment_approval.down,
    name: '20261206_050439_adjustment_approval',
  },
  {
    up: migration_20261206_050851_payout_approval.up,
    down: migration_20261206_050851_payout_approval.down,
    name: '20261206_050851_payout_approval',
  },
  {
    up: migration_20261206_081109_scheduled_transfers.up,
    down: migration_20261206_081109_scheduled_transfers.down,
    name: '20261206_081109_scheduled_transfers',
  },
  {
    up: migration_20261206_081309_account_lock.up,
    down: migration_20261206_081309_account_lock.down,
    name: '20261206_081309_account_lock',
  },
  {
    up: migration_20261206_081356_loan_applications.up,
    down: migration_20261206_081356_loan_applications.down,
    name: '20261206_081356_loan_applications',
  },
  {
    up: migration_20261207_215654_loans_interest.up,
    down: migration_20261207_215654_loans_interest.down,
    name: '20261207_215654_loans_interest',
  },
  {
    up: migration_20261208_060725_accounts_three_types.up,
    down: migration_20261208_060725_accounts_three_types.down,
    name: '20261208_060725_accounts_three_types',
  },
  {
    up: migration_20261210_194447_cards_controls.up,
    down: migration_20261210_194447_cards_controls.down,
    name: '20261210_194447_cards_controls',
  },
  {
    up: migration_20261210_212012_atm_network.up,
    down: migration_20261210_212012_atm_network.down,
    name: '20261210_212012_atm_network',
  },
  {
    up: migration_20261211_062719_atm_resolution.up,
    down: migration_20261211_062719_atm_resolution.down,
    name: '20261211_062719_atm_resolution',
  },
  {
    up: migration_20261211_203250_general_ledger.up,
    down: migration_20261211_203250_general_ledger.down,
    name: '20261211_203250_general_ledger',
  },
  {
    up: migration_20261212_092135_atm_cash_management.up,
    down: migration_20261212_092135_atm_cash_management.down,
    name: '20261212_092135_atm_cash_management',
  },
  {
    up: migration_20261212_095016_card_holds.up,
    down: migration_20261212_095016_card_holds.down,
    name: '20261212_095016_card_holds',
  },
  {
    up: migration_20261212_111013_card_token_unique.up,
    down: migration_20261212_111013_card_token_unique.down,
    name: '20261212_111013_card_token_unique',
  },
  {
    up: migration_20261212_121402_card_token_fingerprint.up,
    down: migration_20261212_121402_card_token_fingerprint.down,
    name: '20261212_121402_card_token_fingerprint',
  },
  {
    up: migration_20261212_152438_payment_holds.up,
    down: migration_20261212_152438_payment_holds.down,
    name: '20261212_152438_payment_holds',
  },
  {
    up: migration_20261212_153249_payment_gateway.up,
    down: migration_20261212_153249_payment_gateway.down,
    name: '20261212_153249_payment_gateway',
  },
  {
    up: migration_20261212_154157_compliance.up,
    down: migration_20261212_154157_compliance.down,
    name: '20261212_154157_compliance',
  },
  {
    up: migration_20261212_155717_teller_cash.up,
    down: migration_20261212_155717_teller_cash.down,
    name: '20261212_155717_teller_cash',
  },
  {
    up: migration_20261213_050847_cash_send_beneficiaries.up,
    down: migration_20261213_050847_cash_send_beneficiaries.down,
    name: '20261213_050847_cash_send_beneficiaries',
  },
  {
    up: migration_20261213_140749_business_directors.up,
    down: migration_20261213_140749_business_directors.down,
    name: '20261213_140749_business_directors',
  },
  {
    up: migration_20261214_130106_card_physical_order.up,
    down: migration_20261214_130106_card_physical_order.down,
    name: '20261214_130106_card_physical_order',
  },
  {
    up: migration_20261217_143654_multi_currency.up,
    down: migration_20261217_143654_multi_currency.down,
    name: '20261217_143654_multi_currency',
  },
  {
    up: migration_20261217_151138_account_restrictions.up,
    down: migration_20261217_151138_account_restrictions.down,
    name: '20261217_151138_account_restrictions',
  },
  {
    up: migration_20261218_064215_kyc_onboarding.up,
    down: migration_20261218_064215_kyc_onboarding.down,
    name: '20261218_064215_kyc_onboarding',
  },
  {
    up: migration_20261218_071932_kyc_part2.up,
    down: migration_20261218_071932_kyc_part2.down,
    name: '20261218_071932_kyc_part2',
  },
  {
    up: migration_20261218_073601_atm_notes_10_200.up,
    down: migration_20261218_073601_atm_notes_10_200.down,
    name: '20261218_073601_atm_notes_10_200',
  },
  {
    up: migration_20261218_080153_devices_login_events.up,
    down: migration_20261218_080153_devices_login_events.down,
    name: '20261218_080153_devices_login_events',
  },
  {
    up: migration_20261218_084330_fraud_scoring.up,
    down: migration_20261218_084330_fraud_scoring.down,
    name: '20261218_084330_fraud_scoring',
  },
  {
    up: migration_20261218_182329_staff_mfa.up,
    down: migration_20261218_182329_staff_mfa.down,
    name: '20261218_182329_staff_mfa',
  },
  {
    up: migration_20261218_204441_atm_fx_foundation.up,
    down: migration_20261218_204441_atm_fx_foundation.down,
    name: '20261218_204441_atm_fx_foundation',
  },
  {
    up: migration_20261218_212014_atm_cassettes.up,
    down: migration_20261218_212014_atm_cassettes.down,
    name: '20261218_212014_atm_cassettes',
  },
  {
    up: migration_20261218_214353_atm_fx_withdraw.up,
    down: migration_20261218_214353_atm_fx_withdraw.down,
    name: '20261218_214353_atm_fx_withdraw',
  },
  {
    up: migration_20261218_233923_atm_global_reports.up,
    down: migration_20261218_233923_atm_global_reports.down,
    name: '20261218_233923_atm_global_reports',
  },
  {
    up: migration_20261219_072014_atm_integration.up,
    down: migration_20261219_072014_atm_integration.down,
    name: '20261219_072014_atm_integration',
  },
  {
    up: migration_20261219_102403_security_incidents.up,
    down: migration_20261219_102403_security_incidents.down,
    name: '20261219_102403_security_incidents',
  },
  {
    up: migration_20261219_115752_treasury_transfers.up,
    down: migration_20261219_115752_treasury_transfers.down,
    name: '20261219_115752_treasury_transfers',
  },
  {
    up: migration_20261219_163309_staff_roles_extra.up,
    down: migration_20261219_163309_staff_roles_extra.down,
    name: '20261219_163309_staff_roles_extra',
  },
  {
    up: migration_20261219_170608_settlement_reconciliations.up,
    down: migration_20261219_170608_settlement_reconciliations.down,
    name: '20261219_170608_settlement_reconciliations'
  },
];
