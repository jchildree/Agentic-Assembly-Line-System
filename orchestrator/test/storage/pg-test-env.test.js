'use strict';

const { selectTestBackend, openTestPool, REAL } = require('./pg-test-env');

describe('selectTestBackend', () => {
  test('throws loudly when TEST_DATABASE_URL is not set', () => {
    expect(() => selectTestBackend({})).toThrow(/TEST_DATABASE_URL/);
    expect(() => selectTestBackend({ TEST_DATABASE_URL: '' })).toThrow(/TEST_DATABASE_URL/);
  });

  test('a pg-mem flag never replaces a missing database', () => {
    expect(() => selectTestBackend({ STORAGE_TEST_PGMEM: '1' })).toThrow(/TEST_DATABASE_URL/);
  });

  test('TEST_DATABASE_URL selects real Postgres with ssl disabled by default', () => {
    const url = 'postgres://u:p@127.0.0.1:1/x';
    expect(selectTestBackend({ TEST_DATABASE_URL: url })).toEqual({
      kind: REAL,
      connectionString: url,
      ssl: 'disable',
    });
  });
});

describe('openTestPool', () => {
  test('an unreachable TEST_DATABASE_URL rejects loudly', async () => {
    const backend = selectTestBackend({ TEST_DATABASE_URL: 'postgres://u:p@127.0.0.1:1/x' });
    await expect(openTestPool(backend)).rejects.toThrow(/unreachable/);
  });
});
