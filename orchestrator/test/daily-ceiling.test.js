'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createTenantContext } = require('../tenant-scope');
const { appendTenantLedgerEntry, readTenantLedger } = require('../tenant-ledger');
const { spentToday, evaluateDailyCeiling } = require('../daily-ceiling');

const NOW = '2026-06-18T14:03:11.000Z';

describe('spentToday', () => {
  let baseRunsDir;

  beforeEach(() => {
    baseRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-ceiling-'));
  });

  afterEach(() => {
    fs.rmSync(baseRunsDir, { recursive: true, force: true });
  });

  test('sums only TODAY debits in micros', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'debit', marked_up_price_micros: 1500000, timestamp: '2026-06-18T01:00:00.000Z' });
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'debit', marked_up_price_micros: 2000000, timestamp: '2026-06-18T23:00:00.000Z' });
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'debit', marked_up_price_micros: 5000000, timestamp: '2026-06-17T12:00:00.000Z' });
    expect(spentToday(readTenantLedger(baseRunsDir, ctx), NOW)).toBe(3500000);
  });

  test('legacy USD rows and the marked_up_micros field both count', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'debit', marked_up_price_usd: 0.5, timestamp: '2026-06-18T01:00:00.000Z' });
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'debit', marked_up_micros: 250000, timestamp: '2026-06-18T02:00:00.000Z' });
    expect(spentToday(readTenantLedger(baseRunsDir, ctx), NOW)).toBe(750000);
  });

  test('ignores credit rows', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'credit', amount_micros: 100000000, marked_up_price_micros: 100000000, timestamp: '2026-06-18T01:00:00.000Z' });
    appendTenantLedgerEntry(baseRunsDir, ctx, { kind: 'debit', marked_up_price_micros: 2000000, timestamp: '2026-06-18T05:00:00.000Z' });
    expect(spentToday(readTenantLedger(baseRunsDir, ctx), NOW)).toBe(2000000);
  });

  test('ignores rows with missing or non-string timestamp', () => {
    const ctx = createTenantContext('acme');
    const dir = path.join(baseRunsDir, 'acme');
    fs.mkdirSync(dir, { recursive: true });
    const lines = [
      { kind: 'debit', marked_up_price_micros: 4000000, tenant_id: 'acme' },
      { kind: 'debit', marked_up_price_micros: 7000000, timestamp: 12345, tenant_id: 'acme' },
      { kind: 'debit', marked_up_price_micros: 3000000, timestamp: '2026-06-18T05:00:00.000Z', tenant_id: 'acme' },
    ].map(JSON.stringify).join('\n');
    fs.writeFileSync(path.join(dir, 'ledger.jsonl'), lines + '\n', 'utf8');
    expect(spentToday(readTenantLedger(baseRunsDir, ctx), NOW)).toBe(3000000);
  });

  test('different tenant debits do not count; empty ledger is 0', () => {
    const ctxA = createTenantContext('alpha');
    const ctxB = createTenantContext('bravo');
    expect(spentToday(readTenantLedger(baseRunsDir, ctxA), NOW)).toBe(0);
    appendTenantLedgerEntry(baseRunsDir, ctxB, { kind: 'debit', marked_up_price_micros: 9000000, timestamp: '2026-06-18T05:00:00.000Z' });
    expect(spentToday(readTenantLedger(baseRunsDir, ctxA), NOW)).toBe(0);
  });

  test('throws when nowIso is missing or empty', () => {
    const ctx = createTenantContext('acme');
    expect(() => spentToday([])).toThrow();
    expect(() => spentToday([], '')).toThrow();
  });
});

describe('evaluateDailyCeiling', () => {
  test('within ceiling', () => {
    expect(evaluateDailyCeiling({ dailyCeilingMicros: 50000000, spentTodayMicros: 30000000, prospectiveMicros: 10000000 })).toEqual({
      proceed: true,
      projectedMicros: 40000000,
      ceilingMicros: 50000000,
      remainingMicros: 20000000,
      shortfallMicros: 0,
      reason: 'within_daily_ceiling',
    });
  });

  test('exactly at ceiling proceeds; one micro over blocks', () => {
    expect(evaluateDailyCeiling({ dailyCeilingMicros: 50000000, spentTodayMicros: 20000000, prospectiveMicros: 30000000 }).proceed).toBe(true);
    const r = evaluateDailyCeiling({ dailyCeilingMicros: 50000000, spentTodayMicros: 45000000, prospectiveMicros: 5000001 });
    expect(r.proceed).toBe(false);
    expect(r.shortfallMicros).toBe(1);
    expect(r.reason).toBe('daily_ceiling_exceeded');
  });

  test('throws on invalid inputs', () => {
    expect(() => evaluateDailyCeiling({ dailyCeilingMicros: 0, spentTodayMicros: 0, prospectiveMicros: 0 })).toThrow();
    expect(() => evaluateDailyCeiling({ dailyCeilingMicros: 1, spentTodayMicros: -1, prospectiveMicros: 0 })).toThrow();
    expect(() => evaluateDailyCeiling({ dailyCeilingMicros: 1, spentTodayMicros: 0, prospectiveMicros: 0.5 })).toThrow();
  });
});
