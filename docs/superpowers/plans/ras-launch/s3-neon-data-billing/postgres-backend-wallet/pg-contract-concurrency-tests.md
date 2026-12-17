# PG Contract Suite and Concurrency Tests Implementation Plan

> For agentic workers: execute task by task. Steps use checkbox (`- [ ]`) syntax. Run every command from `E:\repos\AALS` (PowerShell 7 shown). ASCII only in every file you write (no em-dashes, no smart quotes). Do not edit any file outside the list in "Files touched".

**Goal:** Give the Postgres-backed wallet, ledger, tenant store and run store one shared behavioural contract suite that also runs against the existing flat-file wallet where it applies, plus real-database concurrency tests (20 same-key credits; boundary debits that never go negative), with a backend selector that fails loudly instead of skipping.

**Architecture:** A docker-compose `postgres:16` service (named volume, `pg_isready` healthcheck) provides real Postgres. A helper `orchestrator/test/storage/pg-test-env.js` picks the backend: `TEST_DATABASE_URL` selects real Postgres and is never silently replaced by pg-mem; if neither `TEST_DATABASE_URL` nor `STORAGE_TEST_PGMEM=1` is set the helper throws. `orchestrator/test/storage/adapters.js` maps each backend onto one small adapter shape (credit, debit, balance, ledgerRows, newTenant, tenantStore, runStore). `contract.js` and `concurrency.js` are plain functions that register Jest tests against that adapter shape; they are not `*.test.js` files, so Jest does not run them directly. Three runner files call them: `flatfile-wallet.test.js`, `pg-contract.test.js`, and `pg-test-env.test.js` (helper self-test).

**Tech stack:** Jest 29.7.0 (existing), `pg` 8.x (real Postgres client), `pg-mem` 3.x (in-process fallback), Docker Compose, Node.js 20+.

**Branch:** `feat/s3-pg-contract-concurrency`, created from the branch where `pg-pool-wallet-ledger` and `pg-tenant-stripe-runs-store` have been merged (verified in Task 0). Never work on `main`.

---

## Seam contracts

### Inputs (must already exist; verified in Task 0; STOP and report if any is missing)

| From plan | Contract this plan relies on |
|-----------|------------------------------|
| storage-interface-schema (`neon-schema-migrations`) | Migration files in `orchestrator/storage/migrations/` (0001_tenants.sql ... 0004_runs.sql). Tables: `tenants(tenant_id PK)`, `ledger_entries(entry_id identity PK, tenant_id FK, kind 'credit'|'debit', amount_micros BIGINT > 0, idem_key, stripe_ref, run_id, created_at, UNIQUE(tenant_id, idem_key))`, `stripe_customers(stripe_customer_id PK, tenant_id FK)`, `runs(tenant_id, run_id, state, snapshot JSONB, created_at, updated_at, PK(tenant_id, run_id))`. Money is integer micros (1 USD = 1000000). `orchestrator/storage/migrator.js` exports `runMigrations(client, dir, { log }) -> string[]`; `client` is any object with `async query(text, params)`. The `pg` Pool satisfies it. |
| pg-pool-wallet-ledger | `orchestrator/storage/errors.js` exports `InsufficientBalanceError` (`name === 'InsufficientBalanceError'`, `code === 'INSUFFICIENT_BALANCE'`, `instanceof Error`). `orchestrator/storage/pg-pool.js` exports `createPgPool(...)` (not used directly by this plan; the test helper builds its own Pool). `orchestrator/storage/pg-wallet-ledger.js` exports `createPgWalletLedger({ pool })` returning an object with: `credit(ctx, { idemKey, amountMicros, stripeRef }) -> Promise<number>` (balance micros after the call; a replay with an existing idemKey inserts nothing and returns the current balance; rejects when amountMicros is not a positive integer); `debit(ctx, { idemKey, priceMicros, runId }) -> Promise<number>` (balance micros after; rejects with `InsufficientBalanceError` when the balance would go negative; rejects with an Error whose message contains `idemKey` when idemKey is missing or empty; a replay with an existing idemKey returns the current balance and inserts nothing); `balance(ctx) -> Promise<number>`. Enforcement happens in the database (row lock or equivalent), not in a JS read-then-write. |
| pg-tenant-stripe-runs-store | `orchestrator/storage/pg-tenant-stripe-runs-store.js` exports `createPgTenantStore({ pool })` returning `{ linkCustomer(customerId, tenantId), resolveTenant(customerId) -> ctx or null }` (ctx has `.tenantId`; relinking an existing customer moves it to the new tenant) and `createPgRunStore({ pool })` returning `{ put(ctx, { runId, state, snapshot }), get(ctx, runId) -> run or null, list(ctx) -> run[] }` where each run has `runId`, `state`, `snapshot`. All reads and writes are scoped by `ctx.tenantId`. |
| existing code (no change) | `orchestrator/tenant-scope.js` exports `createTenantContext(tenantId)` (throws `TenantScopeError` on unsafe slugs). `orchestrator/wallet.js` exports `creditWallet(baseRunsDir, ctx, { amountUsd, stripeRef, idemKey })`, `debitWallet(baseRunsDir, ctx, { provider, model, tokensIn, tokensOut, providerCostUsd, runId }, marginMultiplier)`, `balanceOf(baseRunsDir, ctx)`. `orchestrator/tenant-ledger.js` exports `readTenantLedger(baseRunsDir, ctx)`. `orchestrator/tenant-store.js` exports `createTenantStore(filePath)` returning `{ linkCustomer, resolveTenant, setTier, tierOf, customerIdFor }`. |

