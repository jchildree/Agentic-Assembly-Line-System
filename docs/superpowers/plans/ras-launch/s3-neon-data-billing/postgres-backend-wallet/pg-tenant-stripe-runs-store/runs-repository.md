# Runs Repository on Postgres Implementation Plan

> OVERRIDE (wave 3): runs after tenant-stripe-mapping in the SERVER lane. Owns migration `0005_runs_cost_micros.sql` (no other plan may use 0005). services.js, api-router.js and server.js changed in waves 1-3: adapt to current code and keep X1's tenant scoping and generic errors. Money module is `orchestrator/money-math.js`.

> For agentic workers: execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax for tracking. Stop and report if any seam contract below does not match the repo.

**Plan ID:** ras-launch / s3-neon-data-billing / postgres-backend-wallet / pg-tenant-stripe-runs-store / runs-repository
**Parent ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 3, Data and billing on Neon; section 2, tenant-scoped `/runs`)
**Estimated size:** ~90k execution tokens (leaf, single session)

## Goal

Replace the file-based run snapshot (`runs/{run_id}/snapshot.json`, written by `orchestrator/snapshot.js`) with a tenant-scoped `runs` table on Neon Postgres. Provide `orchestrator/storage/runs-repository.js` with four public operations (`createRun`, `updateRunState`, `getRunForTenant`, `listRunsForTenant`) plus an upsert used by crash-recovery writes. Every operation takes a tenant context produced by `createTenantContext` from `orchestrator/tenant-scope.js`; a bare tenant string is rejected before any SQL runs. Cost is stored as integer micro-dollars (ADR-0002 section 3). Retire the snapshot file writes and reads in `orchestrator/run-recovery.js` and `orchestrator/services.js`, and delete `orchestrator/snapshot.js` and its test.

Out of scope (owned by other plans): the migration runner and the `tenants` / `runs` base DDL (neon-schema-migrations plan); the `pg.Pool` factory and wallet (pg-pool-wallet-ledger plan); wiring the repository into the `/runs` routes in `orchestrator/server.js` (server-wiring plan); the flat-file backfill of historical snapshots (flat-file-migration-script plan); deleting `server/index.js` and `server/list-runs.js` (s1 delete-server plan).

## Seam contracts

### Inputs this plan needs

| Input | Source plan | Used for |
|---|---|---|
| `pg` npm dependency in `package.json` | neon-schema-migrations (its Task 2 adds `pg`) | `pg.Pool` / `pg.PoolClient` are duck-typed here via `.query(sql, params)`. This plan does NOT add `pg`. |
| `runMigrations(pool)` exported from `orchestrator/storage/migrator.js` | neon-schema-migrations | Applies `0001`..`0005` in the DB integration test. |
| Table `tenants` with PK column `tenant_id TEXT` | neon-schema-migrations, migration `0001_tenants.sql` | FK target of `runs.tenant_id`. |
| Table `runs` with columns `tenant_id`, `run_id`, `state`, `snapshot JSONB`, `created_at`, `updated_at`, `PRIMARY KEY (tenant_id, run_id)`, index `runs_tenant_created_idx (tenant_id, created_at DESC)` | neon-schema-migrations, migration `0004_runs.sql` | Base table this plan extends. |
| `createTenantContext(tenantId)` returning a frozen object `{ tenantId, scopedPath }` | repo, `orchestrator/tenant-scope.js` (ADR-021) | Tenant context type. This plan adds `isTenantContext` (see Task 2). |
| `TenantScopeError` | repo, `orchestrator/tenant-scope.js` | Thrown on missing or forged context. |

### Reconciliation required before execution (BLOCKERS)

1. **Tenant key naming.** `neon-schema-migrations` defines `tenants.tenant_id`. `pg-pool-wallet-ledger` uses `tenants(id)` in its DDL assumptions. This plan uses `tenant_id` everywhere. Before executing, fix the wallet plan to match `tenant_id`. If that has not been done, stop and report.
2. **Runs cost columns.** `0004_runs.sql` (neon-schema plan) has no cost column; cost lives only in `snapshot JSONB`. This plan adds `total_cost_micros` in a NEW migration `0005_runs_cost_micros.sql` rather than editing `0004`, because the migrator refuses checksum drift on applied migrations. If the neon-schema plan has NOT yet been executed, the owner may choose to fold the column into `0004` instead; default is `0005`.
3. **Snapshot consumers.** `orchestrator/run-recovery.js`, `orchestrator/services.js`, `orchestrator/index.js`, and `server/index.js` / `server/list-runs.js` read or write snapshots. `server/*` is deleted by the s1 delete-server plan. Precondition in Task 0.

### Outputs this plan provides

**Migration:** `orchestrator/storage/migrations/0005_runs_cost_micros.sql` adds `total_cost_micros BIGINT NOT NULL DEFAULT 0 CHECK (total_cost_micros >= 0)` to `runs`.

