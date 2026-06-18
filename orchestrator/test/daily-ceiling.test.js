'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createTenantContext } = require('../tenant-scope');
const { appendTenantLedgerEntry } = require('../tenant-ledger');
const { spentToday, evaluateDailyCeiling } = require('../daily-ceiling');

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'daily-ceiling-'));
}

function rmTmpDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

describe('spentToday', () => {
  let baseRunsDir;

  beforeEach(() => {
    baseRunsDir = makeTmpDir();
  });

  afterEach(() => {
    rmTmpDir(baseRunsDir);
  });

  test('sums only TODAY debits', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, {
      kind: 'debit',
      marked_up_price_usd: 1.5,
      timestamp: '2026-06-18T01:00:00.000Z',
    });
    appendTenantLedgerEntry(baseRunsDir, ctx, {
      kind: 'debit',
      marked_up_price_usd: 2.0,
      timestamp: '2026-06-18T23:00:00.000Z',
    });
    appendTenantLedgerEntry(baseRunsDir, ctx, {
      kind: 'debit',
      marked_up_price_usd: 5.0,
      timestamp: '2026-06-17T12:00:00.000Z',
    });

    expect(spentToday(baseRunsDir, ctx, '2026-06-18T14:03:11.000Z')).toBe(3.5);
  });

  test('ignores credit rows', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, {
      kind: 'credit',
      amount_usd: 100,
      marked_up_price_usd: 100,
      timestamp: '2026-06-18T01:00:00.000Z',
    });
    appendTenantLedgerEntry(baseRunsDir, ctx, {
      kind: 'debit',
      marked_up_price_usd: 2.0,
      timestamp: '2026-06-18T05:00:00.000Z',
    });

    expect(spentToday(baseRunsDir, ctx, '2026-06-18T14:03:11.000Z')).toBe(2.0);
  });

  test('ignores rows with missing or non-string timestamp', () => {
    const ctx = createTenantContext('acme');
    // appendTenantLedgerEntry auto-injects an ISO timestamp, so to seed a row
    // with a missing/non-string timestamp we write the JSONL line directly.
    const dir = path.join(baseRunsDir, 'acme');
    fs.mkdirSync(dir, { recursive: true });
    const lines = [
      // missing timestamp -- ignored
      { kind: 'debit', marked_up_price_usd: 4.0, tenant_id: 'acme' },
      // non-string timestamp -- ignored
      { kind: 'debit', marked_up_price_usd: 7.0, timestamp: 12345, tenant_id: 'acme' },
      // valid today debit -- counted
      {
        kind: 'debit',
        marked_up_price_usd: 3.0,
        timestamp: '2026-06-18T05:00:00.000Z',
        tenant_id: 'acme',
      },
    ]
      .map(JSON.stringify)
      .join('\n');
    fs.writeFileSync(path.join(dir, 'ledger.jsonl'), lines + '\n', 'utf8');

    expect(spentToday(baseRunsDir, ctx, '2026-06-18T14:03:11.000Z')).toBe(3.0);
  });

  test('different tenant debits do not count', () => {
    const ctxA = createTenantContext('alpha');
    const ctxB = createTenantContext('bravo');
    appendTenantLedgerEntry(baseRunsDir, ctxB, {
      kind: 'debit',
      marked_up_price_usd: 9.0,
      timestamp: '2026-06-18T05:00:00.000Z',
    });

    expect(spentToday(baseRunsDir, ctxA, '2026-06-18T14:03:11.000Z')).toBe(0);
  });

  test('empty ledger returns 0', () => {
    const ctx = createTenantContext('acme');
    expect(spentToday(baseRunsDir, ctx, '2026-06-18T14:03:11.000Z')).toBe(0);
  });

  test('throws when nowIso is missing or empty', () => {
    const ctx = createTenantContext('acme');
    expect(() => spentToday(baseRunsDir, ctx)).toThrow();
    expect(() => spentToday(baseRunsDir, ctx, '')).toThrow();
  });
});

describe('evaluateDailyCeiling', () => {
  test('within ceiling', () => {
    const r = evaluateDailyCeiling({
      dailyCeilingUsd: 50,
      spentTodayUsd: 30,
      prospectiveUsd: 10,
    });
    expect(r).toEqual({
      proceed: true,
      projectedUsd: 40,
      ceilingUsd: 50,
      remainingUsd: 20,
      shortfallUsd: 0,
      reason: 'within_daily_ceiling',
    });
  });

  test('exactly at ceiling proceeds', () => {
    const r = evaluateDailyCeiling({
      dailyCeilingUsd: 50,
      spentTodayUsd: 20,
      prospectiveUsd: 30,
    });
    expect(r.proceed).toBe(true);
    expect(r.projectedUsd).toBe(50);
  });

  test('exceeds ceiling', () => {
    const r = evaluateDailyCeiling({
      dailyCeilingUsd: 50,
      spentTodayUsd: 45,
      prospectiveUsd: 10,
    });
    expect(r.proceed).toBe(false);
    expect(r.projectedUsd).toBe(55);
    expect(r.shortfallUsd).toBe(5);
    expect(r.reason).toBe('daily_ceiling_exceeded');
  });

  test('validation errors', () => {
    expect(() =>
      evaluateDailyCeiling({ dailyCeilingUsd: 0, spentTodayUsd: 0, prospectiveUsd: 0 })
    ).toThrow();
    expect(() =>
      evaluateDailyCeiling({ dailyCeilingUsd: 50, spentTodayUsd: -1, prospectiveUsd: 0 })
    ).toThrow();
    expect(() =>
      evaluateDailyCeiling({ dailyCeilingUsd: 50, spentTodayUsd: 0, prospectiveUsd: Infinity })
    ).toThrow();
  });

  test('float safety -- no drift', () => {
    const r = evaluateDailyCeiling({
      dailyCeilingUsd: 0.3,
      spentTodayUsd: 0.1,
      prospectiveUsd: 0.2,
    });
    expect(r.proceed).toBe(true);
    expect(r.projectedUsd).toBe(0.3);
  });
});