### Outputs (other plans consume)

| To | Contract provided |
|----|-------------------|
| s4 deploy-infra (CI) | Environment contract: `TEST_DATABASE_URL` points the storage tests at a real Postgres. CI must provide a Postgres service container and set this variable; without it and without `STORAGE_TEST_PGMEM=1`, the storage test files fail on load by design. |
| Future backend plans | `orchestrator/test/storage/contract.js` exports `runContractSuite(makeAdapter, caps)`; `concurrency.js` exports `runConcurrencySuite(makeAdapter)`. Any new backend adds one `make*Adapter` in `adapters.js` and one runner file. |
| Developers | `docker compose up -d postgres` provides `postgres://aal:aal@localhost:5432/aal_test` (local development credential only; never reused in production). |

### Adapter shape (the single internal interface the suites test)

```
adapter = {
  kind: 'flat-file' | 'pg',
  caps: { debitBalanceEnforced, debitRequiresIdemKey, insufficientBalanceError, runStore, stripeResolution },
  newTenant(prefix) -> Promise<ctx>,            // fresh, unique, filesystem-safe tenant; pg inserts the tenants row
  credit(ctx, { idemKey, amountMicros, stripeRef? }) -> Promise<number>,   // balance micros
  debit(ctx, { idemKey?, priceMicros, runId? }) -> Promise<number>,       // balance micros
  balance(ctx) -> Promise<number>,
  ledgerRows(ctx) -> Promise<[{ kind, idemKey, amountMicros }]>,
  tenantStore: { linkCustomer(customerId, tenantId), resolveTenant(customerId) },
  runStore: { put, get, list } or null,
  close() -> Promise<void>,
}
```

`caps` gates which contract tests are registered. A capability the backend lacks is not silently passing: the flat-file runner file contains explicit documented-gap tests that assert the current behaviour, so the gap is visible in the Jest output.

---

## Files touched (exact)

| Action | Path |
|--------|------|
| Modify | `docker-compose.yml` |
| Create | `infra/postgres/init/01-create-test-db.sql` |
| Modify | `package.json` (devDependency `pg-mem`; dependency `pg` only if absent) |
| Modify | `package-lock.json` (written by npm) |
| Create | `orchestrator/test/storage/pg-test-env.js` |
| Create | `orchestrator/test/storage/pg-test-env.test.js` |
| Create | `orchestrator/test/storage/adapters.js` |
| Create | `orchestrator/test/storage/contract.js` |
| Create | `orchestrator/test/storage/concurrency.js` |
| Create | `orchestrator/test/storage/flatfile-wallet.test.js` |
| Create | `orchestrator/test/storage/pg-contract.test.js` |

Do not touch: `orchestrator/wallet.js`, `orchestrator/tenant-store.js`, `orchestrator/tenant-ledger.js`, any file under `orchestrator/storage/` (owned by the sibling plans), `orchestrator/server.js`.

---

## Expected test counts (for verification)

| File | Backend | Tests |
|------|---------|-------|
| `orchestrator/test/storage/pg-test-env.test.js` | none (pure helper) | 4 |
| `orchestrator/test/storage/flatfile-wallet.test.js` | flat-file | 10 (8 contract + 2 documented gaps) |
| `orchestrator/test/storage/pg-contract.test.js` | real Postgres or pg-mem | 15 (12 contract + 3 concurrency) |
| Total new | | 29 |

Each suite run must report `Tests: 29 passed, 29 total` and `Test Suites: 4 passed, 4 total` for `npx jest orchestrator/test/storage` with a healthy backend (the 4th suite is the pg-test-env self-test, which runs on every backend). The `npm test` total must equal the Task 0 baseline plus 29 tests and plus 4 suites.

---

## Task 0: Preflight and baseline

**Files:** none modified.

- [ ] **Step 1: Confirm the branch and clean tree**

```powershell
Set-Location E:\repos\AALS
git branch --show-current
git status --short
```

Expected: a branch name that is not `main` or `master`. If on `main`, run `git checkout -b feat/s3-pg-contract-concurrency` now. Pre-existing untracked ADR and plan files may remain; do not stage them.

- [ ] **Step 2: Verify the seam inputs exist**

```powershell
Get-ChildItem orchestrator\storage -Recurse -File | Select-Object -ExpandProperty FullName
Select-String -Path orchestrator\storage\pg-wallet-ledger.js -Pattern 'createPgWalletLedger' -ErrorAction Stop
Select-String -Path orchestrator\storage\pg-tenant-stripe-runs-store.js -Pattern 'createPgRunStore','createPgTenantStore' -ErrorAction Stop
Select-String -Path orchestrator\storage\errors.js -Pattern 'InsufficientBalanceError' -ErrorAction Stop
Select-String -Path orchestrator\storage\migrator.js -Pattern 'runMigrations' -ErrorAction Stop
Get-ChildItem orchestrator\storage\migrations -File | Select-Object -ExpandProperty Name
```

Expected: every `Select-String` prints a matching line; the migrations listing shows `0001_tenants.sql` through `0004_runs.sql`. If any command fails, STOP and report the missing seam input; do not write substitute modules.

- [ ] **Step 3: Install dependencies from the lockfile**

```powershell
npm ci
```

