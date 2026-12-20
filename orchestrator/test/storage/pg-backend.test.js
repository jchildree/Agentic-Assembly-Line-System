'use strict';

const { defineStoreContract } = require('./store-contract');
const { createStore } = require('../../storage');
const { testPool, resetDb } = require('../helpers/pg-test-support');

const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

if (process.env.TEST_DATABASE_URL) {
  defineStoreContract('postgres', async () => {
    const pool = testPool();
    await resetDb(pool);
    const backend = await createStore({ backend: 'postgres', pool });
    return { backend, cleanup: async () => { await pool.end(); } };
  });
} else {
  describe('storage contract: postgres', () => {
    test.skip('skipped without TEST_DATABASE_URL', () => {});
  });
}

describeIfDb('pg backend specifics', () => {
  let pool;
  let store;

  beforeEach(async () => {
    pool = testPool();
    await resetDb(pool);
    store = await createStore({ backend: 'postgres', pool });
  });

  afterEach(async () => {
    await pool.end();
  });

  test('concurrent duplicate credit idemKey credits exactly once', async () => {
    const { createTenantContext } = require('../../tenant-scope');
    const ctx = createTenantContext('acme');
    await Promise.all(
      Array.from({ length: 8 }, () => store.ledger.creditWallet(ctx, { amountMicros: 2000000, idemKey: 'race' }))
    );
    expect(await store.ledger.balanceOf(ctx)).toBe(2000000);
  });

  test('close on an injected pool does not end it', async () => {
    await store.close();
    const { rows } = await pool.query('SELECT 1 AS one');
    expect(rows[0].one).toBe(1);
  });
});
