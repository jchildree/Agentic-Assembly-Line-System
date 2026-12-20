'use strict';

const wallet = require('../../storage/pg-wallet');
const { testPool, resetDb, ensureTenant } = require('./pg-test-support');

function makePgHarness() {
  let pool;
  return {
    enforcesOverdraft: true,
    idempotentDebit: true,
    async setup() {
      pool = testPool();
      await resetDb(pool);
    },
    async teardown() {
      await pool.end();
    },
    async ensureTenant(id) {
      await ensureTenant(pool, id);
    },
    credit(tenantId, opts) {
      return wallet.creditWallet(pool, tenantId, opts);
    },
    debit(tenantId, opts) {
      return wallet.debitWallet(pool, tenantId, opts);
    },
    balance(tenantId) {
      return wallet.balanceOf(pool, tenantId);
    },
    hasSufficient(tenantId, requiredUsd) {
      return wallet.hasSufficientBalance(pool, tenantId, requiredUsd);
    },
  };
}

module.exports = { makePgHarness };
