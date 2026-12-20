# Postgres Pool and Transactional Wallet Ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `subagent-driven-development` or `executing-plans` to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking. Run every command from `E:\repos\AALS` in PowerShell 7.

**Goal:** Add a Postgres (Neon-compatible) connection pool and a transactional, idempotent, integer-micro-dollar wallet ledger in `orchestrator/storage/`, with the same method names as the file-backed `orchestrator/wallet.js`, and prove both backends against one shared contract suite.

**Architecture:** `orchestrator/storage/pg-pool.js` builds a `pg.Pool` from `DATABASE_URL` with TLS required by default and small serverless-friendly limits. `orchestrator/storage/pg-wallet.js` implements `creditWallet`, `debitWallet`, `balanceOf`, `hasSufficientBalance` and the `InsufficientBalance` error over a `pg` pool or client. Credits run in one transaction that inserts into `ledger_entries` with `ON CONFLICT (tenant_id, idem_key) DO NOTHING`. Debits lock the tenant's `wallets` row with `SELECT ... FOR UPDATE`, check idempotency, compare the balance to the marked-up price, and insert a negative ledger row in the same transaction. Balance is the `SUM(amount_micros)` over the tenant's ledger rows, so the append-only ledger stays the source of truth (ADR-022 derived-balance property). A shared contract suite runs against the file harness (`orchestrator/wallet.js`) and the Postgres harness (`orchestrator/storage/pg-wallet.js`).

**Tech stack:** Node.js >= 20, `pg` 8.x (new runtime dependency), Jest 29.7.0 (existing), PostgreSQL 16 for tests (local Docker container; Neon in production).

---

## Scope

In scope:
- `orchestrator/storage/pg-pool.js` (pool factory, TLS policy, limits, statement timeout).
- `orchestrator/storage/pg-wallet.js` (credit, debit, balance, sufficiency check, `InsufficientBalance`).
- Shared wallet contract suite with two harnesses (file and Postgres).
- Postgres-only tests: overdraft rejection, concurrent debits, concurrent duplicate debits, empty idemKey rejection, micro-dollar margin arithmetic.

Out of scope (owned by other plans, see Seams):
- The DDL and migration runner (`storage-interface-schema`).
- The `toMicros` / `fromMicros` helpers (`money-pricing-audit`).
- Switching `orchestrator/server.js` and the CLI from the file wallet to the Postgres wallet (server consolidation plan, s1).
- Stripe webhook wiring and top-up validation (s2 security hardening, s3 billing).
- Migrating existing flat-file ledgers into Postgres (s3 migration plan).

Non-goals: changing the pricing formula, adding a stored balance column, multi-currency.

## Seam contracts

### Inputs (must exist before Task 0 passes)

1. **Money helpers** from `money-pricing-audit`, exported by `orchestrator/money-math.js` next to the existing `round2` and `isFiniteNumber`:
   - `toMicros(usd)`: returns `Math.round(usd * 1000000)` as an integer for a finite number >= 0. Throws `TypeError` for non-number input and `RangeError` for non-finite or negative input.
   - `fromMicros(micros)`: returns `micros / 1000000` as a JavaScript number.
   - Money is never summed as floats in this plan; floats are converted only at the function boundary.

2. **Schema and migration runner** from `storage-interface-schema`, exported by `orchestrator/storage/migrate.js`:
   - `runMigrations(pool)`: idempotently applies the SQL files in `orchestrator/storage/migrations/` in lexical order and returns a promise.
   - Tables this plan relies on, with these names and constraints. If the schema plan differs, stop and reconcile before executing.
     - `tenants (id text primary key)`
     - `wallets (tenant_id text primary key references tenants(id), created_at timestamptz not null default now())`
     - `ledger_entries (id bigserial primary key, tenant_id text not null references tenants(id), kind text not null check (kind in ('credit','debit')), amount_micros bigint not null, idem_key text not null, stripe_ref text, run_id text, provider text, model text, tokens_in integer, tokens_out integer, provider_cost_micros bigint, marked_up_price_micros bigint, created_at timestamptz not null default now(), unique (tenant_id, idem_key))`
   - Sign convention: credits store a positive `amount_micros`; debits store a negative `amount_micros` equal to `-marked_up_price_micros`.

### Outputs (this plan provides)

- `orchestrator/storage/pg-pool.js` exports `createPool(env)` and `POOL_DEFAULTS`.
- `orchestrator/storage/pg-wallet.js` exports `creditWallet`, `debitWallet`, `balanceOf`, `hasSufficientBalance`, `InsufficientBalance`.
- Every wallet function takes `pool` (or a `pg` client inside a transaction) as its first argument and a non-empty `tenantId` string as its second. Names and return types match `orchestrator/wallet.js`: balances and wallet results are USD numbers produced from integer micros.
- `orchestrator/test/wallet-contract.js` exports `defineWalletContract(label, makeHarness, describeFn)`. A future wallet backend passes by providing a harness with the methods listed in Task 3.

## Decisions made in this plan

