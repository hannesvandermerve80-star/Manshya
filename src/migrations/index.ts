import * as migration_20261128_132249_initial from './20261128_132249_initial';
import * as migration_20261129_033757_banking_ledger from './20261129_033757_banking_ledger';
import * as migration_20261129_085205_spec_features from './20261129_085205_spec_features';
import * as migration_20261129_135943_commitment_fee from './20261129_135943_commitment_fee';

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
    name: '20261129_135943_commitment_fee'
  },
];
