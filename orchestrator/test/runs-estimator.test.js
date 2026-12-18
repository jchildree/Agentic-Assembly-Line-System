'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const wallet = require('../wallet');
const { appendTenantLedgerEntry } = require('../tenant-ledger');
const { createTenantContext } = require('../tenant-scope');
const { avgRunCost, runsRemaining, avgRunCostFromRows, runsRemainingFromMicros } = require('../runs-estimator');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'runs-estimator-'));
}

describe('runs-estimator', () => {
  let baseRunsDir;
  let ctx;

  beforeEach(() => {
    baseRunsDir = makeTempDir();
    ctx = createTenantContext('acme');
  });

  afterEach(() => {
    fs.rmSync(baseRunsDir, { recursive: true, force: true });
  });

  describe('avgRunCost', () => {
    test('new tenant with no debit history returns the fleet default', () => {
      expect(avgRunCost(baseRunsDir, ctx, 10)).toBe(10);
    });

    test('mean of per-run sums, not mean of individual rows', () => {
      // r1 total 4.00, r2 total 6.00 -> mean of per-run = 5.00
      wallet.debitWallet(
        baseRunsDir,
        ctx,
        { idemKey: 'k1', providerCostUsd: 4, runId: 'r1' },
        1
      );
      wallet.debitWallet(
        baseRunsDir,
        ctx,
        { idemKey: 'k2', providerCostUsd: 6, runId: 'r2' },
        1
      );
      expect(avgRunCost(baseRunsDir, ctx, 99)).toBe(5);
    });

    test('multiple debit rows sharing one run_id aggregate into a single run cost', () => {
      // two rows 1.50 + 1.50 under r1 = one run costing 3.00 -> avg 3.00
      wallet.debitWallet(
        baseRunsDir,
        ctx,
        { idemKey: 'k3', providerCostUsd: 1.5, runId: 'r1' },
        1
      );
      wallet.debitWallet(
        baseRunsDir,
        ctx,
        { idemKey: 'k4', providerCostUsd: 1.5, runId: 'r1' },
        1
      );
      expect(avgRunCost(baseRunsDir, ctx, 99)).toBe(3);
    });

    test('debit rows with null or empty run_id are excluded; falls back to fleet default', () => {
      appendTenantLedgerEntry(baseRunsDir, ctx, {
        kind: 'debit',
        marked_up_price_usd: 5,
        run_id: null,
      });
      appendTenantLedgerEntry(baseRunsDir, ctx, {
        kind: 'debit',
        marked_up_price_usd: 7,
        run_id: '',
      });
      expect(avgRunCost(baseRunsDir, ctx, 12)).toBe(12);
    });

    test('throws when fleetDefaultRunCost is negative', () => {
      expect(() => avgRunCost(baseRunsDir, ctx, -1)).toThrow();
    });

    test('throws when fleetDefaultRunCost is not a number', () => {
      expect(() => avgRunCost(baseRunsDir, ctx, 'nope')).toThrow();
    });
  });

  describe('runsRemaining', () => {
    test('new tenant: floor(balance / fleetDefault) -- credit 100, default 10 -> 10', () => {
      wallet.creditWallet(baseRunsDir, ctx, { amountUsd: 100, idemKey: 'c1' });
      expect(runsRemaining(baseRunsDir, ctx, 10)).toBe(10);
    });

    test('two completed runs avg 5.00, balance 25.00 -> 5 runs', () => {
      wallet.creditWallet(baseRunsDir, ctx, { amountUsd: 35, idemKey: 'c1' });
      wallet.debitWallet(baseRunsDir, ctx, { idemKey: 'k5', providerCostUsd: 4, runId: 'r1' }, 1);
      wallet.debitWallet(baseRunsDir, ctx, { idemKey: 'k6', providerCostUsd: 6, runId: 'r2' }, 1);
      // balance = 35 - 4 - 6 = 25, avg = 5 -> 5
      expect(runsRemaining(baseRunsDir, ctx, 99)).toBe(5);
    });

    test('balance 0 returns 0', () => {
      expect(runsRemaining(baseRunsDir, ctx, 10)).toBe(0);
    });

    test('avg 0 (fleetDefault 0, no history) returns 0, no Infinity', () => {
      wallet.creditWallet(baseRunsDir, ctx, { amountUsd: 100, idemKey: 'c1' });
      expect(runsRemaining(baseRunsDir, ctx, 0)).toBe(0);
    });
  });
});

describe('pure estimator helpers (store-fed)', () => {
  test('avgRunCostFromRows falls back to the fleet default with no attributable runs', () => {
    expect(avgRunCostFromRows([], 0.5)).toBe(0.5);
    expect(avgRunCostFromRows([{ kind: 'credit', amount_micros: 10000000 }], 0.5)).toBe(0.5);
  });

  test('avgRunCostFromRows averages per-run debit totals from micro rows', () => {
    const rows = [
      { kind: 'debit', run_id: 'r1', marked_up_price_micros: 1000000 },
      { kind: 'debit', run_id: 'r1', marked_up_price_micros: 1000000 },
      { kind: 'debit', run_id: 'r2', marked_up_price_micros: 4000000 },
    ];
    expect(avgRunCostFromRows(rows, 0.5)).toBe(3);
  });

  test('avgRunCostFromRows still reads the legacy marked_up_micros and USD fields', () => {
    expect(avgRunCostFromRows([{ kind: 'debit', run_id: 'm1', marked_up_micros: 2000000 }], 0.5)).toBe(2);
    expect(avgRunCostFromRows([{ kind: 'debit', run_id: 'u1', marked_up_price_usd: 3 }], 0.5)).toBe(3);
  });

  test('avgRunCostFromRows rejects a bad fleet default', () => {
    expect(() => avgRunCostFromRows([], -1)).toThrow();
  });

  test('runsRemainingFromMicros floors balance over average and guards zero', () => {
    expect(runsRemainingFromMicros(10000000, 3)).toBe(3);
    expect(runsRemainingFromMicros(10000000, 0)).toBe(0);
    expect(runsRemainingFromMicros(0, 3)).toBe(0);
    expect(runsRemainingFromMicros(-1000000, 3)).toBe(0);
  });
});