Expected: exit 0; `node_modules` created (it is absent in this checkout).

- [ ] **Step 4: Record the test baseline**

```powershell
npm test 2>&1 | Tee-Object -FilePath "$env:TEMP\aal-baseline.txt"
Select-String -Path "$env:TEMP\aal-baseline.txt" -Pattern '^Tests:','^Test Suites:'
```

Expected: `Tests:` and `Test Suites:` lines printed. Record both numbers in the Task 7 report. If the baseline already has failing suites that depend on Postgres, note them and stop to report, because the pass totals below assume a green baseline.

- [ ] **Step 5: Commit nothing.** Task 0 produces no diff.

---

## Task 1: Postgres service in docker-compose

**Files:**
- Modify: `docker-compose.yml`
- Create: `infra/postgres/init/01-create-test-db.sql`

- [ ] **Step 1: Create the init script that makes the test database**

Create `infra/postgres/init/01-create-test-db.sql` with exactly:

```sql
CREATE DATABASE aal_test;
```

- [ ] **Step 2: Add the postgres service and its named volume**

In `docker-compose.yml`, insert this service between the existing `api` block and the `web:` service (keep the existing `api` and `web` services byte-identical). Add `pg-data:` under the top-level `volumes:` key alongside `aal-data:`.

```yaml
  postgres:
    image: postgres:16
    environment:
      POSTGRES_USER: aal
      POSTGRES_PASSWORD: aal
      POSTGRES_DB: aal_dev
    ports:
      - "5432:5432"
    volumes:
      - pg-data:/var/lib/postgresql/data
      - ./infra/postgres/init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U aal -d aal_dev"]
      interval: 5s
      timeout: 3s
      retries: 10
```

and the top-level volumes block becomes:

```yaml
volumes:
  aal-data:
  pg-data:
```

Note: the `aal:aal` credential is for local development only. Production uses Neon credentials from the environment.

- [ ] **Step 3: Validate the compose file**

```powershell
docker compose config --quiet
echo "exit=$LASTEXITCODE"
```

Expected: `exit=0` and no output from `config --quiet`. If Docker is not installed, record that in the task report; this step and Task 7 Step 3 are then blocked, and the pg-mem path (Task 7 Step 2) still proceeds.

- [ ] **Step 4: Start Postgres and verify health with actual output**

```powershell
docker compose up -d postgres
docker compose ps postgres
docker compose exec -T postgres pg_isready -U aal -d aal_test
docker compose exec -T postgres psql -U aal -d aal_test -c "SELECT current_database();"
```

Expected:
- `docker compose ps postgres` shows `(healthy)` in the STATUS column (if it still shows `starting`, re-run the command after a short wait; do not loop).
- `pg_isready` prints `/var/run/postgresql:5432 - accepting connections`.
- `psql` prints a result row `aal_test`.

If `aal_test` is missing (the volume existed before the init script was added), run:

```powershell
docker compose exec -T postgres psql -U aal -d aal_dev -c "CREATE DATABASE aal_test;"
```

- [ ] **Step 5: Commit**

```powershell
git add docker-compose.yml infra/postgres/init/01-create-test-db.sql
git commit -m "chore(db): add postgres:16 compose service with test db and healthcheck" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Install the test dependencies

**Files:**
- Modify: `package.json`, `package-lock.json`

- [ ] **Step 1: Check for an existing pg dependency**

```powershell
node -e "const p=require('./package.json'); console.log('pg=' + (p.dependencies.pg || 'absent')); console.log('pg-mem=' + (p.devDependencies['pg-mem'] || 'absent'))"
```

Expected: `pg=` a version (from the pg-pool plan) or `absent`.

- [ ] **Step 2: Install what is missing**

If `pg=absent`:

```powershell
npm install pg@^8.11.3 --save
```

Always:

```powershell
npm install pg-mem@^3 --save-dev
```

- [ ] **Step 3: Verify the modules load**

```powershell
node -e "const {Pool}=require('pg'); const {newDb}=require('pg-mem'); const {Pool: MP}=newDb().adapters.createPg(); console.log('pg ok', typeof Pool, 'pg-mem ok', typeof MP)"
```

Expected output: `pg ok function pg-mem ok function`.

- [ ] **Step 4: Commit**

```powershell
git add package.json package-lock.json
git commit -m "chore(test): add pg-mem devDependency for storage contract fallback" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Backend selector helper (TDD)

**Files:**
- Create: `orchestrator/test/storage/pg-test-env.test.js` (written first)
- Create: `orchestrator/test/storage/pg-test-env.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/storage/pg-test-env.test.js`:

```js
'use strict';

const {
  selectTestBackend,
  openTestPool,
  REAL,
  PGMEM,
} = require('./pg-test-env');

describe('selectTestBackend', () => {
  test('throws loudly when neither TEST_DATABASE_URL nor STORAGE_TEST_PGMEM=1 is set', () => {
    expect(() => selectTestBackend({})).toThrow(/TEST_DATABASE_URL/);
    expect(() => selectTestBackend({ STORAGE_TEST_PGMEM: '0' })).toThrow(/TEST_DATABASE_URL/);
  });

  test('selects pg-mem only when STORAGE_TEST_PGMEM=1 is explicit', () => {
    expect(selectTestBackend({ STORAGE_TEST_PGMEM: '1' })).toEqual({ kind: PGMEM });
  });

  test('TEST_DATABASE_URL wins over the pg-mem flag and never falls back', () => {
    const url = 'postgres://u:p@127.0.0.1:1/x';
    expect(selectTestBackend({ TEST_DATABASE_URL: url, STORAGE_TEST_PGMEM: '1' })).toEqual({
      kind: REAL,
      connectionString: url,
    });
  });
});

describe('openTestPool', () => {
  test('an unreachable TEST_DATABASE_URL rejects loudly and does not fall back to pg-mem', async () => {
    const backend = selectTestBackend({
      TEST_DATABASE_URL: 'postgres://u:p@127.0.0.1:1/x',
      STORAGE_TEST_PGMEM: '1',
    });
    await expect(openTestPool(backend)).rejects.toThrow(/unreachable/);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

```powershell
npx jest orchestrator/test/storage/pg-test-env.test.js
```

Expected: FAIL with `Cannot find module './pg-test-env'`.

- [ ] **Step 3: Write the helper**

Create `orchestrator/test/storage/pg-test-env.js`:

```js
'use strict';

const { Pool } = require('pg');

const REAL = 'real-postgres';
const PGMEM = 'pg-mem';

function selectTestBackend(env = process.env) {
  if (typeof env.TEST_DATABASE_URL === 'string' && env.TEST_DATABASE_URL.length > 0) {
    return { kind: REAL, connectionString: env.TEST_DATABASE_URL };
  }
  if (env.STORAGE_TEST_PGMEM === '1') {
    return { kind: PGMEM };
  }
  throw new Error(
    'storage tests need a backend: set TEST_DATABASE_URL (real Postgres, see docker-compose.yml) ' +
      'or STORAGE_TEST_PGMEM=1 (in-process pg-mem fallback)'
  );
}

async function openTestPool(backend) {
  if (backend.kind === PGMEM) {
    const { newDb } = require('pg-mem');
    const { Pool: MemPool } = newDb().adapters.createPg();
    const pool = new MemPool({ max: 20 });
    return { pool, backend, close: () => pool.end() };
  }
  const pool = new Pool({
    connectionString: backend.connectionString,
    max: 20,
    connectionTimeoutMillis: 3000,
  });
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    await pool.end().catch(() => {});
    throw new Error('TEST_DATABASE_URL is set but Postgres is unreachable: ' + err.message);
  }
  return { pool, backend, close: () => pool.end() };
}

module.exports = { selectTestBackend, openTestPool, REAL, PGMEM };
```

Note: the pool `max: 20` is deliberate. The concurrency tests issue 20 simultaneous statements; a smaller pool would queue them and weaken the race being tested.

- [ ] **Step 4: Run it and confirm it passes**

```powershell
npx jest orchestrator/test/storage/pg-test-env.test.js --verbose
```

Expected output: the verbose list shows the four test names under `selectTestBackend` and `openTestPool` with a passing mark each, then:

```
Tests:       4 passed, 4 total
Test Suites: 1 passed, 1 total
```

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/test/storage/pg-test-env.js orchestrator/test/storage/pg-test-env.test.js
git commit -m "test(storage): add backend selector that fails loudly without a db" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Adapters onto the flat-file and Postgres backends

**Files:**
- Create: `orchestrator/test/storage/adapters.js`

- [ ] **Step 1: Write the adapters**

Create `orchestrator/test/storage/adapters.js`:

```js
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createTenantContext } = require('../../tenant-scope');
const wallet = require('../../wallet');
const { readTenantLedger } = require('../../tenant-ledger');
const { createTenantStore } = require('../../tenant-store');

const MICRO = 1000000;

function hex() {
  return crypto.randomBytes(4).toString('hex');
}

const FLAT_CAPS = Object.freeze({
  debitBalanceEnforced: false,
  debitRequiresIdemKey: false,
  insufficientBalanceError: false,
  runStore: false,
  stripeResolution: true,
});

const PG_CAPS = Object.freeze({
  debitBalanceEnforced: true,
  debitRequiresIdemKey: true,
  insufficientBalanceError: true,
  runStore: true,
  stripeResolution: true,
});

function makeFlatFileAdapter() {
  const baseRunsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-flat-'));
  const tenantStore = createTenantStore(path.join(baseRunsDir, 'tenant-store.json'));
  return {
    kind: 'flat-file',
    caps: FLAT_CAPS,
    async newTenant(prefix) {
      return createTenantContext(prefix + hex());
    },
    async credit(ctx, { idemKey, amountMicros, stripeRef }) {
      const bal = wallet.creditWallet(baseRunsDir, ctx, {
        amountUsd: amountMicros / MICRO,
        stripeRef,
        idemKey,
      });
      return Math.round(bal * MICRO);
    },
    async debit(ctx, { priceMicros, runId }) {
      const bal = wallet.debitWallet(
        baseRunsDir,
        ctx,
        { provider: 'test', model: 'test', tokensIn: 0, tokensOut: 0, providerCostUsd: priceMicros / MICRO, runId },
        1
      );
      return Math.round(bal * MICRO);
    },
    async balance(ctx) {
      return Math.round(wallet.balanceOf(baseRunsDir, ctx) * MICRO);
    },
    async ledgerRows(ctx) {
      return readTenantLedger(baseRunsDir, ctx).map(row =>
        row.kind === 'credit'
          ? { kind: 'credit', idemKey: row.idem_key ?? null, amountMicros: Math.round(Number(row.amount_usd) * MICRO) }
          : { kind: 'debit', idemKey: null, amountMicros: Math.round(Number(row.marked_up_price_usd) * MICRO) }
      );
    },
    tenantStore: {
      linkCustomer: (customerId, tenantId) => tenantStore.linkCustomer(customerId, tenantId),
      resolveTenant: customerId => tenantStore.resolveTenant(customerId),
    },
    runStore: null,
    async close() {
      fs.rmSync(baseRunsDir, { recursive: true, force: true });
    },
  };
}

