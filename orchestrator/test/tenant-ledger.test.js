'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createTenantContext, TenantScopeError } = require('../tenant-scope');
const {
  appendTenantLedgerEntry,
  readTenantLedger,
} = require('../tenant-ledger');

describe('tenant-ledger', () => {
  let baseRunsDir;

  beforeEach(() => {
    baseRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenant-ledger-'));
  });

  afterEach(() => {
    fs.rmSync(baseRunsDir, { recursive: true, force: true });
  });

  test('append then read round-trips an entry with the correct tenant_id', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { event: 'run', cost: 5 });

    const rows = readTenantLedger(baseRunsDir, ctx);
    expect(rows).toHaveLength(1);
    expect(rows[0].event).toBe('run');
    expect(rows[0].cost).toBe(5);
    expect(rows[0].tenant_id).toBe('acme');
    expect(typeof rows[0].timestamp).toBe('string');
  });

  test('writes are scoped to baseRunsDir/<tenantId>', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { event: 'run' });

    const scoped = path.join(baseRunsDir, 'acme', 'ledger.jsonl');
    expect(fs.existsSync(scoped)).toBe(true);
  });

  test('cross-tenant isolation: tenant A never returns tenant B rows', () => {
    const a = createTenantContext('tenant-a');
    const b = createTenantContext('tenant-b');

    appendTenantLedgerEntry(baseRunsDir, a, { event: 'a-event' });
    appendTenantLedgerEntry(baseRunsDir, b, { event: 'b-event' });

    const rowsA = readTenantLedger(baseRunsDir, a);
    expect(rowsA).toHaveLength(1);
    expect(rowsA[0].event).toBe('a-event');
    expect(rowsA[0].tenant_id).toBe('tenant-a');

    const rowsB = readTenantLedger(baseRunsDir, b);
    expect(rowsB).toHaveLength(1);
    expect(rowsB[0].event).toBe('b-event');
    expect(rowsB[0].tenant_id).toBe('tenant-b');
  });

  test('defense in depth: stray cross-tenant row in the file is filtered out on read', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { event: 'mine' });

    // Inject a stray row from another tenant into acme's own ledger file.
    const scoped = path.join(baseRunsDir, 'acme', 'ledger.jsonl');
    fs.appendFileSync(
      scoped,
      JSON.stringify({ timestamp: new Date().toISOString(), tenant_id: 'evil', event: 'theirs' }) + '\n',
      'utf8'
    );

    const rows = readTenantLedger(baseRunsDir, ctx);
    expect(rows).toHaveLength(1);
    expect(rows[0].event).toBe('mine');
  });

  test('caller-supplied tenant_id cannot spoof the context tenant_id', () => {
    const ctx = createTenantContext('acme');
    appendTenantLedgerEntry(baseRunsDir, ctx, { event: 'run', tenant_id: 'evil' });

    const rows = readTenantLedger(baseRunsDir, ctx);
    expect(rows).toHaveLength(1);
    expect(rows[0].tenant_id).toBe('acme');
  });

  test('fail closed: invalid tenantContext throws TenantScopeError for append', () => {
    expect(() => appendTenantLedgerEntry(baseRunsDir, null, { event: 'x' }))
      .toThrow(TenantScopeError);
    expect(() => appendTenantLedgerEntry(baseRunsDir, undefined, { event: 'x' }))
      .toThrow(TenantScopeError);
    expect(() => appendTenantLedgerEntry(baseRunsDir, {}, { event: 'x' }))
      .toThrow(TenantScopeError);
  });

  test('fail closed: invalid tenantContext throws TenantScopeError for read', () => {
    expect(() => readTenantLedger(baseRunsDir, null)).toThrow(TenantScopeError);
    expect(() => readTenantLedger(baseRunsDir, undefined)).toThrow(TenantScopeError);
    expect(() => readTenantLedger(baseRunsDir, {})).toThrow(TenantScopeError);
  });

  test('fail closed: hand-built context with a traversal token throws TenantScopeError', () => {
    expect(() => appendTenantLedgerEntry(baseRunsDir, { tenantId: '../evil' }, { a: 1 }))
      .toThrow(TenantScopeError);
    expect(() => readTenantLedger(baseRunsDir, { tenantId: '../evil' }))
      .toThrow(TenantScopeError);
  });
});