**Module** `orchestrator/storage/runs-repository.js` exports:

- `createRun(pool, ctx, { runId, state, snapshot?, totalCostUsd?, createdAt? })` -> run record. Throws `RunExistsError` if `(tenant, runId)` already exists in this tenant.
- `getRunForTenant(pool, ctx, runId)` -> run record or `null`. Returns `null` for another tenant's run.
- `updateRunState(pool, ctx, runId, { state, totalCostUsd?, snapshotPatch? })` -> updated run record or `null` when the run is absent in this tenant. Cost never decreases (`GREATEST`).
- `upsertRunState(pool, ctx, runId, { state, totalCostUsd?, snapshotPatch? })` -> run record. Creates or updates; used by crash-recovery writes.
- `listRunsForTenant(pool, ctx, { limit?, cursor? })` -> `{ runs, nextCursor }`. Keyset pagination on `(created_at DESC, run_id DESC)`.
- `usdToMicros(usd)` -> integer micro-dollars. Throws `RangeError` on negative or non-finite input.
- `RunExistsError`, `CursorError`.

**Run record shape** (camelCase, returned by every read/write):
`{ tenantId, runId, state, totalCostMicros (safe integer), snapshot (object), createdAt (Date), updatedAt (Date) }`

**Snapshot JSONB keys** (not columns): `envelopePath`, `reason`, `abortedAt`. These are free-form per-run metadata and do not need their own columns.

## File map

Created:
- `orchestrator/storage/migrations/0005_runs_cost_micros.sql`
- `orchestrator/storage/runs-repository.js`
- `orchestrator/test/runs-repository.test.js` (pure, fake pool, always runs)
- `orchestrator/test/runs-repository-db.test.js` (cross-tenant isolation, gated on `DATABASE_URL_TEST`)

Modified:
- `orchestrator/tenant-scope.js` (add `isTenantContext`)
- `orchestrator/test/tenant-scope.test.js` (cover `isTenantContext`)
- `orchestrator/run-recovery.js` (snapshot writes/reads move to the repository; functions become async)
- `orchestrator/services.js` (`readRunState` reads the repository)
- `orchestrator/index.js` (await the now-async recovery calls; exact lines found by grep in Task 6)
- `orchestrator/test/services.test.js` (line ~55 used `writeSnapshot`)
- `orchestrator/test/owner-uat-resume.test.js` (callers of `loadSnapshot` / `saveFailure`, if present)
- `orchestrator/test/tenant-run-integration.test.js` (callers, if present)
- `tests/run-recovery.test.js` (callers of `saveFailure` / `saveCheckpoint` / `loadSnapshot`)

Deleted:
- `orchestrator/snapshot.js`
- `orchestrator/test/snapshot.test.js`

Not touched: `server/index.js`, `server/list-runs.js`, `server/list-runs.test.js` (owned by s1). `package.json` (owned by neon-schema plan).

---

## Task 0: Preconditions and branch

**Files:** none modified.

- [ ] **Step 1: Confirm branch is not main**

Run:
```bash
cd E:/repos/AALS && git rev-parse --abbrev-ref HEAD
```
Expected: a name other than `main` or `master`. Current value `feat/ouroboros-console` is acceptable. If `main`, run `git switch -c feat/ras-runs-repository`.

- [ ] **Step 2: Confirm `pg` and migrator are present**

Run:
```bash
cd E:/repos/AALS && node -e "const p=require('./package.json'); console.log(p.dependencies.pg)" && node -e "console.log(typeof require('./orchestrator/storage/migrator.js').runMigrations)"
```
Expected: first line prints a semver such as `^8.11.3`; second line prints `function`. If either fails, the neon-schema plan has not landed. Stop and report.

- [ ] **Step 3: Confirm s1 removed server/ snapshot consumers**

Run:
```bash
cd E:/repos/AALS && ls server/index.js server/list-runs.js 2>&1
```
Expected: both report `No such file or directory`. If either exists, the s1 delete-server plan has not landed; do NOT edit `server/*`. Stop and report, because deleting `orchestrator/snapshot.js` would break them.

- [ ] **Step 4: Confirm the tenant key name**

Run:
```bash
cd E:/repos/AALS && grep -n "tenant_id TEXT PRIMARY KEY" docs/superpowers/plans/ras-launch/s3-neon-data-billing/storage-interface-schema/neon-schema-migrations.md && grep -n "tenants(id)" docs/superpowers/plans/ras-launch/s3-neon-data-billing/postgres-backend-wallet/pg-pool-wallet-ledger.md
```
Expected: first grep matches; second grep prints nothing. If the second grep matches, blocker 1 is unresolved; stop and report.

---

## Task 1: Migration 0005 (cost column)

**Files:**
- Create: `orchestrator/storage/migrations/0005_runs_cost_micros.sql`

- [ ] **Step 1: Write the migration**

