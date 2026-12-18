'use strict';

const fs = require('fs');
const path = require('path');

const { makeTempRoot } = require('./helpers/flat-file-fixture');
const { Pool } = require('pg');
const { createPool } = require('../storage/pg-pool');
const { resetDb } = require('./helpers/pg-test-support');
const { main } = require('../../scripts/migrate-flat-files-to-pg');
const { createPgTarget } = require('../migration/pg-target');
const { balanceOfMicros } = require('../wallet');
const { createTenantContext } = require('../tenant-scope');

const NEW_ALPHA = 'u-alpha-0123456789';
const NEW_BETA = 'u-beta-abcdef0123';

const ROWS = {
  alpha: [
    { timestamp: '2026-12-01T00:00:00.000Z', kind: 'credit', amount_micros: 12000000, stripe_ref: 'ch_a1', idem_key: 'evt-a1' },
    { timestamp: '2026-12-01T00:01:00.000Z', kind: 'credit', amount_micros: 2500000, stripe_ref: 'ch_a2', idem_key: 'evt-a2' },
    { timestamp: '2026-12-01T00:02:00.000Z', kind: 'debit', provider: 'claude', model: 'm', tokens_in: 100, tokens_out: 50, provider_cost_micros: 1300000, marked_up_micros: 1500000, run_id: 'run-a1', idem_key: 'run-a1:qa:1' },
    { timestamp: '2026-12-01T00:03:00.000Z', kind: 'debit', provider: 'openai', model: 'g', tokens_in: 10, tokens_out: 5, provider_cost_micros: 200000, marked_up_micros: 250000, run_id: 'run-a2', idem_key: 'run-a2:qa:1' },
    { runId: 'run-a1', projectSlug: 'p', outcome: 'ok', totalUsd: 3.33 },
  ],
  beta: [
    { timestamp: '2026-12-02T00:00:00.000Z', kind: 'credit', amount_micros: 5000000, stripe_ref: 'ch_b1', idem_key: 'evt-b1' },
    { timestamp: '2026-12-02T00:01:00.000Z', kind: 'debit', provider: 'gemini', model: 'g', tokens_in: 5, tokens_out: 5, provider_cost_micros: 900000, marked_up_micros: 1100000, run_id: 'run-b1', idem_key: 'run-b1:qa:1' },
  ],
};
const EXPECTED = { alpha: 12750000, beta: 3900000 };

function seed() {
  const root = makeTempRoot('case4-');
  const runs = path.join(root, 'runs');
  for (const [tenant, rows] of Object.entries(ROWS)) {
    fs.mkdirSync(path.join(runs, tenant), { recursive: true });
    fs.writeFileSync(path.join(runs, tenant, 'ledger.jsonl'), rows.map(r => JSON.stringify({ ...r, tenant_id: tenant })).join('\n') + '\n');
  }
  const tenantStore = path.join(root, 'tenant-store.json');
  fs.writeFileSync(tenantStore, JSON.stringify({
    byCustomer: { cus_a: 'alpha', cus_b: 'beta' },
    tiers: { alpha: { status: 'active', priceId: 'price_1', updatedAt: '2026-12-02T00:00:00.000Z' } },
  }));
  const mapping = path.join(root, 'mapping.json');
  fs.writeFileSync(mapping, JSON.stringify({ tenants: { alpha: NEW_ALPHA, beta: NEW_BETA } }));
  return { root, runs, tenantStore, mapping };
}

const SCHEMA = 'case4_drift';

// A private schema keeps this file independent of other suites that TRUNCATE the shared test database.
function schemaPool() {
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', '-c search_path=' + SCHEMA);
  return createPool({ DATABASE_URL: url.toString(), PG_SSL: process.env.PG_SSL || 'disable', PG_POOL_MAX: '5' });
}

