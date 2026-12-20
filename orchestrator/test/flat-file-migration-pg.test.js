'use strict';

const { makeTempRoot, writeFixture, EXPECTED_BEFORE } = require('./helpers/flat-file-fixture');
const { testPool, resetDb } = require('./helpers/pg-test-support');
const { main } = require('../../scripts/migrate-flat-files-to-pg');
const { createPgTarget } = require('../migration/pg-target');

const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDb('flat-file migration against real Postgres', () => {
  let pool;
  let fx;
  const sink = { write: () => true };

  beforeEach(async () => {
    pool = testPool();
    await resetDb(pool);
    fx = writeFixture(makeTempRoot('flatmig-pg-'));
  });
  afterEach(async () => { await pool.end(); });

  const run = (extra = []) => main(
    ['--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--mapping', fx.mapping, '--database-url', 'postgres://x', ...extra],
    { stdout: sink, env: {}, createTarget: async () => createPgTarget({ pool }) }
  );

  test('apply imports remapped rows, reconciles to zero drift, and is idempotent', async () => {
    expect(await run(['--apply'])).toBe(0);
    const bal = await pool.query(
      `SELECT SUM(CASE WHEN kind = 'credit' THEN amount_micros ELSE -amount_micros END)::text AS t, count(*)::int AS n
         FROM ledger_entries WHERE tenant_id = $1`, [fx.newId]);
    expect(Number(bal.rows[0].t)).toBe(EXPECTED_BEFORE);
    expect(bal.rows[0].n).toBe(4);
    const old = await pool.query("SELECT count(*)::int AS n FROM ledger_entries WHERE tenant_id = 'tenant-a'");
    expect(old.rows[0].n).toBe(0);
    const cust = await pool.query("SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id = 'cus_1'");
    expect(cust.rows[0].tenant_id).toBe(fx.newId);
    const tier = await pool.query('SELECT tier, tier_price_id FROM tenants WHERE tenant_id = $1', [fx.newId]);
    expect(tier.rows[0]).toEqual({ tier: 'active', tier_price_id: 'price_1' });
    const runs = await pool.query('SELECT state, total_cost_micros::text AS c FROM runs WHERE tenant_id = $1', [fx.newId]);
    expect(runs.rows).toEqual([{ state: 'PHASE_COMPLETE', c: '20000' }]);

    expect(await run(['--apply'])).toBe(0);
    const again = await pool.query('SELECT count(*)::int AS n FROM ledger_entries');
    expect(again.rows[0].n).toBe(4);
  });

  test('a pre-existing row with the same idem_key but a different amount shows as drift (exit 1)', async () => {
    await pool.query('INSERT INTO tenants (tenant_id) VALUES ($1)', [fx.newId]);
    await pool.query("INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key) VALUES ($1, 'credit', 999, 'evt-1')", [fx.newId]);
    expect(await run(['--apply'])).toBe(1);
  });

  test('dry-run against the database writes nothing', async () => {
    expect(await run([])).toBe(0);
    const n = await pool.query('SELECT (SELECT count(*) FROM ledger_entries)::int AS l, (SELECT count(*) FROM tenants)::int AS t');
    expect(n.rows[0]).toEqual({ l: 0, t: 0 });
  });

  test('a customer already bound to another tenant aborts the whole import', async () => {
    await pool.query("INSERT INTO tenants (tenant_id) VALUES ('u-other-0123456789')");
    await pool.query("INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ('cus_1', 'u-other-0123456789')");
    await expect(run(['--apply'])).rejects.toThrow(/already bound/);
    const n = await pool.query('SELECT count(*)::int AS n FROM ledger_entries');
    expect(n.rows[0].n).toBe(0);
  });

  test('assertSchema passes on the migrated schema', async () => {
    await expect(createPgTarget({ pool }).assertSchema()).resolves.toBeUndefined();
  });
});