function makePgAdapter(pool) {
  const { createPgWalletLedger } = require('../../storage/pg-wallet-ledger');
  const { createPgTenantStore, createPgRunStore } = require('../../storage/pg-tenant-stripe-runs-store');
  const ledger = createPgWalletLedger({ pool });
  const tenants = createPgTenantStore({ pool });
  const runs = createPgRunStore({ pool });
  return {
    kind: 'pg',
    caps: PG_CAPS,
    async newTenant(prefix) {
      const ctx = createTenantContext(prefix + hex());
      await pool.query(
        'INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING',
        [ctx.tenantId]
      );
      return ctx;
    },
    credit: (ctx, opts) => ledger.credit(ctx, opts),
    debit: (ctx, opts) => ledger.debit(ctx, opts),
    balance: ctx => ledger.balance(ctx),
    async ledgerRows(ctx) {
      const res = await pool.query(
        'SELECT kind, idem_key, amount_micros FROM ledger_entries WHERE tenant_id = $1 ORDER BY entry_id',
        [ctx.tenantId]
      );
      return res.rows.map(r => ({ kind: r.kind, idemKey: r.idem_key, amountMicros: Number(r.amount_micros) }));
    },
    tenantStore: tenants,
    runStore: runs,
    async close() {},
  };
}

module.exports = { makeFlatFileAdapter, makePgAdapter, FLAT_CAPS, PG_CAPS, MICRO };
```

Notes on decisions in this file:
- `debit` on the flat-file ignores `idemKey` on purpose: the flat-file wallet has no such parameter, and the contract gates that check by capability.
- `ledgerRows` for pg reads the `ledger_entries` table name fixed by the schema plan; if the schema plan changed it, this is the only line to change.
- Modules are required lazily in `makePgAdapter` so the flat-file runner still loads when the Postgres modules are absent.

- [ ] **Step 2: Syntax check**

```powershell
node -e "const a=require('./orchestrator/test/storage/adapters.js'); console.log('adapters load ok', Object.keys(a).join(','))"
```

Expected output: `adapters load ok makeFlatFileAdapter,makePgAdapter,FLAT_CAPS,PG_CAPS,MICRO`.

- [ ] **Step 3: Commit**

```powershell
git add orchestrator/test/storage/adapters.js
git commit -m "test(storage): add flat-file and postgres adapters for the contract suite" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Shared contract suite and the flat-file runner (TDD)

**Files:**
- Create: `orchestrator/test/storage/contract.js`
- Create: `orchestrator/test/storage/flatfile-wallet.test.js`

- [ ] **Step 1: Write the shared contract suite**

Create `orchestrator/test/storage/contract.js`:

```js
'use strict';

const crypto = require('crypto');
const { InsufficientBalanceError } = require('../../storage/errors');
const { MICRO } = require('./adapters');

function hex() {
  return crypto.randomBytes(4).toString('hex');
}

function runContractSuite(makeAdapter, caps) {
  let a;
  beforeEach(() => {
    a = makeAdapter();
  });
  afterEach(async () => {
    await a.close();
  });

  test('credit is idempotent on idemKey: one row, counted once', async () => {
    const ctx = await a.newTenant('ct');
    await a.credit(ctx, { idemKey: 'evt_1', amountMicros: 10 * MICRO, stripeRef: 'pi_1' });
    const replay = await a.credit(ctx, { idemKey: 'evt_1', amountMicros: 10 * MICRO, stripeRef: 'pi_1' });
    expect(replay).toBe(10 * MICRO);
    const credits = (await a.ledgerRows(ctx)).filter(r => r.kind === 'credit');
    expect(credits).toHaveLength(1);
    expect(await a.balance(ctx)).toBe(10 * MICRO);
  });

  test('credit rejects a non-positive amount and leaves balance at zero', async () => {
    const ctx = await a.newTenant('ct');
    await expect(a.credit(ctx, { idemKey: 'evt_0', amountMicros: 0 })).rejects.toThrow();
    expect(await a.balance(ctx)).toBe(0);
  });

  test('debit reduces balance by the priced amount', async () => {
    const ctx = await a.newTenant('ct');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    const bal = await a.debit(ctx, { idemKey: 'run-1-call-1', priceMicros: 1500000, runId: 'run-1' });
    expect(bal).toBe(8500000);
    expect(await a.balance(ctx)).toBe(8500000);
  });

  if (caps.debitBalanceEnforced) {
    test('debit beyond balance throws InsufficientBalanceError and leaves balance unchanged', async () => {
      const ctx = await a.newTenant('ct');
      await a.credit(ctx, { idemKey: 'seed', amountMicros: 1 * MICRO });
      await expect(
        a.debit(ctx, { idemKey: 'd-1', priceMicros: 2 * MICRO, runId: 'r' })
      ).rejects.toBeInstanceOf(InsufficientBalanceError);
      expect(await a.balance(ctx)).toBe(1 * MICRO);
      expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(0);
    });
  }

  if (caps.insufficientBalanceError) {
    test('InsufficientBalanceError carries a stable name and code', async () => {
      const ctx = await a.newTenant('ct');
      const err = await a.debit(ctx, { idemKey: 'd-2', priceMicros: 1 * MICRO, runId: 'r' }).catch(e => e);
      expect(err).toBeInstanceOf(InsufficientBalanceError);
      expect(err.name).toBe('InsufficientBalanceError');
      expect(err.code).toBe('INSUFFICIENT_BALANCE');
    });
  }

  if (caps.debitRequiresIdemKey) {
    test('debit without idemKey is rejected and writes no row', async () => {
      const ctx = await a.newTenant('ct');
      await a.credit(ctx, { idemKey: 'seed', amountMicros: 5 * MICRO });
      const err = await a.debit(ctx, { priceMicros: 1 * MICRO, runId: 'r' }).catch(e => e);
      expect(err).toBeInstanceOf(Error);
      expect(String(err.message)).toMatch(/idemKey/);
      expect(await a.balance(ctx)).toBe(5 * MICRO);
      expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(0);
    });
  }

  test('wallet balances and ledger rows are isolated per tenant', async () => {
    const A = await a.newTenant('ta');
    const B = await a.newTenant('tb');
    await a.credit(A, { idemKey: 'evt_a', amountMicros: 10 * MICRO });
    expect(await a.balance(B)).toBe(0);
    expect(await a.ledgerRows(B)).toEqual([]);
  });

  test('the same idemKey in two tenants credits each tenant once', async () => {
    const A = await a.newTenant('ta');
    const B = await a.newTenant('tb');
    await a.credit(A, { idemKey: 'evt_shared', amountMicros: 10 * MICRO });
    await a.credit(B, { idemKey: 'evt_shared', amountMicros: 3 * MICRO });
    expect(await a.balance(A)).toBe(10 * MICRO);
    expect(await a.balance(B)).toBe(3 * MICRO);
  });

  if (caps.runStore) {
    test('a run stored for tenant A is invisible to tenant B', async () => {
      const A = await a.newTenant('ra');
      const B = await a.newTenant('rb');
      const runId = 'run-' + hex();
      await a.runStore.put(A, { runId, state: 'RUNNING', snapshot: {} });
      expect(await a.runStore.get(A, runId)).toMatchObject({ runId, state: 'RUNNING' });
      expect(await a.runStore.get(B, runId)).toBeNull();
      expect(await a.runStore.list(B)).toEqual([]);
      expect((await a.runStore.list(A)).map(r => r.runId)).toContain(runId);
    });
  }

  if (caps.stripeResolution) {
    test('a linked Stripe customer resolves to its tenant', async () => {
      const T = await a.newTenant('ts');
      const cus = 'cus_' + hex();
      await a.tenantStore.linkCustomer(cus, T.tenantId);
      const resolved = await a.tenantStore.resolveTenant(cus);
      expect(resolved).not.toBeNull();
      expect(resolved.tenantId).toBe(T.tenantId);
    });

    test('an unknown Stripe customer resolves to null (fail closed)', async () => {
      expect(await a.tenantStore.resolveTenant('cus_unknown_' + hex())).toBeNull();
    });

    test('relinking a Stripe customer moves resolution to the new tenant', async () => {
      const T1 = await a.newTenant('t1');
      const T2 = await a.newTenant('t2');
      const cus = 'cus_' + hex();
      await a.tenantStore.linkCustomer(cus, T1.tenantId);
      await a.tenantStore.linkCustomer(cus, T2.tenantId);
      expect((await a.tenantStore.resolveTenant(cus)).tenantId).toBe(T2.tenantId);
    });
  }
}

module.exports = { runContractSuite };
```

Count check: always-on tests are 5 (credit idempotent, credit non-positive, debit reduces, tenant isolation, same idemKey in two tenants). Gated: debitBalanceEnforced 1, insufficientBalanceError 1, debitRequiresIdemKey 1, runStore 1, stripeResolution 3. Full Postgres = 5 + 7 = 12. Flat-file (debitBalanceEnforced, insufficientBalanceError, debitRequiresIdemKey, runStore all false; stripeResolution true) = 5 + 3 = 8.

- [ ] **Step 2: Write the flat-file runner with explicit documented gaps**

Create `orchestrator/test/storage/flatfile-wallet.test.js`:

```js
'use strict';

const crypto = require('crypto');
const { makeFlatFileAdapter, FLAT_CAPS, MICRO } = require('./adapters');
const { runContractSuite } = require('./contract');

describe('storage contract [flat-file]', () => {
  runContractSuite(makeFlatFileAdapter, FLAT_CAPS);
});

describe('flat-file documented gaps (current behaviour, asserted on purpose)', () => {
  test('GAP: debit is not balance-enforced, so balance can go negative', async () => {
    const a = makeFlatFileAdapter();
    try {
      const ctx = await a.newTenant('gp' + crypto.randomBytes(2).toString('hex'));
      await a.credit(ctx, { idemKey: 'seed', amountMicros: 1 * MICRO });
      expect(await a.debit(ctx, { priceMicros: 2 * MICRO, runId: 'r' })).toBe(-1 * MICRO);
    } finally {
      await a.close();
    }
  });

  test('GAP: debit without idemKey is accepted (no idempotency on debits)', async () => {
    const a = makeFlatFileAdapter();
    try {
      const ctx = await a.newTenant('gq' + crypto.randomBytes(2).toString('hex'));
      await a.credit(ctx, { idemKey: 'seed', amountMicros: 5 * MICRO });
      expect(await a.debit(ctx, { priceMicros: 1 * MICRO, runId: 'r' })).toBe(4 * MICRO);
    } finally {
      await a.close();
    }
  });
});
```