Create `orchestrator/storage/migrations/0005_runs_cost_micros.sql` with exactly this content:

```sql
ALTER TABLE runs
  ADD COLUMN total_cost_micros BIGINT NOT NULL DEFAULT 0
  CHECK (total_cost_micros >= 0);
```

- [ ] **Step 2: Confirm ASCII only**

Run:
```bash
cd E:/repos/AALS && node -e "const s=require('fs').readFileSync('orchestrator/storage/migrations/0005_runs_cost_micros.sql','utf8'); const bad=[...s].filter(c=>c.charCodeAt(0)>127); console.log(bad.length===0?'ASCII OK':'NON-ASCII '+bad.length)"
```
Expected output: `ASCII OK`.

- [ ] **Step 3: Commit**

Deferred to Task 8 (single commit per logical group is acceptable; this file is committed with the repository).

---

## Task 2: Tenant context guard

**Files:**
- Modify: `orchestrator/tenant-scope.js`
- Modify: `orchestrator/test/tenant-scope.test.js`

The repository must reject anything that is not a context object produced by `createTenantContext`. A plain `{ tenantId: 'a' }` literal must also be rejected, so the check uses identity in a `WeakSet`, not shape.

- [ ] **Step 1: Write the failing test**

Append to `orchestrator/test/tenant-scope.test.js`:

```js
const { isTenantContext } = require('../tenant-scope');

describe('isTenantContext', () => {
  test('accepts a context from createTenantContext', () => {
    expect(isTenantContext(createTenantContext('acme'))).toBe(true);
  });

  test('rejects a bare tenant string', () => {
    expect(isTenantContext('acme')).toBe(false);
  });

  test('rejects a forged object with the same shape', () => {
    expect(isTenantContext({ tenantId: 'acme', scopedPath: () => '' })).toBe(false);
  });

  test('rejects null and undefined', () => {
    expect(isTenantContext(null)).toBe(false);
    expect(isTenantContext(undefined)).toBe(false);
  });
});
```

If the file does not already import `createTenantContext` at the top, the test above still works because the `require` at the top of the existing file provides it; otherwise add `const { createTenantContext } = require('../tenant-scope');` at the top of the file.

- [ ] **Step 2: Run the test and see it fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/tenant-scope.test.js 2>&1 | tail -n 20
```
Expected: failure mentioning `isTenantContext is not a function` (or `TypeError`).

- [ ] **Step 3: Implement**

Edit `orchestrator/tenant-scope.js`. Replace the final `return Object.freeze({ tenantId, scopedPath });` line and the `module.exports` line so the file ends like this (everything above `function createTenantContext` stays unchanged; add the `issued` set just above `function createTenantContext`):

```js
const issued = new WeakSet();

function createTenantContext(tenantId) {
  if (typeof tenantId !== 'string' || tenantId.length === 0) {
    throw new TenantScopeError('tenant id is required (fail closed)');
  }
  if (!SAFE_TENANT_ID.test(tenantId)) {
    throw new TenantScopeError(
      'tenant id is not a filesystem-safe slug: ' + JSON.stringify(tenantId)
    );
  }

  function scopedPath(relativePath) {
    if (typeof relativePath !== 'string' || relativePath.length === 0) {
      throw new TenantScopeError('relative path is required (fail closed)');
    }
    const normalized = relativePath.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[a-z]:\//i.test(normalized)) {
      throw new TenantScopeError('absolute paths are not permitted: ' + relativePath);
    }
    if (normalized.split('/').some(seg => seg === '..' || seg === '.')) {
      throw new TenantScopeError('path traversal segment is not permitted: ' + relativePath);
    }
    return tenantId + '/' + normalized;
  }

  const ctx = Object.freeze({ tenantId, scopedPath });
  issued.add(ctx);
  return ctx;
}

function isTenantContext(value) {
  return value !== null && typeof value === 'object' && issued.has(value);
}

module.exports = { createTenantContext, TenantScopeError, isTenantContext };
```

- [ ] **Step 4: Run the test and see it pass**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/tenant-scope.test.js 2>&1 | tail -n 8
```
Expected: `Tests:` line shows all tests passed, zero failed.

---

## Task 3: Repository module

**Files:**
- Create: `orchestrator/storage/runs-repository.js`

- [ ] **Step 1: Write the module**

Create `orchestrator/storage/runs-repository.js` with exactly this content:

```js
'use strict';

const { TenantScopeError, isTenantContext } = require('../tenant-scope');

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const RUN_ID_MAX = 128;
const CURSOR_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

class RunExistsError extends Error {
  constructor(runId) {
    super('run already exists for this tenant: ' + runId);
    this.name = 'RunExistsError';
  }
}

class CursorError extends Error {
  constructor() {
    super('invalid pagination cursor');
    this.name = 'CursorError';
  }
}

const RUN_COLUMNS = [
  'tenant_id',
  'run_id',
  'state',
  'total_cost_micros::text AS total_cost_micros',
  'snapshot',
  'created_at',
  'updated_at',
].join(', ');

const LIST_COLUMNS = RUN_COLUMNS +
  ", to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created_at_cursor";

function requireTenantContext(ctx) {
  if (!isTenantContext(ctx)) {
    throw new TenantScopeError('a tenant context from createTenantContext is required (fail closed)');
  }
  return ctx.tenantId;
}

function assertRunId(runId) {
  if (typeof runId !== 'string' || runId.length === 0 || runId.length > RUN_ID_MAX) {
    throw new TypeError('runId must be a 1-128 character string');
  }
}

function assertState(state) {
  if (typeof state !== 'string' || state.length === 0) {
    throw new TypeError('state is required');
  }
}

function usdToMicros(usd) {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) {
    throw new RangeError('cost must be a finite non-negative USD number');
  }
  return Math.round(usd * 1000000);
}

function toRunRecord(row) {
  const micros = Number(row.total_cost_micros);
  if (!Number.isSafeInteger(micros)) {
    throw new RangeError('stored run cost is outside the safe integer range');
  }
  return {
    tenantId: row.tenant_id,
    runId: row.run_id,
    state: row.state,
    totalCostMicros: micros,
    snapshot: row.snapshot,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function encodeCursor(createdAtCursor, runId) {
  return Buffer.from(JSON.stringify([createdAtCursor, runId]), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
  } catch {
    throw new CursorError();
  }
  if (!Array.isArray(parsed) || parsed.length !== 2 ||
      typeof parsed[0] !== 'string' || !CURSOR_TS_RE.test(parsed[0]) ||
      typeof parsed[1] !== 'string' || parsed[1].length === 0 || parsed[1].length > RUN_ID_MAX) {
    throw new CursorError();
  }
  return { createdAtCursor: parsed[0], runId: parsed[1] };
}

function clampLimit(limit) {
  if (limit === undefined || limit === null) return DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError('limit must be a positive integer');
  }
  return Math.min(limit, MAX_LIMIT);
}

async function createRun(pool, ctx, { runId, state, snapshot = {}, totalCostUsd = 0, createdAt = null }) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  assertState(state);
  const { rows } = await pool.query(
    `INSERT INTO runs (tenant_id, run_id, state, total_cost_micros, snapshot, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, COALESCE($6::timestamptz, now()), now())
     ON CONFLICT (tenant_id, run_id) DO NOTHING
     RETURNING ${RUN_COLUMNS}`,
    [tenantId, runId, state, usdToMicros(totalCostUsd), JSON.stringify(snapshot), createdAt]
  );
  if (rows.length === 0) throw new RunExistsError(runId);
  return toRunRecord(rows[0]);
}

async function getRunForTenant(pool, ctx, runId) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  const { rows } = await pool.query(
    `SELECT ${RUN_COLUMNS} FROM runs WHERE tenant_id = $1 AND run_id = $2`,
    [tenantId, runId]
  );
  return rows.length === 0 ? null : toRunRecord(rows[0]);
}

async function updateRunState(pool, ctx, runId, { state, totalCostUsd = 0, snapshotPatch = {} }) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  assertState(state);
  const { rows } = await pool.query(
    `UPDATE runs
        SET state = $3,
            total_cost_micros = GREATEST(total_cost_micros, $4),
            snapshot = snapshot || $5::jsonb,
            updated_at = now()
      WHERE tenant_id = $1 AND run_id = $2
      RETURNING ${RUN_COLUMNS}`,
    [tenantId, runId, state, usdToMicros(totalCostUsd), JSON.stringify(snapshotPatch)]
  );
  return rows.length === 0 ? null : toRunRecord(rows[0]);
}

async function upsertRunState(pool, ctx, runId, { state, totalCostUsd = 0, snapshotPatch = {} }) {
  const tenantId = requireTenantContext(ctx);
  assertRunId(runId);
  assertState(state);
  const { rows } = await pool.query(
    `INSERT INTO runs (tenant_id, run_id, state, total_cost_micros, snapshot, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, now(), now())
     ON CONFLICT (tenant_id, run_id) DO UPDATE
        SET state = EXCLUDED.state,
            total_cost_micros = GREATEST(runs.total_cost_micros, EXCLUDED.total_cost_micros),
            snapshot = runs.snapshot || EXCLUDED.snapshot,
            updated_at = now()
     RETURNING ${RUN_COLUMNS}`,
    [tenantId, runId, state, usdToMicros(totalCostUsd), JSON.stringify(snapshotPatch)]
  );
  return toRunRecord(rows[0]);
}

async function listRunsForTenant(pool, ctx, { limit, cursor } = {}) {
  const tenantId = requireTenantContext(ctx);
  const pageSize = clampLimit(limit);
  const params = [tenantId];
  let cursorClause = '';
  if (cursor !== undefined && cursor !== null) {
    const decoded = decodeCursor(cursor);
    params.push(decoded.createdAtCursor, decoded.runId);
    cursorClause = 'AND (created_at, run_id) < ($2::timestamptz, $3)';
  }
  params.push(pageSize + 1);
  const { rows } = await pool.query(
    `SELECT ${LIST_COLUMNS} FROM runs
      WHERE tenant_id = $1 ${cursorClause}
      ORDER BY created_at DESC, run_id DESC
      LIMIT $${params.length}`,
    params
  );
  const page = rows.slice(0, pageSize);
  const hasMore = rows.length > pageSize;
  const last = page[page.length - 1];
  return {
    runs: page.map(toRunRecord),
    nextCursor: hasMore ? encodeCursor(last.created_at_cursor, last.run_id) : null,
  };
}

module.exports = {
  createRun,
  getRunForTenant,
  updateRunState,
  upsertRunState,
  listRunsForTenant,
  usdToMicros,
  RunExistsError,
  CursorError,
};
```

