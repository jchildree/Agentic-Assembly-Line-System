'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildDebitIdemKey, nextDebitOrdinal, lastDebitOrdinalIfPhase } = require('../debit-key');
const { createFileBackend } = require('../storage/file-backend');
const { createTenantContext } = require('../tenant-scope');
const { spentToday } = require('../daily-ceiling');

describe('buildDebitIdemKey', () => {
  test('joins runId, phase and ordinal with colons and keeps runId as the prefix', () => {
    const key = buildDebitIdemKey({ runId: 'run-a1', phase: 'build-ai', ordinal: 1 });
    expect(key).toBe('run-a1:build-ai:1');
    expect(key.startsWith('run-a1')).toBe(true);
  });

  test('rejects a runId or phase that contains the separator', () => {
    expect(() => buildDebitIdemKey({ runId: 'run:x', phase: 'build-ai', ordinal: 1 })).toThrow(/runId/);
    expect(() => buildDebitIdemKey({ runId: 'run-a1', phase: 'build:ai', ordinal: 1 })).toThrow(/phase/);
  });

  test('rejects an empty runId and a non-positive or non-integer ordinal', () => {
    expect(() => buildDebitIdemKey({ runId: '', phase: 'qa-ai', ordinal: 1 })).toThrow(/runId/);
    expect(() => buildDebitIdemKey({ runId: 'r', phase: 'qa-ai', ordinal: 0 })).toThrow(/ordinal/);
    expect(() => buildDebitIdemKey({ runId: 'r', phase: 'qa-ai', ordinal: 1.5 })).toThrow(/ordinal/);
  });
});

describe('nextDebitOrdinal', () => {
  test('returns 1 when the ledger has no debit for this run and phase', () => {
    expect(nextDebitOrdinal([], 'run-a1', 'build-ai')).toBe(1);
  });

  test('returns max existing ordinal plus one for the same run and phase', () => {
    const rows = [
      { kind: 'debit', idem_key: 'run-a1:build-ai:1' },
      { kind: 'debit', idem_key: 'run-a1:build-ai:2' },
    ];
    expect(nextDebitOrdinal(rows, 'run-a1', 'build-ai')).toBe(3);
  });

  test('ignores other phases, other runs, credits, legacy rows and run ids that share a prefix', () => {
    const rows = [
      { kind: 'debit', idem_key: 'run-a1:qa-ai:4' },
      { kind: 'debit', idem_key: 'run-a10:build-ai:7' },
      { kind: 'debit', idem_key: 'run-a1:build-ai:1' },
      { kind: 'credit', idem_key: 'run-a1:build-ai:9' },
      { kind: 'debit' },
      null,
    ];
    expect(nextDebitOrdinal(rows, 'run-a1', 'build-ai')).toBe(2);
  });
});

describe('lastDebitOrdinalIfPhase', () => {
  test('returns the ordinal only when the latest debit of the run is for that phase', () => {
    const rows = [
      { kind: 'debit', idem_key: 'run-a1:input-ai:1' },
      { kind: 'debit', idem_key: 'run-a1:build-ai:1' },
    ];
    expect(lastDebitOrdinalIfPhase(rows, 'run-a1', 'build-ai')).toBe(1);
    expect(lastDebitOrdinalIfPhase(rows, 'run-a1', 'qa-ai')).toBeNull();
    expect(lastDebitOrdinalIfPhase(rows, 'run-a1', 'input-ai')).toBeNull();
    expect(lastDebitOrdinalIfPhase([], 'run-a1', 'build-ai')).toBeNull();
  });
});

describe('file backend debit surface', () => {
  let dir, store, ctx;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-fb-'));
    store = createFileBackend({ runsDir: dir, tenantStorePath: path.join(dir, 'tenants.json') });
    ctx = createTenantContext('fb-tenant');
    await store.ledger.creditWallet(ctx, { amountMicros: 10000000, idemKey: 'seed' });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const base = { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostMicros: 1000000, priorCumulativeMicros: 0, marginMultiplier: 1 };

  test('replayed key reports replayed true and writes one row', async () => {
    const args = { ...base, runId: 'run-a1', idemKey: 'run-a1:build-ai:1' };
    const a = await store.ledger.debitWallet(ctx, args);
    const b = await store.ledger.debitWallet(ctx, args);
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.balanceMicros).toBe(a.balanceMicros);
    expect(await store.ledger.listDebits(ctx, { runId: 'run-a1' })).toHaveLength(1);
  });

  test('spentToday sums today debit rows from the store', async () => {
    await store.ledger.debitWallet(ctx, { ...base, runId: 'run-a1', idemKey: 'run-a1:input-ai:1' });
    const rows = await store.ledger.readTenantRows(ctx);
    expect(spentToday(rows, new Date().toISOString())).toBe(1000000);
  });

  test('the file backend telescopes the margin over priorCumulativeMicros', async () => {
    const { applyMargin } = require('../money-math');
    await store.ledger.debitWallet(ctx, { ...base, runId: 'r', idemKey: 'r:input-ai:1', providerCostMicros: 75000, marginMultiplier: 1.37 });
    await store.ledger.debitWallet(ctx, { ...base, runId: 'r', idemKey: 'r:build-ai:1', providerCostMicros: 3000, priorCumulativeMicros: 75000, marginMultiplier: 1.37 });
    const rows = await store.ledger.listDebits(ctx, { runId: 'r' });
    expect(rows.reduce((a, r) => a + r.marked_up_price_micros, 0)).toBe(applyMargin(78000, 1.37));
  });
});
