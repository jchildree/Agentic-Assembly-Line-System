'use strict';

const fs = require('fs');
const path = require('path');

const tenantLedger = require('../tenant-ledger');
const wallet = require('../wallet');
const { createTenantStore } = require('../tenant-store');
const { createTenantContext, TenantScopeError } = require('../tenant-scope');
const { assertStoreShape } = require('./interface');

const LOCK_NAME = '.write.lock';
const DEFAULT_LOCK_TIMEOUT_MS = 5000;
const DEFAULT_LOCK_STALE_MS = 30000;
const SLEEP_CELL = new Int32Array(new SharedArrayBuffer(4));

function gate(tenantContext) {
  if (
    tenantContext == null ||
    typeof tenantContext !== 'object' ||
    typeof tenantContext.tenantId !== 'string'
  ) {
    throw new TenantScopeError('tenant context is required (fail closed)');
  }
  return createTenantContext(tenantContext.tenantId);
}

function withLock(lockDir, opts, fn) {
  fs.mkdirSync(lockDir, { recursive: true });
  const lockFile = path.join(lockDir, LOCK_NAME);
  const deadline = Date.now() + opts.lockTimeoutMs;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lockFile, 'wx'));
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let ageMs;
      try {
        ageMs = Date.now() - fs.statSync(lockFile).mtimeMs;
      } catch (statErr) {
        if (statErr.code === 'ENOENT') continue;
        throw statErr;
      }
      if (ageMs > opts.lockStaleMs) {
        fs.rmSync(lockFile, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error('storage lock timeout: ' + lockFile);
      }
      Atomics.wait(SLEEP_CELL, 0, 0, 5);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lockFile, { force: true });
  }
}

function createFileBackend({
  runsDir,
  tenantStorePath,
  lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
  lockStaleMs = DEFAULT_LOCK_STALE_MS,
} = {}) {
  if (typeof runsDir !== 'string' || runsDir.length === 0) {
    throw new Error('runsDir is required');
  }
  if (typeof tenantStorePath !== 'string' || tenantStorePath.length === 0) {
    throw new Error('tenantStorePath is required');
  }

  const opts = { lockTimeoutMs, lockStaleMs };
  const store = createTenantStore(tenantStorePath);
  const storeLockDir = path.dirname(tenantStorePath);
  const tenantLockDir = ctx => path.join(runsDir, ctx.tenantId);

  const ledger = {
    async creditWallet(tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
      const ctx = gate(tenantContext);
      const balanceMicros = withLock(tenantLockDir(ctx), opts, () =>
        wallet.creditWalletMicros(runsDir, ctx, { amountMicros, stripeRef, idemKey })
      );
      return { balanceMicros };
    },

    async debitWallet(tenantContext, args = {}) {
      const ctx = gate(tenantContext);
      const { marginMultiplier, ...cost } = args;
      return withLock(tenantLockDir(ctx), opts, () => {
        const replayed =
          typeof cost.idemKey === 'string' &&
          tenantLedger.readTenantLedger(runsDir, ctx).some(row => row && row.idem_key === cost.idemKey);
        const balanceMicros = wallet.debitWalletMicros(runsDir, ctx, cost, marginMultiplier);
        return { balanceMicros, replayed };
      });
    },

    async listDebits(tenantContext, { runId } = {}) {
      return tenantLedger
        .readTenantLedger(runsDir, gate(tenantContext))
        .filter(row => row && row.kind === 'debit' && row.run_id === runId);
    },

    async readTenantRows(tenantContext) {
      return tenantLedger.readTenantLedger(runsDir, gate(tenantContext));
    },

    async balanceOf(tenantContext) {
      return wallet.balanceOfMicros(runsDir, gate(tenantContext));
    },

    async hasSufficientBalance(tenantContext, requiredMicros) {
      return wallet.hasSufficientBalanceMicros(runsDir, gate(tenantContext), requiredMicros);
    },

    async appendLedger(tenantContext, entry) {
      const ctx = gate(tenantContext);
      withLock(tenantLockDir(ctx), opts, () =>
        tenantLedger.appendTenantLedgerEntry(runsDir, ctx, entry)
      );
    },

    async readLedger(tenantContext) {
      return tenantLedger.readTenantLedger(runsDir, gate(tenantContext));
    },

    async recordRun(tenantContext, { runId, status } = {}) {
      const ctx = gate(tenantContext);
      if (typeof runId !== 'string' || runId.length === 0) {
        throw new Error('runId is required (non-empty string)');
      }
      const runStatus = status || null;
      withLock(tenantLockDir(ctx), opts, () =>
        tenantLedger.appendTenantLedgerEntry(runsDir, ctx, {
          kind: 'run',
          run_id: runId,
          status: runStatus,
        })
      );
      return { runId, status: runStatus };
    },

    async listRuns(tenantContext) {
      return tenantLedger
        .readTenantLedger(runsDir, gate(tenantContext))
        .filter(row => row && row.kind === 'run')
        .map(row => ({ runId: row.run_id, status: row.status, timestamp: row.timestamp }));
    },
  };

  const tenants = {
    async resolveTenantByStripeCustomer(customerId) {
      return store.resolveTenant(customerId);
    },

    async upsertStripeCustomer(tenantContext, customerId) {
      const ctx = gate(tenantContext);
      return withLock(storeLockDir, opts, () => store.linkCustomer(customerId, ctx.tenantId));
    },

    async setTier(tenantContext, args = {}) {
      const ctx = gate(tenantContext);
      return withLock(storeLockDir, opts, () => store.setTier(ctx, args));
    },

    async tierOf(tenantContext) {
      return store.tierOf(gate(tenantContext).tenantId);
    },

    async customerIdFor(tenantContext) {
      return store.customerIdFor(gate(tenantContext).tenantId) || null;
    },
  };

  return assertStoreShape({ kind: 'file', ledger, tenants });
}

module.exports = { createFileBackend };