Notes for the executor:
- `(created_at, run_id) < ($2::timestamptz, $3)` relies on the `_cursor` text having microsecond precision, which is why the cursor uses `to_char(... 'US')` and not the JS `Date`. Do not change this to a `Date`.
- `usdToMicros` is local. When the pg-pool-wallet plan lands its `toMicros` helper, a stitch pass may dedupe; do not import from it here.

- [ ] **Step 2: Syntax check**

Run:
```bash
cd E:/repos/AALS && node -e "const r=require('./orchestrator/storage/runs-repository.js'); console.log(Object.keys(r).sort().join(','))"
```
Expected output: `CursorError,RunExistsError,createRun,getRunForTenant,listRunsForTenant,updateRunState,upsertRunState,usdToMicros`

---

## Task 4: Pure unit tests (always run)

**Files:**
- Create: `orchestrator/test/runs-repository.test.js`

These tests use a fake pool that records SQL and params. They prove: bare strings and forged objects are rejected before any query; every query binds the tenant as `$1`; cost conversion is integer micros; cursor validation.

- [ ] **Step 1: Write the test file**

Create `orchestrator/test/runs-repository.test.js` with exactly this content:

```js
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
    const pool = fakePool();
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
```

- [ ] **Step 2: Run the tests**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/runs-repository.test.js 2>&1 | tail -n 30
```
Expected: `Tests:` line reports all tests passed, 0 failed. If a regex assertion on whitespace fails (for example the `\s+` between `WHERE` and `ORDER BY`), adjust only the regex to match the exact whitespace in the template literal in `runs-repository.js`; do not change the module's SQL.

---

## Task 5: Cross-tenant isolation tests against Postgres (gated)

**Files:**
- Create: `orchestrator/test/runs-repository-db.test.js`

Runs only when `DATABASE_URL_TEST` is set. Must never point at production `DATABASE_URL`; the test refuses to run if the two are equal.

- [ ] **Step 1: Write the test file**

Create `orchestrator/test/runs-repository-db.test.js` with exactly this content:

```js
'use strict';

const { Pool } = require('pg');
const { runMigrations } = require('../storage/migrator');
const {
  createRun, getRunForTenant, updateRunState, upsertRunState, listRunsForTenant,
} = require('../storage/runs-repository');
const { createTenantContext } = require('../tenant-scope');

const url = process.env.DATABASE_URL_TEST;
const prod = process.env.DATABASE_URL;
const enabled = Boolean(url) && url !== prod;
const d = enabled ? describe : describe.skip;

d('runs repository against Postgres (tenant isolation)', () => {
  let pool;
  const a = createTenantContext('tenant-a');
  const b = createTenantContext('tenant-b');

  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 4 });
    await runMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE runs, tenants RESTART IDENTITY CASCADE');
    await pool.query("INSERT INTO tenants (tenant_id) VALUES ('tenant-a'), ('tenant-b')");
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
```

Note: `createRun` with `createdAt` ISO strings having millisecond precision produces ties on `created_at` between `i=0,1`, `2,3`, ... which exercises the `run_id` tiebreaker. The final assertion relies on run ids sorting the same as `(created_at, run_id)` DESC; this holds because `stamp` is non-decreasing in `i` and ids are zero-padded.

- [ ] **Step 2: Run the gated suite against a disposable database**

Run (PowerShell 7 syntax on Windows; the value must be a disposable Neon branch or local Postgres, never production):
```powershell
$env:DATABASE_URL_TEST = '<disposable Neon branch URL with sslmode=require>'
cd E:\repos\AALS; npx jest orchestrator/test/runs-repository-db.test.js 2>&1 | Select-Object -Last 30
```
Expected: `Tests:` line shows 6 passed, 0 failed. Without `DATABASE_URL_TEST` set the suite reports skipped; that is acceptable locally but CI must set it. Do not run this against the production `DATABASE_URL`.

- [ ] **Step 3: Run the pure suite and confirm it is still green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/runs-repository.test.js orchestrator/test/tenant-scope.test.js 2>&1 | tail -n 6
```
Expected: `Tests:` line with 0 failed.