async function ensureSchema() {
  const boot = new Pool({ connectionString: process.env.TEST_DATABASE_URL, ssl: (process.env.PG_SSL || 'disable') === 'disable' ? false : { rejectUnauthorized: true } });
  try { await boot.query('CREATE SCHEMA IF NOT EXISTS ' + SCHEMA); } finally { await boot.end(); }
}

const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDb('case 4: migration dry-run and reconciliation zero drift (real Postgres)', () => {
  let pool;
  let fx;
  const out = [];
  const sink = { write: s => { out.push(s); return true; } };

  beforeAll(ensureSchema);

  beforeEach(async () => {
    pool = schemaPool();
    await resetDb(pool);
    fx = seed();
    out.length = 0;
  });
  afterEach(async () => {
    await pool.end();
    fs.rmSync(fx.root, { recursive: true, force: true });
  });

  const run = extra => main(
    ['--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--mapping', fx.mapping, '--database-url', 'postgres://x', ...extra],
    { stdout: sink, env: {}, createTarget: async () => createPgTarget({ pool }) }
  );
  const lastReport = () => JSON.parse(out.join('').slice(out.join('').lastIndexOf('{\n  "schema_version"')));
  const counts = async () => (await pool.query(
    `SELECT (SELECT count(*) FROM ledger_entries)::int AS l, (SELECT count(*) FROM tenants)::int AS t,
            (SELECT count(*) FROM stripe_customers)::int AS c, (SELECT count(*) FROM runs)::int AS r`
  )).rows[0];

  test('oracle: file-backend balances equal the hand-computed micro totals', () => {
    for (const [tenant, micros] of Object.entries(EXPECTED)) {
      expect(balanceOfMicros(fx.runs, createTenantContext(tenant))).toBe(micros);
    }
  });

  test('dry run writes zero rows and plans per-tenant micro balances equal to the file backend', async () => {
    const before = await counts();
    expect(await run([])).toBe(0);
    expect(await counts()).toEqual(before);
    expect(before).toEqual({ l: 0, t: 0, c: 0, r: 0 });

    const report = lastReport();
    expect(report.mode).toBe('dry-run');
    expect(report.money_unit).toBe('micro_usd');
    const byId = Object.fromEntries(report.tenants.map(t => [t.tenant_id, t]));
    expect(Object.keys(byId).sort()).toEqual([NEW_ALPHA, NEW_BETA].sort());
    expect(byId[NEW_ALPHA].before_micros).toBe(EXPECTED.alpha);
    expect(byId[NEW_BETA].before_micros).toBe(EXPECTED.beta);
    for (const t of report.tenants) {
      expect(Number.isInteger(t.before_micros)).toBe(true);
      expect(t.legacy_wallet_matches).toBe(true);
    }
    expect(report.summary.skipped_cost_rows).toBe(1);
    expect(report.summary.drift_tenants).toEqual([]);
  });

  test('apply then reconcile: Postgres sums equal file balances, drift 0, rerun adds nothing', async () => {
    expect(await run(['--apply'])).toBe(0);
    const report = lastReport();
    expect(report.summary.drift_tenants).toEqual([]);
    expect(report.summary.max_abs_drift_micros).toBe(0);
    for (const t of report.tenants) {
      expect(t.drift_micros).toBe(0);
      expect(t.after_micros).toBe(t.before_micros);
    }
    const { rows } = await pool.query(
      `SELECT tenant_id, SUM(CASE WHEN kind = 'credit' THEN amount_micros ELSE -amount_micros END)::text AS t
         FROM ledger_entries GROUP BY tenant_id`
    );
    const pg = Object.fromEntries(rows.map(r => [r.tenant_id, Number(r.t)]));
    expect(pg).toEqual({ [NEW_ALPHA]: EXPECTED.alpha, [NEW_BETA]: EXPECTED.beta });

    const after = await counts();
    expect(await run(['--apply'])).toBe(0);
    expect(await counts()).toEqual(after);
  });
});