- **Balance is derived, not stored.** `wallets` rows exist only as lock anchors. Balance = `SUM(amount_micros)` over the tenant's `ledger_entries`. A stored balance column would drift from the ledger.
- **Idempotency key scope.** `idem_key` is unique per tenant across credits and debits. Callers namespace keys per operation, for example `stripe:<event_id>` for credits and `run:<run_id>:debit` for debits. Reusing a credit key for a debit is a silent no-op; the callers must not do it.
- **Lock granularity.** Debits serialize per tenant through the `wallets` row lock. Credits do not take the lock; a concurrent credit can only raise the balance, so the overdraft check stays correct.
- **Read after lock.** The balance `SUM` runs as a statement after `SELECT ... FOR UPDATE` in the same transaction. Under READ COMMITTED each statement sees rows committed before it starts, so a debit that committed while this one waited is visible.
- **Retried debit returns the current balance.** It is not an error and is not re-checked against the balance, because the original charge already passed the check.
- **File wallet race is not fixed in place.** `orchestrator/wallet.js` keeps its scan-then-append code in this plan. It is the contract baseline for the file harness and is removed from the hosted path by the server consolidation plan (s1), which deletes it once `orchestrator/server.js` stops importing it. The race is closed for hosted billing by this plan's Postgres wallet, not by editing the file implementation.
- **pg returns BIGINT as strings.** Every BIGINT read goes through `::text` in SQL and `parseMicros` in code, which rejects values outside the safe integer range. No global `pg.types` override.
- **Postgres tests run with `--runInBand`** because they truncate shared tables; parallel Jest workers would race.

## File structure

Create:
- `orchestrator/storage/pg-pool.js`
- `orchestrator/storage/pg-wallet.js`
- `orchestrator/test/pg-pool.test.js`
- `orchestrator/test/pg-wallet.test.js`
- `orchestrator/test/wallet-contract.js`
- `orchestrator/test/wallet-contract-file.test.js`
- `orchestrator/test/wallet-contract-pg.test.js`
- `orchestrator/test/helpers/pg-test-support.js`
- `orchestrator/test/helpers/wallet-harness-file.js`
- `orchestrator/test/helpers/wallet-harness-pg.js`

Modify:
- `package.json` (add `pg` dependency)
- `package-lock.json` (regenerated by npm)
- `orchestrator/test/wallet-contract.js` (created in Task 3, extended in Task 6)

Do not touch: `orchestrator/wallet.js`, `orchestrator/tenant-ledger.js`, `orchestrator/ledger.js`, `orchestrator/money-math.js`, anything under `orchestrator/storage/migrations/`.

---

## Task 0: Verify seam preconditions and start the test database

**Files:** none modified.

- [ ] **Step 1: Confirm the money helpers exist**

Run (PowerShell):

```powershell
node -e "const m = require('./orchestrator/money-math'); console.log(typeof m.toMicros, typeof m.fromMicros, m.toMicros(1.5), m.fromMicros(1500000))"
```

Expected output: `function function 1500000 1.5`

If either helper is missing or the command throws, STOP. The `money-pricing-audit` plan has not landed. Report the blocker; do not add the helpers locally.

- [ ] **Step 2: Confirm the migration runner exists**

```powershell
Test-Path E:\repos\AALS\orchestrator\storage\migrate.js
```

Expected output: `True`. If `False`, STOP and report that `storage-interface-schema` has not landed.

- [ ] **Step 3: Confirm the file wallet baseline is green**

```powershell
npx jest orchestrator/test/wallet.test.js
```

Expected output: a `Tests:` line with `0 failed`. If it fails before any change, STOP and report; this plan assumes a green baseline.

- [ ] **Step 4: Start a local PostgreSQL 16 test database**

```powershell
docker run -d --name aals-pg-test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=aals_test -p 55432:5432 postgres:16-alpine
docker exec aals-pg-test pg_isready -U postgres -d aals_test
```

Expected output of the second command ends with `accepting connections`. Do not trust the `docker run` exit code alone. If the container already exists, run `docker start aals-pg-test` and repeat the `pg_isready` check. If Docker is unavailable, install PostgreSQL 16 locally, create database `aals_test` on port 55432, and continue; nothing else in this plan changes.

Set these in the PowerShell session before every Postgres command in this plan:

```powershell
$env:TEST_DATABASE_URL = 'postgres://postgres:test@localhost:55432/aals_test'
$env:PG_SSL = 'disable'
```

---

## Task 1: Add the pg dependency

**Files:**
- Modify: `package.json`, `package-lock.json`

- [ ] **Step 1: Install pg**

```powershell
npm install pg@^8.11.0
```

Expected output: `added N packages` with no `ERR!` lines.

- [ ] **Step 2: Verify the dependency is recorded**

```powershell
node -e "console.log(require('./package.json').dependencies.pg)"
```

Expected output: `^8.11.0`

- [ ] **Step 3: Commit**

```powershell
git add package.json package-lock.json
git commit -m "chore(storage): add pg dependency for Postgres wallet ledger" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Pool factory (TDD)

**Files:**
- Create: `orchestrator/test/pg-pool.test.js`
- Create: `orchestrator/storage/pg-pool.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/pg-pool.test.js`:

```javascript
'use strict';

const { createPool, POOL_DEFAULTS } = require('../storage/pg-pool');

const NEON_URL = 'postgres://app:secret@ep-example-123.us-east-2.aws.neon.tech/aals?sslmode=require';