---

## Task 6: Retire snapshot file writes and reads

**Files:**
- Modify: `orchestrator/run-recovery.js`
- Modify: `orchestrator/services.js`
- Modify: `orchestrator/index.js` (call sites, found by grep below)
- Modify: `orchestrator/test/services.test.js`
- Modify: `tests/run-recovery.test.js`
- Modify (if they call these functions): `orchestrator/test/owner-uat-resume.test.js`, `orchestrator/test/tenant-run-integration.test.js`
- Delete: `orchestrator/snapshot.js`, `orchestrator/test/snapshot.test.js`

Design: recovery functions take a dependency bag `{ repo, pool, ctx, runsDir }` so tests inject a fake repo and stay pure. `runsDir` is still used for the `cost-report.json` / `final-state` fallback, which is not part of this item.

- [ ] **Step 1: Inventory call sites before editing**

Run:
```bash
cd E:/repos/AALS && grep -rn "saveFailure\|saveCheckpoint\|loadSnapshot\|readRunState\|writeSnapshot\|readSnapshot\|require('./snapshot')\|require('../snapshot')\|require('../snapshot.js')" --include=*.js orchestrator tests cli scripts 2>/dev/null
```
Expected: matches only in the files listed under Files above (plus `server/*`, which Task 0 already excluded). If any other file matches, add it to Files and update it the same way; record it in the commit message.

- [ ] **Step 2: Write the failing test for run-recovery**

Replace the snapshot-based cases in `tests/run-recovery.test.js` with cases that inject a fake repo. Add at the top of the file:

```js
const { saveFailure, saveCheckpoint, loadSnapshot } = require('../orchestrator/run-recovery');

function fakeRepo() {
  const store = new Map();
  return {
    store,
    upsertRunState: jest.fn(async (pool, ctx, runId, fields) => {
      const rec = {
        tenantId: ctx.tenantId, runId, state: fields.state,
        totalCostMicros: Math.round((fields.totalCostUsd || 0) * 1e6),
        snapshot: fields.snapshotPatch || {}, createdAt: new Date(0), updatedAt: new Date(0),
      };
      store.set(runId, rec);
      return rec;
    }),
    getRunForTenant: jest.fn(async (pool, ctx, runId) => store.get(runId) || null),
  };
}
```

