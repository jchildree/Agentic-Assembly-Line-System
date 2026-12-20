'use strict';

const { testPool, resetDb, ensureTenant } = require('./helpers/pg-test-support');
const {
  createRun, getRunForTenant, updateRunState, upsertRunState, listRunsForTenant,
} = require('../storage/runs-repository');
const { createTenantContext } = require('../tenant-scope');

const url = process.env.TEST_DATABASE_URL;
const prod = process.env.DATABASE_URL;
const enabled = Boolean(url) && url !== prod;
const d = enabled ? describe : describe.skip;

d('runs repository against Postgres (tenant isolation)', () => {
  let pool;
  const a = createTenantContext('tenant-a');
  const b = createTenantContext('tenant-b');

  beforeAll(async () => {
    pool = testPool(4);
    await resetDb(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE ledger_entries, stripe_customers, runs, tenants RESTART IDENTITY CASCADE');
    await ensureTenant(pool, 'tenant-a');
    await ensureTenant(pool, 'tenant-b');
  });

  afterAll(async () => {
    await pool.end();
  });

  test('a run created by A is invisible to B on read', async () => {
    await createRun(pool, a, { runId: 'run-1', state: 'INIT', totalCostUsd: 1.5 });
    expect(await getRunForTenant(pool, b, 'run-1')).toBeNull();
    const own = await getRunForTenant(pool, a, 'run-1');
    expect(own.runId).toBe('run-1');
    expect(own.totalCostMicros).toBe(1500000);
  });

  test('B cannot update A run, and A row is unchanged', async () => {
    await createRun(pool, a, { runId: 'run-2', state: 'INIT', totalCostUsd: 2 });
    const res = await updateRunState(pool, b, 'run-2', { state: 'ABORTED', totalCostUsd: 99 });
    expect(res).toBeNull();
    const still = await getRunForTenant(pool, a, 'run-2');
    expect(still.state).toBe('INIT');
    expect(still.totalCostMicros).toBe(2000000);
  });

  test('B upsert with the same run id creates a separate B row', async () => {
    await createRun(pool, a, { runId: 'run-3', state: 'INIT' });
    await upsertRunState(pool, b, 'run-3', { state: 'BUILD_RUNNING' });
    expect((await getRunForTenant(pool, a, 'run-3')).state).toBe('INIT');
    expect((await getRunForTenant(pool, b, 'run-3')).state).toBe('BUILD_RUNNING');
  });

  test('B list is empty while A has runs', async () => {
    await createRun(pool, a, { runId: 'run-4', state: 'INIT' });
    const out = await listRunsForTenant(pool, b, {});
    expect(out.runs).toEqual([]);
    expect(out.nextCursor).toBeNull();
  });

  test('update by owner tenant succeeds and cost never decreases', async () => {
    await createRun(pool, a, { runId: 'run-5', state: 'INIT', totalCostUsd: 5 });
    const up = await updateRunState(pool, a, 'run-5', { state: 'QA_RUNNING', totalCostUsd: 3, snapshotPatch: { envelopePath: 'x.md' } });
    expect(up.state).toBe('QA_RUNNING');
    expect(up.totalCostMicros).toBe(5000000);
    expect(up.snapshot.envelopePath).toBe('x.md');
  });

  test('keyset pagination returns each run exactly once in (created_at, run_id) DESC order', async () => {
    const stamp = (i) => new Date(Date.UTC(2026, 11, 17, 10, 0, Math.floor(i / 2))).toISOString();
    for (let i = 0; i < 7; i += 1) {
      await createRun(pool, a, { runId: 'a-' + String(i).padStart(2, '0'), state: 'INIT', createdAt: stamp(i) });
    }
    for (let i = 0; i < 3; i += 1) {
      await createRun(pool, b, { runId: 'b-' + i, state: 'INIT', createdAt: stamp(i) });
    }
    const seen = [];
    let cursor = null;
    do {
      const page = await listRunsForTenant(pool, a, { limit: 3, cursor });
      seen.push(...page.runs.map(r => r.runId));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
    expect(seen.every(id => id.startsWith('a-'))).toBe(true);
    const expected = [...seen].sort().reverse();
    expect(seen).toEqual(expected);
  });
});
