'use strict';

const {
  createRun, getRunForTenant, updateRunState, upsertRunState, listRunsForTenant,
  usdToMicros, RunExistsError, CursorError,
} = require('../storage/runs-repository');
const { createTenantContext, TenantScopeError } = require('../tenant-scope');

function fakePool(rows = []) {
  const calls = [];
  return {
    calls,
    query: jest.fn(async (sql, params) => {
      calls.push({ sql, params });
      return { rows };
    }),
  };
}

const ctx = createTenantContext('acme');

describe('tenant context is mandatory', () => {
  const ops = [
    ['createRun', (p, c) => createRun(p, c, { runId: 'r1', state: 'INIT' })],
    ['getRunForTenant', (p, c) => getRunForTenant(p, c, 'r1')],
    ['updateRunState', (p, c) => updateRunState(p, c, 'r1', { state: 'BUILD_RUNNING' })],
    ['upsertRunState', (p, c) => upsertRunState(p, c, 'r1', { state: 'BUILD_RUNNING' })],
    ['listRunsForTenant', (p, c) => listRunsForTenant(p, c, {})],
  ];

  test.each(ops)('%s rejects a bare tenant string before querying', async (_name, op) => {
    const pool = fakePool();
    await expect(op(pool, 'acme')).rejects.toBeInstanceOf(TenantScopeError);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each(ops)('%s rejects a forged context object before querying', async (_name, op) => {
    const pool = fakePool();
    await expect(op(pool, { tenantId: 'acme' })).rejects.toBeInstanceOf(TenantScopeError);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each(ops)('%s rejects undefined context', async (_name, op) => {
    const pool = fakePool();
    await expect(op(pool, undefined)).rejects.toBeInstanceOf(TenantScopeError);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('every query is bound to the context tenant as $1', () => {
  test('getRunForTenant', async () => {
    const pool = fakePool();
    await getRunForTenant(pool, ctx, 'r1');
    expect(pool.calls[0].sql).toMatch(/WHERE tenant_id = \$1 AND run_id = \$2/);
    expect(pool.calls[0].params).toEqual(['acme', 'r1']);
  });

  test('updateRunState', async () => {
    const pool = fakePool();
    await updateRunState(pool, ctx, 'r1', { state: 'QA_RUNNING', totalCostUsd: 0.5 });
    expect(pool.calls[0].sql).toMatch(/WHERE tenant_id = \$1 AND run_id = \$2/);
    expect(pool.calls[0].params[0]).toBe('acme');
  });

  test('upsertRunState', async () => {
    const pool = fakePool([{
      tenant_id: 'acme', run_id: 'r1', state: 'ABORTED', total_cost_micros: '0',
      snapshot: {}, created_at: new Date(0), updated_at: new Date(0),
    }]);
    await upsertRunState(pool, ctx, 'r1', { state: 'ABORTED' });
    expect(pool.calls[0].sql).toMatch(/ON CONFLICT \(tenant_id, run_id\)/);
    expect(pool.calls[0].params[0]).toBe('acme');
  });

  test('listRunsForTenant without cursor filters by tenant and fetches limit+1', async () => {
    const pool = fakePool();
    await listRunsForTenant(pool, ctx, { limit: 10 });
    expect(pool.calls[0].sql).toMatch(/WHERE tenant_id = \$1\s+ORDER BY created_at DESC, run_id DESC/);
    expect(pool.calls[0].params).toEqual(['acme', 11]);
  });
});

describe('money is integer micro-dollars', () => {
  test('usdToMicros converts exactly for common values', () => {
    expect(usdToMicros(0)).toBe(0);
    expect(usdToMicros(0.1)).toBe(100000);
    expect(usdToMicros(1.2345678)).toBe(1234568);
    expect(Number.isInteger(usdToMicros(3.75))).toBe(true);
  });

  test('usdToMicros rejects negative, NaN, Infinity and strings', () => {
    expect(() => usdToMicros(-1)).toThrow(RangeError);
    expect(() => usdToMicros(NaN)).toThrow(RangeError);
    expect(() => usdToMicros(Infinity)).toThrow(RangeError);
    expect(() => usdToMicros('1.00')).toThrow(RangeError);
  });

  test('createRun writes integer micros, not a float', async () => {
    const pool = fakePool([{
      tenant_id: 'acme', run_id: 'r1', state: 'INIT', total_cost_micros: '3750000',
      snapshot: {}, created_at: new Date(0), updated_at: new Date(0),
    }]);
    const rec = await createRun(pool, ctx, { runId: 'r1', state: 'INIT', totalCostUsd: 3.75 });
    expect(pool.calls[0].params[3]).toBe(3750000);
    expect(rec.totalCostMicros).toBe(3750000);
  });
});

describe('result mapping and conflicts', () => {
  test('createRun throws RunExistsError when ON CONFLICT returns no row', async () => {
    const pool = fakePool([]);
    await expect(createRun(pool, ctx, { runId: 'r1', state: 'INIT' })).rejects.toBeInstanceOf(RunExistsError);
  });

  test('getRunForTenant returns null when no row is visible to this tenant', async () => {
    const pool = fakePool([]);
    expect(await getRunForTenant(pool, ctx, 'r1')).toBeNull();
  });

  test('updateRunState returns null when no row matches this tenant', async () => {
    const pool = fakePool([]);
    expect(await updateRunState(pool, ctx, 'r1', { state: 'ABORTED' })).toBeNull();
  });

  test('run ids are validated', async () => {
    const pool = fakePool();
    await expect(getRunForTenant(pool, ctx, '')).rejects.toBeInstanceOf(TypeError);
    await expect(getRunForTenant(pool, ctx, 'x'.repeat(129))).rejects.toBeInstanceOf(TypeError);
  });
});

describe('keyset cursor', () => {
  test('a malformed cursor is rejected before querying', async () => {
    const pool = fakePool();
    await expect(listRunsForTenant(pool, ctx, { cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(CursorError);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('a cursor with a non-microsecond timestamp is rejected', async () => {
    const pool = fakePool();
    const bad = Buffer.from(JSON.stringify(['2026-12-17 10:00:00', 'r1']), 'utf8').toString('base64url');
    await expect(listRunsForTenant(pool, ctx, { cursor: bad })).rejects.toBeInstanceOf(CursorError);
  });

  test('a valid cursor binds timestamp and run id as $2 and $3 after the tenant', async () => {
    const pool = fakePool();
    const good = Buffer.from(JSON.stringify(['2026-12-17T10:00:00.123456Z', 'r9']), 'utf8').toString('base64url');
    await listRunsForTenant(pool, ctx, { cursor: good, limit: 5 });
    expect(pool.calls[0].sql).toMatch(/\(created_at, run_id\) < \(\$2::timestamptz, \$3\)/);
    expect(pool.calls[0].params).toEqual(['acme', '2026-12-17T10:00:00.123456Z', 'r9', 6]);
  });

  test('nextCursor is null when the page is not full', async () => {
    const pool = fakePool([{
      tenant_id: 'acme', run_id: 'r1', state: 'INIT', total_cost_micros: '0', snapshot: {},
      created_at: new Date(0), updated_at: new Date(0), created_at_cursor: '2026-12-17T10:00:00.000000Z',
    }]);
    const out = await listRunsForTenant(pool, ctx, { limit: 5 });
    expect(out.nextCursor).toBeNull();
    expect(out.runs).toHaveLength(1);
  });

  test('nextCursor is set and the extra row is dropped when more rows exist', async () => {
    const mk = (id, ts) => ({
      tenant_id: 'acme', run_id: id, state: 'INIT', total_cost_micros: '0', snapshot: {},
      created_at: new Date(0), updated_at: new Date(0), created_at_cursor: ts,
    });
    const pool = fakePool([
      mk('r3', '2026-12-17T10:00:03.000000Z'),
      mk('r2', '2026-12-17T10:00:02.000000Z'),
      mk('r1', '2026-12-17T10:00:01.000000Z'),
    ]);
    const out = await listRunsForTenant(pool, ctx, { limit: 2 });
    expect(out.runs.map(r => r.runId)).toEqual(['r3', 'r2']);
    const decoded = JSON.parse(Buffer.from(out.nextCursor, 'base64url').toString('utf8'));
    expect(decoded).toEqual(['2026-12-17T10:00:02.000000Z', 'r2']);
  });

  test('limit above the maximum is clamped to 100', async () => {
    const pool = fakePool();
    await listRunsForTenant(pool, ctx, { limit: 5000 });
    expect(pool.calls[0].params[1]).toBe(101);
  });

  test('limit below one is rejected', async () => {
    const pool = fakePool();
    await expect(listRunsForTenant(pool, ctx, { limit: 0 })).rejects.toBeInstanceOf(RangeError);
  });
});