Then add these tests (the file's existing `describe` blocks may be kept; delete only the snapshot-file assertions):

```js
const { createTenantContext } = require('../orchestrator/tenant-scope');

describe('recovery persists through the runs repository', () => {
  const ctx = createTenantContext('acme');

  test('saveFailure upserts state, cost and reason for the tenant', async () => {
    const repo = fakeRepo();
    await saveFailure({ repo, pool: {}, ctx, runsDir: 'unused' }, 'run-1', {
      state: 'BUILD_RUNNING', envelopePath: 'e.md', costReport: { total_usd: 1.25 }, reason: 'adapter_error',
    });
    expect(repo.upsertRunState).toHaveBeenCalledWith({}, ctx, 'run-1', expect.objectContaining({
      state: 'BUILD_RUNNING', totalCostUsd: 1.25,
    }));
  });

  test('loadSnapshot returns the legacy shape from the repository', async () => {
    const repo = fakeRepo();
    await repo.upsertRunState({}, ctx, 'run-2', { state: 'QA_RUNNING', totalCostUsd: 2, snapshotPatch: { envelopePath: 'x', reason: 'cap_breach', abortedAt: '2026-12-17T00:00:00.000Z' } });
    const snap = await loadSnapshot({ repo, pool: {}, ctx, runsDir: 'unused' }, 'run-2');
    expect(snap).toEqual({
      runId: 'run-2', state: 'QA_RUNNING', envelopePath: 'x', totalCostUsd: 2, reason: 'cap_breach', abortedAt: '2026-12-17T00:00:00.000Z',
    });
  });

  test('loadSnapshot for another tenant does not see the run', async () => {
    const repo = fakeRepo();
    await repo.upsertRunState({}, createTenantContext('acme'), 'run-3', { state: 'INIT' });
    const other = createTenantContext('globex');
    await expect(loadSnapshot({ repo, pool: {}, ctx: other, runsDir: 'unused' }, 'run-3')).rejects.toThrow(/Nothing to resume|not found/i);
  });
});
```

Note: the third test assumes `loadSnapshot` throws when the repo returns null and there is no final-state file. If the existing error message differs, match the existing wording in `run-recovery.js` rather than changing the module's error text.

- [ ] **Step 3: Run and see failure**

Run:
```bash
cd E:/repos/AALS && npx jest tests/run-recovery.test.js 2>&1 | tail -n 25
```
Expected: failures because `saveFailure` / `loadSnapshot` still take `(runsDir, runId, ...)` and do not call the repo.

- [ ] **Step 4: Implement run-recovery changes**

In `orchestrator/run-recovery.js`:
- Remove `const { writeSnapshot, readSnapshot } = require('./snapshot');`.
- Add `const repoDefault = require('./storage/runs-repository');` at the top.
- Replace `saveFailure`, `saveCheckpoint`, and `loadSnapshot` with these definitions (other exports unchanged):

```js
const ONE_MILLION = 1000000;

function costUsdOf(costReport) {
  return costReport && Number.isFinite(costReport.total_usd) && costReport.total_usd >= 0
    ? costReport.total_usd
    : 0;
}

async function saveFailure({ repo = repoDefault, pool, ctx }, runId, { state, envelopePath, costReport, reason }) {
  return repo.upsertRunState(pool, ctx, runId, {
    state,
    totalCostUsd: costUsdOf(costReport),
    snapshotPatch: { envelopePath: envelopePath ?? null, reason: reason ?? null, abortedAt: new Date().toISOString() },
  });
}

async function saveCheckpoint({ repo = repoDefault, pool, ctx }, runId, { state, envelopePath, costReport }) {
  return repo.upsertRunState(pool, ctx, runId, {
    state,
    totalCostUsd: costUsdOf(costReport),
    snapshotPatch: { envelopePath: envelopePath ?? null, reason: 'returned' },
  });
}

async function loadSnapshot({ repo = repoDefault, pool, ctx, runsDir }, runId) {
  const rec = await repo.getRunForTenant(pool, ctx, runId);
  if (!rec) {
    const finalState = readFinalState(runsDir, runId);
    if (finalState && TERMINAL.has(finalState)) throw new Error(
      `Run ${runId} already completed (finalState: ${finalState}). Nothing to resume. ` +
      `Snapshots are only written on cost-cap pause or loopback.`
    );
    throw new Error(
      `No snapshot found for run: ${runId}. ` +
      `The run may have completed normally or was interrupted before a checkpoint was saved. ` +
      `Check runs/${runId}/agent-invocations.jsonl for the last known state.`
    );
  }
  return {
    runId: rec.runId,
    state: rec.state,
    envelopePath: rec.snapshot.envelopePath ?? null,
    totalCostUsd: rec.totalCostMicros / ONE_MILLION,
    reason: rec.snapshot.reason ?? null,
    abortedAt: rec.snapshot.abortedAt ?? null,
  };
}
```

The final `throw new Error(...)` text above is byte-identical to the pre-existing message in `run-recovery.js` (lines 55-59). Remove the now-unused `writeSnapshot` helper, the `fs.writeFileSync` snapshot code, and `readSnapshot` references.

Behavioural note for the executor: the repository's `upsertRunState` keeps cost monotonic, so a retry with a lower `costReport.total_usd` will not reduce the stored cost. This is intended (ADR-0002 section 3) and must be mentioned in the commit body.

- [ ] **Step 5: Implement services.js change**

In `orchestrator/services.js`:
- Replace `const { readSnapshot } = require('./snapshot');` with `const repoDefault = require('./storage/runs-repository');`.
- Replace `readRunState` with:

```js
async function readRunState({ repo = repoDefault, pool, ctx, runsDir }, runId) {
  const rec = await repo.getRunForTenant(pool, ctx, runId);
  if (rec) return { runId: rec.runId, state: rec.state, reason: rec.snapshot.reason ?? null };
  try {
    const report = JSON.parse(fs.readFileSync(path.join(runsDir, runId, 'cost-report.json'), 'utf8'));
    if (report && report.finalState) {
      return { runId, state: report.finalState, reason: null, totalUsd: report.total_usd };
    }
  } catch { /* no report yet (run still in flight) */ }
  return null;
}
```
- Update every caller of `readRunState` inside `services.js` to `await readRunState({ pool, ctx, runsDir }, runId)`. The `pool` and `ctx` come from the caller's scope; if `createServices` does not yet have a pool, the server-wiring plan supplies it. For this leaf, `createServices` accepts an optional `{ pool, ctx }` and passes them through; if absent, `readRunState` must throw `TenantScopeError` (the repository already does this).

- [ ] **Step 6: Update the tests that used snapshot files**

- `orchestrator/test/services.test.js` line ~55 used `writeSnapshot(scoped, 'run-1', {...})`. Replace it with `await repo.upsertRunState({}, createTenantContext('acme'), 'run-1', { state: 'BUILD_RUNNING', totalCostUsd: 1 })` using the same fake repo helper shape as Step 2 (copy `fakeRepo` into that file), and make the test `async`.
- `orchestrator/test/owner-uat-resume.test.js`, `orchestrator/test/tenant-run-integration.test.js`, `orchestrator/index.js`: wherever they call a changed function, add `await` and pass the new dependency bag. Do not change test expectations beyond this.

- [ ] **Step 7: Delete the retired module and its test**

Run:
```bash
cd E:/repos/AALS && git rm orchestrator/snapshot.js orchestrator/test/snapshot.test.js
```

- [ ] **Step 8: Run the affected suites**

Run:
```bash
cd E:/repos/AALS && npx jest tests/run-recovery.test.js orchestrator/test/services.test.js orchestrator/test/owner-uat-resume.test.js orchestrator/test/tenant-run-integration.test.js 2>&1 | tail -n 15
```
Expected: `Tests:` line with 0 failed and `Test Suites:` with 0 failed. Any failure caused by an un-awaited call is a bug in the edit, not in the test; fix the call site.

---

## Task 7: Full suite and verification

**Files:** none modified.

- [ ] **Step 1: Confirm no references to the retired module remain**

Run:
```bash
cd E:/repos/AALS && grep -rn "snapshot')\|snapshot.js\|writeSnapshot\|readSnapshot" --include=*.js orchestrator tests cli scripts 2>/dev/null
```
Expected: no output. (`server/*` is excluded here because Task 0 required it to be already deleted.)

- [ ] **Step 2: Run the full Jest suite**

Run:
```bash
cd E:/repos/AALS && npm test 2>&1 | tail -n 15
```
Expected: `Test Suites:` and `Tests:` lines show 0 failed. The DB suite reports skipped unless `DATABASE_URL_TEST` is set. Record the skipped count in the report. If the DB suite was run in Task 5 Step 2 with a disposable URL, re-run with the same variable set and confirm 6 passed.

- [ ] **Step 3: ASCII and encoding check on new and changed files**

Run:
```bash
cd E:/repos/AALS && node -e "const fs=require('fs'); const files=['orchestrator/storage/runs-repository.js','orchestrator/storage/migrations/0005_runs_cost_micros.sql','orchestrator/tenant-scope.js','orchestrator/run-recovery.js','orchestrator/services.js','orchestrator/test/runs-repository.test.js','orchestrator/test/runs-repository-db.test.js']; for (const f of files){ const s=fs.readFileSync(f,'utf8'); const n=[...s].filter(c=>c.charCodeAt(0)>127).length; console.log(f, n===0?'ASCII':'NON-ASCII '+n);}"
```
Expected: every line ends with `ASCII`.

---

## Task 8: Commit

**Files:** all files listed above, staged explicitly.

- [ ] **Step 1: Stage explicit paths only**

Run:
```bash
cd E:/repos/AALS && git add orchestrator/storage/runs-repository.js orchestrator/storage/migrations/0005_runs_cost_micros.sql orchestrator/tenant-scope.js orchestrator/test/tenant-scope.test.js orchestrator/test/runs-repository.test.js orchestrator/test/runs-repository-db.test.js orchestrator/run-recovery.js orchestrator/services.js orchestrator/index.js orchestrator/test/services.test.js orchestrator/test/owner-uat-resume.test.js orchestrator/test/tenant-run-integration.test.js tests/run-recovery.test.js && git status --short
```
Expected: the staged list matches the file map; `orchestrator/snapshot.js` and `orchestrator/test/snapshot.test.js` appear as deleted (staged by `git rm` in Task 6 Step 7). No `.env` or `runs/` files staged.

- [ ] **Step 2: Commit**

Run (PowerShell or bash; body uses two `-m` flags):
```bash
cd E:/repos/AALS && git commit -m "feat(storage): tenant-scoped runs repository on Postgres" -m "Replace runs/{id}/snapshot.json with a runs table keyed by (tenant_id, run_id). Every query takes a context from createTenantContext; bare strings and forged objects are rejected before SQL. Cost stored as integer micro-dollars; cost is monotonic on update. Retires orchestrator/snapshot.js.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```
Expected: commit succeeds; `git log -1 --oneline` shows the new subject.

---

## Self-review checklist (executor runs before reporting done)

- [ ] `getRunForTenant`, `updateRunState`, `upsertRunState`, `listRunsForTenant`, `createRun` each call `requireTenantContext` as the first statement.
- [ ] Every SQL string in `runs-repository.js` contains `tenant_id = $1` or `ON CONFLICT (tenant_id, run_id)`.
- [ ] `usdToMicros` is the only path from USD to stored cost; no `* 1000000` appears in SQL or elsewhere in the module.
- [ ] No file in the repo still imports `orchestrator/snapshot.js`.
- [ ] `server/*` untouched (Task 0 gate held).
- [ ] `package.json` untouched by this plan.

## Expected final state

- `npx jest orchestrator/test/runs-repository.test.js` : all pass, no skips.
- `DATABASE_URL_TEST=<disposable> npx jest orchestrator/test/runs-repository-db.test.js` : 6 passed.
- `npm test` : 0 failures; DB suite skipped when `DATABASE_URL_TEST` unset.
- Table `runs` has `total_cost_micros BIGINT NOT NULL DEFAULT 0` after `0005` is applied.
