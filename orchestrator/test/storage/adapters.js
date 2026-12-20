'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createTenantContext } = require('../../tenant-scope');
const wallet = require('../../wallet');
const { readTenantLedger } = require('../../tenant-ledger');
const { createTenantStore } = require('../../tenant-store');
const { amountMicrosOf, markedUpMicrosOf } = require('../../ledger-micros');
const { toMicros, fromMicros } = require('../../money-math');

const MICRO = 1000000;

const hex = () => crypto.randomBytes(4).toString('hex');
const microsToUsd = micros => Number(fromMicros(micros));

const FLAT_CAPS = Object.freeze({
  debitBalanceEnforced: false,
  insufficientBalanceError: false,
  runStore: false,
  stripeResolution: true,
  relinkMovesCustomer: true,
});

const PG_CAPS = Object.freeze({
  debitBalanceEnforced: true,
  insufficientBalanceError: true,
  runStore: true,
  stripeResolution: true,
  relinkMovesCustomer: false,
});

function makeFlatFileAdapter() {
  const baseRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-flat-'));
  const tenantStore = createTenantStore(path.join(baseRunsDir, 'tenant-store.json'));
  return {
    kind: 'flat-file',
    caps: FLAT_CAPS,
    async newTenant(prefix) {
      return createTenantContext(prefix + hex());
    },
    async credit(ctx, { idemKey, amountMicros, stripeRef }) {
      return wallet.creditWalletMicros(baseRunsDir, ctx, { amountMicros, stripeRef, idemKey });
    },
    async debit(ctx, { idemKey, priceMicros, runId }) {
      return wallet.debitWalletMicros(
        baseRunsDir,
        ctx,
        { provider: 'test', model: 'test', tokensIn: 0, tokensOut: 0, providerCostMicros: priceMicros, runId, idemKey },
        1
      );
    },
    async balance(ctx) {
      return wallet.balanceOfMicros(baseRunsDir, ctx);
    },
    async ledgerRows(ctx) {
      return readTenantLedger(baseRunsDir, ctx).map(row =>
        row.kind === 'credit'
          ? { kind: 'credit', idemKey: row.idem_key || null, amountMicros: amountMicrosOf(row) }
          : { kind: 'debit', idemKey: row.idem_key || null, amountMicros: markedUpMicrosOf(row) }
      );
    },
    tenantStore: {
      linkCustomer: (customerId, tenantId) => tenantStore.linkCustomer(customerId, tenantId),
      resolveTenant: customerId => tenantStore.resolveTenant(customerId),
    },
    runStore: null,
    async close() {
      fs.rmSync(baseRunsDir, { recursive: true, force: true });
    },
  };
}

function makePgAdapter(pool) {
  const pgWallet = require('../../storage/pg-wallet');
  const { createPgTenantStore } = require('../../storage/pg-tenant-store');
  const runs = require('../../storage/runs-repository');
  const tenants = createPgTenantStore(pool);
  return {
    kind: 'pg',
    caps: PG_CAPS,
    async newTenant(prefix) {
      const ctx = createTenantContext(prefix + hex());
      await pool.query('INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING', [
        ctx.tenantId,
      ]);
      return ctx;
    },
    async credit(ctx, { idemKey, amountMicros, stripeRef }) {
      const usd = await pgWallet.creditWallet(pool, ctx.tenantId, {
        amountUsd: microsToUsd(amountMicros),
        stripeRef,
        idemKey,
      });
      return toMicros(usd);
    },
    async debit(ctx, { idemKey, priceMicros, runId }) {
      const usd = await pgWallet.debitWallet(pool, ctx.tenantId, {
        runId,
        idemKey,
        providerCostMicros: priceMicros,
        marginMultiplier: 1,
      });
      return toMicros(usd);
    },
    async balance(ctx) {
      return toMicros(await pgWallet.balanceOf(pool, ctx.tenantId));
    },
    async ledgerRows(ctx) {
      const res = await pool.query(
        'SELECT kind, idem_key, amount_micros::text AS amount_micros FROM ledger_entries WHERE tenant_id = $1 ORDER BY entry_id',
        [ctx.tenantId]
      );
      return res.rows.map(r => ({ kind: r.kind, idemKey: r.idem_key, amountMicros: Number(r.amount_micros) }));
    },
    tenantStore: {
      linkCustomer: (customerId, tenantId) => tenants.linkCustomer(customerId, tenantId),
      resolveTenant: customerId => tenants.resolveTenant(customerId),
    },
    runStore: {
      put: (ctx, { runId, state, snapshot }) => runs.upsertRunState(pool, ctx, runId, { state, snapshotPatch: snapshot }),
      get: (ctx, runId) => runs.getRunForTenant(pool, ctx, runId),
      list: async ctx => (await runs.listRunsForTenant(pool, ctx)).runs,
    },
    async close() {},
  };
}

module.exports = { makeFlatFileAdapter, makePgAdapter, FLAT_CAPS, PG_CAPS, MICRO };
