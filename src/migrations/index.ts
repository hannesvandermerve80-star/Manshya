import * as migration_20261128_132249_initial from './20261128_132249_initial';

export const migrations = [
  {
    up: migration_20261128_132249_initial.up,
    down: migration_20261128_132249_initial.down,
    name: '20261128_132249_initial'
  },
];
