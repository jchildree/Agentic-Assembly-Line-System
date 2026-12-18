'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const wallet = require('../../wallet');
const { createTenantContext } = require('../../tenant-scope');

// The file wallet dedupes debits on idemKey but never rejects an overdraft
// (no balance check, by contract); the overdraft case is skipped here.
function makeFileHarness() {
  let dir;
  return {
    enforcesOverdraft: false,
    idempotentDebit: true,
    async setup() {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-contract-'));
    },
    async teardown() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
    async ensureTenant() {},
    async credit(tenantId, opts) {
      return wallet.creditWallet(dir, createTenantContext(tenantId), opts);
    },
    async debit(tenantId, { marginMultiplier, ...rest }) {
      return wallet.debitWallet(dir, createTenantContext(tenantId), rest, marginMultiplier);
    },
    async balance(tenantId) {
      return wallet.balanceOf(dir, createTenantContext(tenantId));
    },
    async hasSufficient(tenantId, requiredUsd) {
      return wallet.hasSufficientBalance(dir, createTenantContext(tenantId), requiredUsd);
    },
  };
}

module.exports = { makeFileHarness };