These two tests are expected to FAIL the day the flat-file path is fixed or retired. That is intended: the failure forces whoever changes the flat-file wallet to flip these assertions, so the gap is never silent.

- [ ] **Step 3: Run the flat-file runner**

```powershell
npx jest orchestrator/test/storage/flatfile-wallet.test.js --verbose
```

Expected: `Tests:       10 passed, 10 total` and `Test Suites: 1 passed, 1 total`. The verbose list shows the 8 contract tests under `storage contract [flat-file]` and 2 tests under `flat-file documented gaps`. If `Cannot find module` errors appear for a sibling module, that is a flat-file path issue: fix the import, do not stub the wallet.

- [ ] **Step 4: Commit**

```powershell
git add orchestrator/test/storage/contract.js orchestrator/test/storage/flatfile-wallet.test.js
git commit -m "test(storage): shared contract suite with flat-file runner and documented gaps" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Concurrency suite

**Files:**
- Create: `orchestrator/test/storage/concurrency.js`

- [ ] **Step 1: Write the concurrency suite**

Create `orchestrator/test/storage/concurrency.js`:

```js
'use strict';

const { InsufficientBalanceError } = require('../../storage/errors');
const { MICRO } = require('./adapters');

function runConcurrencySuite(makeAdapter) {
  let a;
  beforeEach(() => {
    a = makeAdapter();
  });
  afterEach(async () => {
    await a.close();
  });

  test('20 concurrent credits with one idemKey: exactly one ledger row, balance equals one credit', async () => {
    const ctx = await a.newTenant('kc');
    const calls = Array.from({ length: 20 }, () =>
      a.credit(ctx, { idemKey: 'evt_same', amountMicros: 10 * MICRO, stripeRef: 'pi_same' })
    );
    const settled = await Promise.allSettled(calls);
    expect(settled.filter(s => s.status === 'rejected')).toEqual([]);
    const rows = (await a.ledgerRows(ctx)).filter(r => r.kind === 'credit' && r.idemKey === 'evt_same');
    expect(rows).toHaveLength(1);
    expect(await a.balance(ctx)).toBe(10 * MICRO);
  });

  test('15 concurrent debits of 1.00 against balance 10.00: exactly 10 succeed, never negative', async () => {
    const ctx = await a.newTenant('kd');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    const calls = Array.from({ length: 15 }, (_, i) =>
      a.debit(ctx, { idemKey: 'd-' + i, priceMicros: 1 * MICRO, runId: 'r-' + i })
    );
    const settled = await Promise.allSettled(calls);
    const ok = settled.filter(s => s.status === 'fulfilled');
    const failed = settled.filter(s => s.status === 'rejected');
    expect(ok).toHaveLength(10);
    expect(failed).toHaveLength(5);
    for (const f of failed) {
      expect(f.reason).toBeInstanceOf(InsufficientBalanceError);
    }
    expect(ok.every(s => s.value >= 0)).toBe(true);
    expect(await a.balance(ctx)).toBe(0);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(10);
  });

  test('20 concurrent debits with one idemKey: one debit row, balance reduced once', async () => {
    const ctx = await a.newTenant('kr');
    await a.credit(ctx, { idemKey: 'seed', amountMicros: 10 * MICRO });
    const calls = Array.from({ length: 20 }, () =>
      a.debit(ctx, { idemKey: 'd-same', priceMicros: 1 * MICRO, runId: 'r-same' })
    );
    const settled = await Promise.allSettled(calls);
    expect(settled.filter(s => s.status === 'rejected')).toEqual([]);
    expect((await a.ledgerRows(ctx)).filter(r => r.kind === 'debit')).toHaveLength(1);
    expect(await a.balance(ctx)).toBe(9 * MICRO);
  });
}

module.exports = { runConcurrencySuite };
```

Design notes for the executor (no comments go into the file): the adapter pool is `max: 20` (set in `pg-test-env.js`), so the 20 statements really are in flight together; the 15-debit case tests the boundary (5 must be refused, none may drive the balance below zero); the replayed debit must return the current balance without error, matching the credit replay rule in the contract.

- [ ] **Step 2: Syntax check**

```powershell
node -e "const c=require('./orchestrator/test/storage/concurrency.js'); console.log('concurrency loads ok', typeof c.runConcurrencySuite)"
```

Expected output: `concurrency loads ok function`. The suite is exercised for real in Task 7.

- [ ] **Step 3: Commit**

```powershell
git add orchestrator/test/storage/concurrency.js
git commit -m "test(storage): concurrency suite for credit replay and debit boundary" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Postgres runner, then run both backends

**Files:**
- Create: `orchestrator/test/storage/pg-contract.test.js`

- [ ] **Step 1: Write the runner**

Create `orchestrator/test/storage/pg-contract.test.js`:

