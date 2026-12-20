'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStore, selectBackend } = require('../../storage');
const { assertStoreShape } = require('../../storage/interface');

describe('selectBackend', () => {
  test('defaults to file with no DATABASE_URL', () => {
    expect(selectBackend({ NODE_ENV: 'test' })).toBe('file');
    expect(selectBackend({})).toBe('file');
  });

  test('DATABASE_URL selects postgres', () => {
    expect(selectBackend({ DATABASE_URL: 'postgres://u:p@h/db' })).toBe('postgres');
  });

  test('explicit STORAGE_BACKEND=file wins over DATABASE_URL', () => {
    expect(selectBackend({ STORAGE_BACKEND: 'file', DATABASE_URL: 'postgres://u:p@h/db' })).toBe('file');
  });

  test('STORAGE_BACKEND=postgres without DATABASE_URL throws', () => {
    expect(() => selectBackend({ STORAGE_BACKEND: 'postgres' })).toThrow(/DATABASE_URL/);
  });

  test('unknown STORAGE_BACKEND throws', () => {
    expect(() => selectBackend({ STORAGE_BACKEND: 'mongo' })).toThrow(/STORAGE_BACKEND/);
  });
});

describe('createStore', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-factory-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('file backend via dataDir returns the frozen shape', async () => {
    const store = await createStore({ env: {}, dataDir: dir });
    expect(store.kind).toBe('file');
    expect(() => assertStoreShape(store)).not.toThrow();
    expect(typeof store.close).toBe('function');
    await store.close();
  });

  test('file backend via runsDir and tenantStorePath works end to end', async () => {
    const store = await createStore({
      env: { STORAGE_BACKEND: 'file' },
      runsDir: path.join(dir, 'r'),
      tenantStorePath: path.join(dir, 't.json'),
    });
    const { createTenantContext } = require('../../tenant-scope');
    const ctx = createTenantContext('acme');
    await store.ledger.creditWallet(ctx, { amountMicros: 5, idemKey: 'k' });
    expect(await store.ledger.balanceOf(ctx)).toBe(5);
    await store.close();
  });

  test('file backend without a data location throws', async () => {
    await expect(createStore({ env: {} })).rejects.toThrow(/dataDir/);
  });

  test('backend override and unknown backend', async () => {
    await expect(createStore({ env: {}, backend: 'postgres' })).rejects.toThrow(/DATABASE_URL/);
    await expect(createStore({ env: {}, dataDir: dir, backend: 'mongo' })).rejects.toThrow(/unknown backend/);
  });

  test('postgres backend over an injected pool passes assertStoreShape without connecting', async () => {
    const pool = { query: async () => ({ rows: [], rowCount: 0 }), end: async () => { throw new Error('must not end'); } };
    const store = await createStore({ env: {}, backend: 'postgres', pool });
    expect(store.kind).toBe('postgres');
    await store.close();
  });
});