describe('createPool', () => {
  test('throws when DATABASE_URL is missing', () => {
    expect(() => createPool({})).toThrow('DATABASE_URL is required');
  });

  test('requires TLS with certificate verification by default', () => {
    const pool = createPool({ DATABASE_URL: NEON_URL });
    expect(pool.options.ssl).toEqual({ rejectUnauthorized: true });
  });

  test('strips sslmode from the URL so the explicit ssl option is authoritative', () => {
    const pool = createPool({ DATABASE_URL: NEON_URL });
    expect(pool.options.connectionString).not.toMatch(/sslmode/);
    expect(pool.options.connectionString).toMatch(/ep-example-123\.us-east-2\.aws\.neon\.tech/);
  });

  test('PG_SSL=disable turns TLS off for local test databases', () => {
    const pool = createPool({
      DATABASE_URL: 'postgres://postgres:test@localhost:55432/aals_test',
      PG_SSL: 'disable',
    });
    expect(pool.options.ssl).toBe(false);
  });

  test('applies serverless-friendly limits', () => {
    const pool = createPool({ DATABASE_URL: NEON_URL });
    expect(POOL_DEFAULTS.max).toBe(5);
    expect(pool.options.max).toBe(5);
    expect(pool.options.idleTimeoutMillis).toBe(30000);
    expect(pool.options.connectionTimeoutMillis).toBe(10000);
    expect(pool.options.statement_timeout).toBe(15000);
  });

  test('PG_POOL_MAX overrides the default max', () => {
    const pool = createPool({ DATABASE_URL: NEON_URL, PG_POOL_MAX: '10' });
    expect(pool.options.max).toBe(10);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

```powershell
npx jest orchestrator/test/pg-pool.test.js
```

Expected output: the suite fails with `Cannot find module '../storage/pg-pool'`. This is the red state.

- [ ] **Step 3: Implement the pool factory**

Create `orchestrator/storage/pg-pool.js`:

```javascript
'use strict';

const { Pool } = require('pg');

const POOL_DEFAULTS = Object.freeze({
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  statement_timeout: 15000,
});

// sslmode in the URL overrides the explicit ssl option inside pg, so it is
// removed here and the TLS policy is set in one place.
function normalizeUrl(raw) {
  const url = new URL(raw);
  url.searchParams.delete('sslmode');
  return url.toString();
}

function createPool(env = process.env) {
  const raw = env.DATABASE_URL;
  if (!raw) {
    throw new Error('DATABASE_URL is required');
  }
  const max = env.PG_POOL_MAX ? Number(env.PG_POOL_MAX) : POOL_DEFAULTS.max;
  if (!Number.isInteger(max) || max < 1) {
    throw new Error('PG_POOL_MAX must be a positive integer');
  }
  return new Pool({
    connectionString: normalizeUrl(raw),
    ssl: env.PG_SSL === 'disable' ? false : { rejectUnauthorized: true },
    max,
    idleTimeoutMillis: POOL_DEFAULTS.idleTimeoutMillis,
    connectionTimeoutMillis: POOL_DEFAULTS.connectionTimeoutMillis,
    statement_timeout: POOL_DEFAULTS.statement_timeout,
  });
}

module.exports = { createPool, POOL_DEFAULTS };
```

- [ ] **Step 4: Run the test and confirm it passes**

```powershell
npx jest orchestrator/test/pg-pool.test.js --verbose
```

Expected output: `Tests:       5 passed, 5 total`.

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/storage/pg-pool.js orchestrator/test/pg-pool.test.js
git commit -m "feat(storage): add Neon-ready pg pool factory with TLS policy and limits" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Shared wallet contract suite and file harness (baseline)

**Files:**
- Create: `orchestrator/test/wallet-contract.js`
- Create: `orchestrator/test/helpers/wallet-harness-file.js`
- Create: `orchestrator/test/wallet-contract-file.test.js`

A harness exposes: `enforcesOverdraft`, `setup()`, `teardown()`, `ensureTenant(id)`, `credit(tenantId, opts)`, `debit(tenantId, opts)` where `opts` includes `marginMultiplier`, `balance(tenantId)`, and `hasSufficient(tenantId, requiredUsd)`.

- [ ] **Step 1: Write the shared contract suite**

Create `orchestrator/test/wallet-contract.js`:

```javascript
'use strict';

function defineWalletContract(label, makeHarness, describeFn = describe) {
  describeFn(`wallet contract: ${label}`, () => {
    let h;

    beforeEach(async () => {
      h = makeHarness();
      await h.setup();
    });

    afterEach(async () => {
      await h.teardown();
    });

    const debitOpts = {
      runId: 'run_1',
      idemKey: 'run:run_1:debit',
      providerCostUsd: 1,
      marginMultiplier: 1.5,
      provider: 'claude',
      model: 'claude-test',
      tokensIn: 100,
      tokensOut: 50,
    };

    test('a single credit yields that balance', async () => {
      await h.ensureTenant('acme');
      const bal = await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_1', idemKey: 'evt_1' });
      expect(bal).toBe(10);
      expect(await h.balance('acme')).toBe(10);
    });

    test('a replayed credit with the same idemKey is not double-credited', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_1', idemKey: 'evt_1' });
      const bal = await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_1', idemKey: 'evt_1' });
      expect(bal).toBe(10);
      expect(await h.balance('acme')).toBe(10);
    });

    test('debit applies the margin (cost 1.00 at margin 1.5 -> -1.50)', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_2', idemKey: 'evt_2' });
      const bal = await h.debit('acme', { ...debitOpts });
      expect(bal).toBe(8.5);
      expect(await h.balance('acme')).toBe(8.5);
    });

    test('a retried debit with the same idemKey charges once', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_3', idemKey: 'evt_3' });
      await h.debit('acme', { ...debitOpts });
      const bal = await h.debit('acme', { ...debitOpts });
      expect(bal).toBe(8.5);
      expect(await h.balance('acme')).toBe(8.5);
    });

    test('hasSufficient compares against the current balance', async () => {
      await h.ensureTenant('acme');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_4', idemKey: 'evt_4' });
      expect(await h.hasSufficient('acme', 10)).toBe(true);
      expect(await h.hasSufficient('acme', 10.01)).toBe(false);
    });

    test('tenants do not see each other balances', async () => {
      await h.ensureTenant('acme');
      await h.ensureTenant('globex');
      await h.credit('acme', { amountUsd: 10, stripeRef: 'pi_5', idemKey: 'evt_5' });
      expect(await h.balance('globex')).toBe(0);
    });
  });
}

module.exports = { defineWalletContract };
```

- [ ] **Step 2: Write the file harness**

Create `orchestrator/test/helpers/wallet-harness-file.js`:

```javascript
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const wallet = require('../../wallet');
const { createTenantContext } = require('../../tenant-scope');

function makeFileHarness() {
  let dir;
  return {
    enforcesOverdraft: false,
    async setup() {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-contract-'));
    },
    async teardown() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
    async ensureTenant() {},
    async credit(tenantId, opts) {
      return wallet.creditWallet(dir, createTenantContext(tenantId), opts);
    },
    async debit(tenantId, { marginMultiplier, ...rest }) {
      return wallet.debitWallet(dir, createTenantContext(tenantId), rest, marginMultiplier);
    },
    async balance(tenantId) {
      return wallet.balanceOf(dir, createTenantContext(tenantId));
    },
    async hasSufficient(tenantId, requiredUsd) {
      return wallet.hasSufficientBalance(dir, createTenantContext(tenantId), requiredUsd);
    },
  };
}

module.exports = { makeFileHarness };
```

- [ ] **Step 3: Write the file contract entry point**

Create `orchestrator/test/wallet-contract-file.test.js`:

```javascript
'use strict';

const { defineWalletContract } = require('./wallet-contract');
const { makeFileHarness } = require('./helpers/wallet-harness-file');

defineWalletContract('file wallet', makeFileHarness);
```

- [ ] **Step 4: Run the file contract suite (baseline must be green)**

```powershell
npx jest orchestrator/test/wallet-contract-file.test.js --verbose
```

Expected output: 6 tests named `wallet contract: file wallet ...` all `PASS`, and `Tests:       6 passed, 6 total`.

If `tenants do not see each other balances` fails, the file harness does not isolate tenants; fix the harness, not the contract, before continuing.

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/test/wallet-contract.js orchestrator/test/helpers/wallet-harness-file.js orchestrator/test/wallet-contract-file.test.js
git commit -m "test(wallet): add shared wallet contract suite with file harness baseline" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Postgres test support and red tests

**Files:**
- Create: `orchestrator/test/helpers/pg-test-support.js`
- Create: `orchestrator/test/helpers/wallet-harness-pg.js`
- Create: `orchestrator/test/wallet-contract-pg.test.js`
- Create: `orchestrator/test/pg-wallet.test.js`

- [ ] **Step 1: Create the Postgres test support helper**

Create `orchestrator/test/helpers/pg-test-support.js`:

```javascript
'use strict';

const { createPool } = require('../../storage/pg-pool');
const { runMigrations } = require('../../storage/migrate');

function testPool(max = 5) {
  return createPool({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    PG_SSL: process.env.PG_SSL || 'disable',
    PG_POOL_MAX: String(max),
  });
}

async function resetDb(pool) {
  await runMigrations(pool);
  await pool.query('TRUNCATE ledger_entries, wallets, tenants RESTART IDENTITY CASCADE');
}

async function ensureTenant(pool, id) {
  await pool.query('INSERT INTO tenants (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [id]);
}

async function ledgerRows(pool, tenantId) {
  const { rows } = await pool.query(
    `SELECT kind, amount_micros::text AS amount_micros,
            provider_cost_micros::text AS provider_cost_micros,
            marked_up_price_micros::text AS marked_up_price_micros,
            idem_key
       FROM ledger_entries WHERE tenant_id = $1 ORDER BY id`,
    [tenantId]
  );
  return rows;
}

module.exports = { testPool, resetDb, ensureTenant, ledgerRows };
```

- [ ] **Step 2: Create the Postgres harness**

Create `orchestrator/test/helpers/wallet-harness-pg.js`:

```javascript
'use strict';

const wallet = require('../../storage/pg-wallet');
const { testPool, resetDb, ensureTenant } = require('./pg-test-support');

function makePgHarness() {
  let pool;
  return {
    enforcesOverdraft: true,
    async setup() {
      pool = testPool();
      await resetDb(pool);
    },
    async teardown() {
      await pool.end();
    },
    async ensureTenant(id) {
      await ensureTenant(pool, id);
    },
    credit(tenantId, opts) {
      return wallet.creditWallet(pool, tenantId, opts);
    },
    debit(tenantId, opts) {
      return wallet.debitWallet(pool, tenantId, opts);
    },
    balance(tenantId) {
      return wallet.balanceOf(pool, tenantId);
    },
    hasSufficient(tenantId, requiredUsd) {
      return wallet.hasSufficientBalance(pool, tenantId, requiredUsd);
    },
  };
}

module.exports = { makePgHarness };
```

The Postgres `debitWallet` takes `marginMultiplier` inside the options object, so this harness passes the contract's `debitOpts` through unchanged.

- [ ] **Step 3: Create the Postgres contract entry point (skipped without TEST_DATABASE_URL)**

Create `orchestrator/test/wallet-contract-pg.test.js`:

```javascript
'use strict';

const { defineWalletContract } = require('./wallet-contract');
const { makePgHarness } = require('./helpers/wallet-harness-pg');

const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

defineWalletContract('pg wallet', makePgHarness, describeIfDb);
```

- [ ] **Step 4: Write the Postgres-only tests**

Create `orchestrator/test/pg-wallet.test.js`:

```javascript
'use strict';

const { testPool, resetDb, ensureTenant, ledgerRows } = require('./helpers/pg-test-support');
const wallet = require('../storage/pg-wallet');

const { InsufficientBalance } = wallet;
const describeIfDb = process.env.TEST_DATABASE_URL ? describe : describe.skip;

describeIfDb('pg wallet (Postgres-specific behaviour)', () => {
  let pool;

  beforeEach(async () => {
    pool = testPool(10);
    await resetDb(pool);
    await ensureTenant(pool, 'acme');
  });

  afterEach(async () => {
    await pool.end();
  });

  test('creditWallet rejects an empty idemKey before writing anything', async () => {
    await expect(
      wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: '' })
    ).rejects.toThrow('idemKey is required');
    expect(await ledgerRows(pool, 'acme')).toEqual([]);
  });

  test('debitWallet rejects a missing idemKey before writing anything', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 5, idemKey: 'evt_seed' });
    await expect(
      wallet.debitWallet(pool, 'acme', {
        runId: 'run_x',
        providerCostUsd: 1,
        marginMultiplier: 1,
      })
    ).rejects.toThrow('idemKey is required');
    expect(await ledgerRows(pool, 'acme')).toHaveLength(1);
  });

  test('InsufficientBalance carries a stable code and both amounts in USD', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: 'evt_1' });
    const err = await wallet
      .debitWallet(pool, 'acme', {
        runId: 'run_1',
        idemKey: 'run:run_1:debit',
        providerCostUsd: 1,
        marginMultiplier: 1.5,
      })
      .catch(e => e);
    expect(err).toBeInstanceOf(InsufficientBalance);
    expect(err.code).toBe('INSUFFICIENT_BALANCE');
    expect(err.balanceUsd).toBe(1);
    expect(err.requiredUsd).toBe(1.5);
  });

  test('a rejected debit leaves the ledger unchanged', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: 'evt_1' });
    await expect(
      wallet.debitWallet(pool, 'acme', {
        runId: 'run_1',
        idemKey: 'run:run_1:debit',
        providerCostUsd: 1,
        marginMultiplier: 1.5,
      })
    ).rejects.toBeInstanceOf(InsufficientBalance);
    expect(await ledgerRows(pool, 'acme')).toHaveLength(1);
    expect(await wallet.balanceOf(pool, 'acme')).toBe(1);
  });

  test('marked-up price is computed in integer micro-dollars', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 1, idemKey: 'evt_1' });
    const bal = await wallet.debitWallet(pool, 'acme', {
      runId: 'run_2',
      idemKey: 'run:run_2:debit',
      providerCostUsd: 0.1,
      marginMultiplier: 1.3,
    });
    expect(bal).toBe(0.87);
    const rows = await ledgerRows(pool, 'acme');
    expect(rows[1]).toEqual({
      kind: 'debit',
      amount_micros: '-130000',
      provider_cost_micros: '100000',
      marked_up_price_micros: '130000',
      idem_key: 'run:run_2:debit',
    });
  });

  test('concurrent debits cannot overdraft the wallet', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 5, idemKey: 'evt_seed' });
    const attempts = Array.from({ length: 10 }, (_, i) =>
      wallet.debitWallet(pool, 'acme', {
        runId: `run_c${i}`,
        idemKey: `run:run_c${i}:debit`,
        providerCostUsd: 1,
        marginMultiplier: 1,
      })
    );
    const results = await Promise.allSettled(attempts);
    const ok = results.filter(r => r.status === 'fulfilled');
    const failed = results.filter(r => r.status === 'rejected');
    expect(ok).toHaveLength(5);
    expect(failed).toHaveLength(5);
    failed.forEach(r => expect(r.reason).toBeInstanceOf(InsufficientBalance));
    expect(await wallet.balanceOf(pool, 'acme')).toBe(0);
    const debits = (await ledgerRows(pool, 'acme')).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(5);
  });

  test('concurrent duplicate debits charge exactly once', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 10, idemKey: 'evt_seed' });
    const same = {
      runId: 'run_dup',
      idemKey: 'run:run_dup:debit',
      providerCostUsd: 1,
      marginMultiplier: 1,
    };
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => wallet.debitWallet(pool, 'acme', same))
    );
    expect(results.every(r => r.status === 'fulfilled')).toBe(true);
    expect(await wallet.balanceOf(pool, 'acme')).toBe(9);
    const debits = (await ledgerRows(pool, 'acme')).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(1);
  });

  test('hasSufficientBalance compares integer micros, not floats', async () => {
    await wallet.creditWallet(pool, 'acme', { amountUsd: 0.3, idemKey: 'evt_1' });
    expect(await wallet.hasSufficientBalance(pool, 'acme', 0.3)).toBe(true);
    expect(await wallet.hasSufficientBalance(pool, 'acme', 0.300001)).toBe(false);
  });
});
```

- [ ] **Step 5: Run the Postgres tests and confirm they fail for the right reason**

```powershell
npx jest --runInBand orchestrator/test/pg-wallet.test.js orchestrator/test/wallet-contract-pg.test.js
```

Expected output: both suites fail with `Cannot find module '../storage/pg-wallet'` (or `'../../storage/pg-wallet'`). If they fail with a connection error instead, the container from Task 0 Step 4 is not running; fix that before continuing.

- [ ] **Step 6: Commit the red tests**

```powershell
git add orchestrator/test/helpers/pg-test-support.js orchestrator/test/helpers/wallet-harness-pg.js orchestrator/test/wallet-contract-pg.test.js orchestrator/test/pg-wallet.test.js
git commit -m "test(wallet): add failing Postgres wallet contract and behaviour tests" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Implement credit, balance, and sufficiency

**Files:**
- Create: `orchestrator/storage/pg-wallet.js`

- [ ] **Step 1: Write the module (credit, balance, sufficiency; debit comes in Task 6)**

Create `orchestrator/storage/pg-wallet.js`:

```javascript
'use strict';

const { toMicros, fromMicros } = require('../money-math');

class InsufficientBalance extends Error {
  constructor(tenantId, balanceMicros, requiredMicros) {
    super(`insufficient balance for tenant ${tenantId}`);
    this.name = 'InsufficientBalance';
    this.code = 'INSUFFICIENT_BALANCE';
    this.balanceUsd = fromMicros(balanceMicros);
    this.requiredUsd = fromMicros(requiredMicros);
  }
}

function requireTenantId(tenantId) {
  if (typeof tenantId !== 'string' || tenantId.length === 0) {
    throw new Error('tenantId is required (non-empty string)');
  }
}

function requireIdemKey(idemKey) {
  if (typeof idemKey !== 'string' || idemKey.trim().length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }
}

function parseMicros(text) {
  const n = Number(text);
  if (!Number.isSafeInteger(n)) {
    throw new Error('ledger balance is outside the safe integer range');
  }
  return n;
}

async function balanceMicros(queryable, tenantId) {
  const { rows } = await queryable.query(
    'SELECT COALESCE(SUM(amount_micros), 0)::text AS total FROM ledger_entries WHERE tenant_id = $1',
    [tenantId]
  );
  return parseMicros(rows[0].total);
}

async function withTx(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function creditWallet(pool, tenantId, { amountUsd, stripeRef, idemKey } = {}) {
  requireTenantId(tenantId);
  requireIdemKey(idemKey);
  const amountMicros = toMicros(amountUsd);
  if (amountMicros <= 0) {
    throw new Error('amountUsd must be at least one micro-dollar');
  }
  await withTx(pool, async client => {
    await client.query(
      'INSERT INTO wallets (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING',
      [tenantId]
    );
    await client.query(
      `INSERT INTO ledger_entries (tenant_id, kind, amount_micros, idem_key, stripe_ref)
       VALUES ($1, 'credit', $2, $3, $4)
       ON CONFLICT (tenant_id, idem_key) DO NOTHING`,
      [tenantId, amountMicros, idemKey, stripeRef || null]
    );
  });
  return balanceOf(pool, tenantId);
}

async function balanceOf(queryable, tenantId) {
  requireTenantId(tenantId);
  return fromMicros(await balanceMicros(queryable, tenantId));
}

async function hasSufficientBalance(queryable, tenantId, requiredUsd) {
  requireTenantId(tenantId);
  const requiredMicros = toMicros(requiredUsd);
  return (await balanceMicros(queryable, tenantId)) >= requiredMicros;
}

module.exports = {
  InsufficientBalance,
  creditWallet,
  balanceOf,
  hasSufficientBalance,
};
```

- [ ] **Step 2: Run the Postgres contract suite**

```powershell
npx jest --runInBand orchestrator/test/wallet-contract-pg.test.js --verbose
```

Expected output: `a single credit yields that balance`, `a replayed credit with the same idemKey is not double-credited`, `hasSufficient compares against the current balance` and `tenants do not see each other balances` PASS. The three debit-dependent tests (`debit applies the margin`, `a retried debit with the same idemKey charges once`) FAIL with `wallet.debitWallet is not a function`. This is the expected red state for Task 6.

- [ ] **Step 3: Commit**

```powershell
git add orchestrator/storage/pg-wallet.js
git commit -m "feat(storage): add transactional idempotent credit and balance to pg wallet" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Implement debit with row lock, idempotency, and overdraft rejection

**Files:**
- Modify: `orchestrator/test/wallet-contract.js` (add overdraft contract)
- Modify: `orchestrator/storage/pg-wallet.js`

- [ ] **Step 1: Add the overdraft contract test**

In `orchestrator/test/wallet-contract.js`, insert this block immediately before the closing `});` of the `describeFn(...)` call (after the `tenants do not see each other balances` test):

```javascript

    (makeHarness().enforcesOverdraft ? test : test.skip)(
      'debit below the marked-up price is rejected and leaves balance unchanged',
      async () => {
        await h.ensureTenant('acme');
        await h.credit('acme', { amountUsd: 1, stripeRef: 'pi_6', idemKey: 'evt_6' });
        await expect(h.debit('acme', { ...debitOpts })).rejects.toThrow();
        expect(await h.balance('acme')).toBe(1);
      }
    );
```

`makeHarness()` only builds closures and performs no I/O, so calling it at definition time is safe. `h` is not yet assigned at definition time, so the flag must come from `makeHarness()`, not `h`.

- [ ] **Step 2: Run the contract suite and confirm the new and debit tests fail**

```powershell
npx jest --runInBand orchestrator/test/wallet-contract-pg.test.js --verbose
```

Expected output: the overdraft test and the margin and retry debit tests FAIL with `wallet.debitWallet is not a function`.

- [ ] **Step 3: Implement debitWallet and export it**

In `orchestrator/storage/pg-wallet.js`, insert this function immediately before `module.exports`:

```javascript
async function debitWallet(
  pool,
  tenantId,
  { runId, idemKey, providerCostUsd, marginMultiplier, provider, model, tokensIn, tokensOut } = {}
) {
  requireTenantId(tenantId);
  requireIdemKey(idemKey);
  const providerCostMicros = toMicros(providerCostUsd);
  if (typeof marginMultiplier !== 'number' || !Number.isFinite(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
  }
  const markedUpMicros = Math.round(providerCostMicros * marginMultiplier);
  if (!Number.isSafeInteger(markedUpMicros)) {
    throw new Error('marked-up price is outside the safe integer range');
  }

  return withTx(pool, async client => {
    await client.query(
      'INSERT INTO wallets (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING',
      [tenantId]
    );
    await client.query('SELECT tenant_id FROM wallets WHERE tenant_id = $1 FOR UPDATE', [tenantId]);

    const seen = await client.query(
      'SELECT 1 FROM ledger_entries WHERE tenant_id = $1 AND idem_key = $2',
      [tenantId, idemKey]
    );
    if (seen.rowCount > 0) {
      return fromMicros(await balanceMicros(client, tenantId));
    }

    const balance = await balanceMicros(client, tenantId);
    if (balance < markedUpMicros) {
      throw new InsufficientBalance(tenantId, balance, markedUpMicros);
    }

    await client.query(
      `INSERT INTO ledger_entries
         (tenant_id, kind, amount_micros, idem_key, run_id, provider, model,
          tokens_in, tokens_out, provider_cost_micros, marked_up_price_micros)
       VALUES ($1, 'debit', $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (tenant_id, idem_key) DO NOTHING`,
      [
        tenantId,
        -markedUpMicros,
        idemKey,
        runId || null,
        provider || null,
        model || null,
        tokensIn ?? null,
        tokensOut ?? null,
        providerCostMicros,
        markedUpMicros,
      ]
    );
    return fromMicros(balance - markedUpMicros);
  });
}
```

Then replace the exports block at the bottom of the file with:

```javascript
module.exports = {
  InsufficientBalance,
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
};
```

- [ ] **Step 4: Run the Postgres contract suite and the Postgres-specific tests**

```powershell
npx jest --runInBand orchestrator/test/wallet-contract-pg.test.js orchestrator/test/pg-wallet.test.js --verbose
```

Expected output: every test in both files PASS and the summary has `0 skipped`. If the skipped count is non-zero, `TEST_DATABASE_URL` is not set in this shell; set it (Task 0 Step 4) and rerun.

The following must all pass: `debit applies the margin`, `a retried debit with the same idemKey charges once`, `debit below the marked-up price is rejected`, `marked-up price is computed in integer micro-dollars`, `concurrent debits cannot overdraft the wallet`, `concurrent duplicate debits charge exactly once`.

- [ ] **Step 5: Re-run the file contract suite to confirm the baseline is unchanged**

```powershell
npx jest orchestrator/test/wallet-contract-file.test.js --verbose
```

Expected output: `5 passed` and `1 skipped` (the overdraft case, skipped because the file harness has `enforcesOverdraft: false`).

- [ ] **Step 6: Commit**

```powershell
git add orchestrator/storage/pg-wallet.js orchestrator/test/wallet-contract.js
git commit -m "feat(storage): add row-locked idempotent debit with overdraft rejection" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Full verification

**Files:** none modified unless a check below fails.

- [ ] **Step 1: Run the whole Jest suite with the database available**

```powershell
$env:TEST_DATABASE_URL = 'postgres://postgres:test@localhost:55432/aals_test'
$env:PG_SSL = 'disable'
npx jest --runInBand
```

Expected output: `Test Suites: N passed, N total` with the four new suites (`pg-pool`, `pg-wallet`, `wallet-contract-pg`, `wallet-contract-file`) in the PASS list. The only allowed skip is the file backend's overdraft case. Any failure in `wallet.test.js`, `tenant-ledger.test.js` or `ledger.test.js` means the change broke the file path; stop and fix it before continuing.

- [ ] **Step 2: Confirm graceful skip without the database**

```powershell
Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
npx jest --runInBand orchestrator/test/wallet-contract-pg.test.js orchestrator/test/pg-wallet.test.js
npx jest orchestrator/test/pg-pool.test.js
```

Expected output: the first command reports its suites as `skipped` with `0 failed`; the second reports `Tests: 5 passed, 5 total`.

- [ ] **Step 3: Check that the Postgres module has no float money arithmetic**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\storage\pg-wallet.js -Pattern 'parseFloat|toFixed|round2|\* 1\.'
```

Expected output: exactly one match, the `Math.round(providerCostMicros * marginMultiplier)` line, matched by `\* 1\.` only if the multiplier literal is written that way; the match list must contain no `parseFloat`, `toFixed` or `round2` lines.

- [ ] **Step 4: Check ASCII-only encoding in every new file**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\storage\pg-pool.js,E:\repos\AALS\orchestrator\storage\pg-wallet.js,E:\repos\AALS\orchestrator\test\wallet-contract.js,E:\repos\AALS\orchestrator\test\wallet-contract-pg.test.js,E:\repos\AALS\orchestrator\test\wallet-contract-file.test.js,E:\repos\AALS\orchestrator\test\pg-wallet.test.js,E:\repos\AALS\orchestrator\test\pg-pool.test.js,E:\repos\AALS\orchestrator\test\helpers\pg-test-support.js,E:\repos\AALS\orchestrator\test\helpers\wallet-harness-pg.js,E:\repos\AALS\orchestrator\test\helpers\wallet-harness-file.js -Pattern '[^\x00-\x7F]'
```

Expected output: no lines. Any match must be replaced with ASCII before the final commit.

- [ ] **Step 5: Confirm the file-backed path is untouched**

```powershell
git diff --stat -- orchestrator/wallet.js orchestrator/tenant-ledger.js orchestrator/money-math.js orchestrator/ledger.js
```

Expected output: no lines.

- [ ] **Step 6: Commit fixes, only if Steps 1 to 4 required any change**

If no file changed, skip this step. Otherwise:

```powershell
git add orchestrator/storage orchestrator/test
git commit -m "fix(storage): address pg wallet verification findings" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Acceptance checklist

- [ ] `createPool` refuses to start without `DATABASE_URL`, requires TLS with certificate verification unless `PG_SSL=disable`, strips `sslmode` from the URL, and applies max 5, idle 30s, connect 10s, statement timeout 15s.
- [ ] `creditWallet` is one transaction using `ON CONFLICT (tenant_id, idem_key) DO NOTHING`; a replay leaves the balance unchanged.
- [ ] `debitWallet` locks the `wallets` row with `FOR UPDATE`, returns the current balance without charging on an idempotent retry, throws `InsufficientBalance` (code `INSUFFICIENT_BALANCE`) when balance is below the marked-up price, and writes a negative `amount_micros` row with `marked_up_price_micros`.
- [ ] `creditWallet`, `debitWallet` and `hasSufficientBalance` reject an empty or non-string `idemKey` or `tenantId` before any SQL runs.
- [ ] Ten concurrent debits against a balance covering five produce exactly five debits and five `InsufficientBalance` rejections, ending at zero.
- [ ] Five concurrent duplicate debits produce one ledger row and one charge.
- [ ] The file and Postgres backends pass the same contract (credit, replay, margin, retry, sufficiency, tenant isolation); overdraft is enforced only where `enforcesOverdraft` is true.
- [ ] No money is summed or compared as float; the margin multiplier is the only non-integer input and is applied once, then rounded to integer micros.

## Risks and open items

- **Seam drift.** If `storage-interface-schema` names a column differently (for example `amount` instead of `amount_micros`), every SQL statement in `pg-wallet.js` changes. Reconcile before Task 4, not after.
- **Neon pooler.** Neon's pooled endpoint runs transaction-level pooling. Transactions and `FOR UPDATE` are safe there. The `statement_timeout` client option may be rejected by the pooler at startup; if so, move it into the connection URL as `options=-c statement_timeout=15000`. Verify against the real Neon endpoint in the s3 deploy plan.
- **CA certificates.** Certificate verification uses Node's default CA bundle. The Docker base image must include current CA certificates, or the connection fails closed. The deploy plan (s4) must pin a current base image.
- **Rounding rule.** `toMicros` and the margin `Math.round` must share one documented rounding rule. The expected values in these tests (100000 micros, 130000 micros) hold under round-half-up and under banker's rounding for these inputs, but the rule must be fixed once in `money-pricing-audit`.