```js
'use strict';

const path = require('path');
const { selectTestBackend, openTestPool } = require('./pg-test-env');
const { makePgAdapter, PG_CAPS } = require('./adapters');
const { runContractSuite } = require('./contract');
const { runConcurrencySuite } = require('./concurrency');
const { runMigrations } = require('../../storage/migrator');

const backend = selectTestBackend();
const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'storage', 'migrations');

let handle;

beforeAll(async () => {
  handle = await openTestPool(backend);
  await runMigrations(handle.pool, MIGRATIONS_DIR, { log: () => {} });
});

afterAll(async () => {
  if (handle) await handle.close();
});

const makeAdapter = () => makePgAdapter(handle.pool);

describe(`storage contract [${backend.kind}]`, () => {
  runContractSuite(makeAdapter, PG_CAPS);
});

describe(`storage concurrency [${backend.kind}]`, () => {
  runConcurrencySuite(makeAdapter);
});
```

Behaviour by design: `selectTestBackend()` runs at module load. With neither env var set, the file fails to load with the helper's message, so `npm test` shows a suite failure rather than a skip.

- [ ] **Step 2: Run against pg-mem (no Docker needed)**

```powershell
Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
$env:STORAGE_TEST_PGMEM = '1'
npx jest orchestrator/test/storage --verbose
```

Expected: `Test Suites: 4 passed, 4 total` and `Tests:       29 passed, 29 total`. The verbose output lists `storage contract [pg-mem]` with 12 tests and `storage concurrency [pg-mem]` with 3 tests.

If a pg-mem limitation fails a statement the store uses (for example `FOR UPDATE`, `ON CONFLICT`, or the identity column), STOP. Record the exact failing SQL and error text in the task report and leave the tests red. Do not weaken a test, do not gate the concurrency suite off for pg-mem, and do not add a pg-mem-only code path. The owner decides how to resolve it. Real Postgres (Step 3) is the authoritative concurrency result either way.

- [ ] **Step 3: Run against real Postgres**

```powershell
Remove-Item Env:STORAGE_TEST_PGMEM -ErrorAction SilentlyContinue
$env:TEST_DATABASE_URL = 'postgres://aal:aal@localhost:5432/aal_test'
npx jest orchestrator/test/storage --verbose
```

Expected: `Test Suites: 4 passed, 4 total` and `Tests:       29 passed, 29 total`. The verbose output lists `storage contract [real-postgres]` with 12 tests and `storage concurrency [real-postgres]` with 3 tests, including these names, each with a passing mark:

```
20 concurrent credits with one idemKey: exactly one ledger row, balance equals one credit
15 concurrent debits of 1.00 against balance 10.00: exactly 10 succeed, never negative
20 concurrent debits with one idemKey: one debit row, balance reduced once
```

Also verify the database was actually used (not pg-mem):

```powershell
docker compose exec -T postgres psql -U aal -d aal_test -c "SELECT count(*) AS debit_rows FROM ledger_entries WHERE kind = 'debit';"
```

Expected: a count greater than 0. The tests leave rows behind on purpose; each run uses fresh tenant ids.

Check the failure path too: with the database down, the run must fail loudly:

```powershell
docker compose stop postgres
npx jest orchestrator/test/storage/pg-contract.test.js 2>&1 | Select-String -Pattern 'unreachable'
docker compose start postgres
```

Expected: the Select-String prints a line containing `TEST_DATABASE_URL is set but Postgres is unreachable`. Then confirm `(healthy)` again via `docker compose ps postgres` before continuing.

- [ ] **Step 4: Run the full suite with the real database**

```powershell
$env:TEST_DATABASE_URL = 'postgres://aal:aal@localhost:5432/aal_test'
Remove-Item Env:STORAGE_TEST_PGMEM -ErrorAction SilentlyContinue
npm test 2>&1 | Tee-Object -FilePath "$env:TEMP\aal-after-pg.txt"
Select-String -Path "$env:TEMP\aal-after-pg.txt" -Pattern '^Tests:','^Test Suites:','FAIL '
```

Expected: `Tests:` equals the Task 0 baseline plus 29 and `Test Suites:` equals the baseline plus 4, with no `FAIL ` lines. Any new failure outside `orchestrator/test/storage` is a regression to report, not to fix here.

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/test/storage/pg-contract.test.js
git commit -m "test(storage): run contract and concurrency suites against postgres backend" -m "Verified: storage suite 29/29 under real-postgres and pg-mem. Baseline npm test recorded in Task 0." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Hand-off note for the stitch step

No code change. Record in the final report (not in a file):

- The three runner files and their expected counts (4, 10, 15).
- Any pg-mem limitation hit in Task 7 Step 2, with the exact SQL and error.
- Whether Docker was available (Task 1 Step 3) and therefore whether the real-Postgres run was executed.
- The env contract for s4 CI: `TEST_DATABASE_URL` must point at a Postgres service container, or CI must set `STORAGE_TEST_PGMEM=1` explicitly.

---

## Self-review checklist (executor)

- [ ] `npm test` output shows the actual `Tests:` and `Test Suites:` lines, not only the exit code.
- [ ] Real-Postgres run was executed against `aal_test`, and the `ledger_entries` query returned rows.
- [ ] No file in the storage test folder contains `test.skip`, `describe.skip`, `xit`, or an early `return` when an env var is missing.
- [ ] Each file in "Files touched" contains only ASCII (`Select-String -Path <file> -Pattern '[^\x00-\x7F]'` prints nothing).
- [ ] No changes under `orchestrator/storage/`, `orchestrator/wallet.js`, `orchestrator/tenant-store.js`, or `orchestrator/server.js`.
