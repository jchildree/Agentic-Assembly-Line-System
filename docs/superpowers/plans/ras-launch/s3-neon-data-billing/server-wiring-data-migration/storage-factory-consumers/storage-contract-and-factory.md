# Storage Contract, File Adapter and createStore Factory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `subagent-driven-development` or `executing-plans` to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking. Run every command from `E:\repos\AALS` in PowerShell 7 (commands below are written for Git Bash where noted). Every file you write must be ASCII only: no em-dashes, no en-dashes, no smart quotes, no emoji. Use `--` only inside code or CLI flags.

**Goal:** Provide one frozen storage surface, `createStore({ env, dataDir })`, that returns the same object shape for the flat-file backend and the Postgres (Neon) backend. The file backend wraps the existing `wallet.js`, `tenant-ledger.js`, `tenant-store.js` and `ledger.js` without changing their on-disk format. A single shared contract suite runs the same cases against both backends. The three consumer plans (`debit-idempotency-key-design`, `webhook-and-api-rewire`, `cli-and-loop-wiring`) import only the names frozen here.

**Architecture:** Five new modules and two edited modules.

- `orchestrator/storage/index.js` exports `createStore`. It picks a backend from env, validates the result with `assertStoreShape`, and returns `{ kind, ledger, tenants, close }`.
- `orchestrator/storage/file-store.js` builds the file backend. It calls `createFileBackend` from the sibling plan `storage-interface-file-backend` for the wallet and tenant methods, and adds `appendCostLedgerEntry` and debit idempotency on top.
- `orchestrator/storage/pg-backend.js` builds the Postgres backend. It composes the sibling `pg-pool.js` and `pg-wallet.js` with tenant SQL against the `tenants` and `stripe_customers` tables from the sibling `neon-schema-migrations` plan.
- `orchestrator/storage/contract-suite.js` exports `defineStoreContract(label, makeStore)`, a Jest suite factory used by both backends.
- `orchestrator/wallet.js` (edited, additive only): `debitWalletMicros` accepts an optional `idemKey` and writes it as `idem_key` on the debit row. Existing callers that omit it are unaffected.
- `orchestrator/storage/pg-wallet.js` (edited only if the sibling version lacks idempotent debit; see Task 0 check C).

**Tech Stack:** Node 20 (CommonJS, `'use strict'`), `fs`, `path`, Jest 29.7.0 (`npx jest <path>`), `pg` 8.x (already added by the `storage-interface-schema` migrator plan), PostgreSQL 16 for the gated suite (docker-compose service named `postgres`, or Neon via `TEST_DATABASE_URL`).

**Branch:** `feat/ouroboros-console` or a child branch of it. Never commit to `main`.

---

## Decisions that reconcile the parent item with sibling plans

The parent item described USD-denominated methods (`amountUsd`) and a flat method surface (`resolveTenant`, `readTenantLedger` at top level). Sibling plans already fixed three things, and this plan follows them. Each deviation is listed so the owner can veto it before execution.

| Topic | Parent item text | This plan (frozen) | Why |
|---|---|---|---|
| Money unit | `amountUsd`, `providerCostUsd` | `amountMicros`, `providerCostMicros` (safe integers, micro-dollars) | ADR-0002 section 3 and the `money-pricing-audit` plan move all money to integer micros. A USD float surface would re-introduce float drift. HTTP edge converts with `usdToMicros` / `microsToUsd`. |
| Object shape | `createStore` returns methods directly | `{ kind, ledger: {...}, tenants: {...}, close() }` | The sibling `interface.js` `assertStoreShape` already requires this shape. Consumer plans call `store.ledger.creditWallet(...)`. |
| Tenant resolve name | `resolveTenant(customerId)` | `tenants.resolveTenantByStripeCustomer(customerId)` | Sibling `interface.js` name. Same semantics: customer id to tenant context or `null`. |
| Extra tenant method | not listed | `tenants.tierOf(ctx)` also exposed | `tenant-store.js` already has it; webhook and API need it. |
| Factory selection | "default file under NODE_ENV=test, postgres when DATABASE_URL is set" | Explicit `STORAGE_BACKEND` wins. Otherwise `DATABASE_URL` set means postgres (in every NODE_ENV). Otherwise file. | Unambiguous precedence. Under `NODE_ENV=test` with no `DATABASE_URL` the result is file, which satisfies the parent rule. |
| Postgres contract gate | `DATABASE_URL` | `TEST_DATABASE_URL` | Matches sibling `pg-contract-concurrency-tests` (`selectTestBackend`). Gating on `DATABASE_URL` would run destructive test resets against a developer's real database. |
| Debit idempotency | `debitWallet(..., { idemKey })` no-op on repeat | Same. `idemKey` is required by the factory surface; the file adapter stores it as `idem_key` on debit rows (additive field) | Sibling `debitWalletMicros` has no idem key yet. The `debit-idempotency-key-design` consumer plan owns the policy; this plan owns the mechanism. |
| Tenant pg methods | not specified | Implemented in `pg-backend.js` here | No sibling plan defines `resolveTenantByStripeCustomer`, `setTier`, `customerIdFor`, `linkCustomer` over Postgres. Without this, the Postgres half of the contract cannot exist. |

---

## Seam contracts

### Inputs this plan needs (must exist before Task 0 passes)

1. **From `money-pricing-audit`** (`orchestrator/money-micros.js`):
   - `usdToMicros(usd) -> integer` (`Math.round(usd * 1000000)`; throws on non-finite input).
   - `microsToUsd(micros) -> number` (`micros / 1000000`).
   - Used only by tests and by the file adapter's legacy read path. This plan does not convert money internally.

2. **From `storage-interface-schema/storage-interface-file-backend`**:
   - `orchestrator/storage/interface.js` exports `LEDGER_METHODS`, `TENANT_METHODS`, `assertStoreShape(backend)`.
   - `orchestrator/storage/file-backend.js` exports `createFileBackend({ runsDir, tenantStorePath, lockTimeoutMs?, lockStaleMs? })` returning `{ kind: 'file', ledger, tenants }`. Its `ledger` methods are async and take `(ctx, args)`.
   - `orchestrator/wallet.js` exports `creditWalletMicros`, `debitWalletMicros`, `balanceOfMicros`, `hasSufficientBalanceMicros`, all with `(baseRunsDir, tenantContext, ...)` signatures.

3. **From `storage-interface-schema/neon-schema-migrations`**:
   - `orchestrator/storage/migrator.js` exports `runMigrations(pool)`.
   - Tables `tenants(tenant_id PK)`, `ledger_entries(..., idem_key, amount_micros, ...)` with a partial unique index on `(tenant_id, idem_key) WHERE idem_key IS NOT NULL`, and `stripe_customers(stripe_customer_id UNIQUE, tenant_id FK, tier_status, tier_price_id, tier_updated_at)`.

4. **From `postgres-backend-wallet`**:
   - `orchestrator/storage/pg-pool.js` exports `createPool(env)` (requires `DATABASE_URL`, returns a `pg.Pool`).
   - `orchestrator/storage/pg-wallet.js` exports `creditWallet(pool, ctx, args)`, `debitWallet(pool, ctx, args, marginMultiplier)`, `balanceOf(pool, ctx)`, and `InsufficientBalance`. Its `debitWallet` must accept `idemKey` and return `{ balanceMicros }` without writing a row when the key already exists (Task 0 check C verifies this and Task 6 adds it if missing).

5. **From existing code, unchanged:** `orchestrator/tenant-scope.js` (`createTenantContext`, `TenantScopeError`), `orchestrator/tenant-store.js` (`createTenantStore`), `orchestrator/ledger.js`, `orchestrator/tenant-ledger.js`.

### Outputs this plan provides (frozen; consumed by the three consumer plans)

`require('orchestrator/storage')` (resolves to `orchestrator/storage/index.js`) exports:

- `createStore({ env = process.env, dataDir, backend? }) -> Promise<Store>`
  - `env.STORAGE_BACKEND`: `file` | `postgres` | unset.
  - `dataDir`: required for the file backend. Runs live in `<dataDir>/runs`, the tenant store in `<dataDir>/tenant-store.json`.
  - `backend` (optional): test-only override, `'file' | 'postgres'`, takes precedence over env.
- `Store = { kind: 'file' | 'postgres', ledger, tenants, close(): Promise<void> }`

`ledger` methods (all `async`; `ctx` is a `createTenantContext` result, fail closed on anything else):

| Method | Args | Returns | Rules |
|---|---|---|---|
| `creditWallet(ctx, { amountMicros, stripeRef, idemKey })` | `amountMicros` safe integer > 0; `idemKey` non-empty string | `{ balanceMicros }` | Repeat `idemKey` for the same tenant: no row, returns current balance. |
| `debitWallet(ctx, { provider, model, tokensIn, tokensOut, providerCostMicros, runId, idemKey }, marginMultiplier)` | `providerCostMicros` safe integer >= 0; `marginMultiplier` finite >= 1; `idemKey` non-empty string | `{ balanceMicros }` | Charge = `Math.round(providerCostMicros * marginMultiplier)`. No balance check (callers check with `hasSufficientBalance` first). Repeat `idemKey`: no row, returns current balance. |
| `readTenantLedger(ctx)` | none | array of rows for this tenant only | Rows as stored on disk (file) or mapped to the same field names (pg). |
| `appendCostLedgerEntry(ctx, { kind: 'cost', runId, provider, model, tokensIn, tokensOut, providerCostMicros, stage })` | as listed | `{ ok: true }` | Writes an informational row. Never affects balance. `kind` is forced to `cost`. |
| `balanceOf(ctx)` | none | `{ balanceMicros }` | Folds credit and debit rows, including legacy USD rows (file). |
| `hasSufficientBalance(ctx, requiredMicros)` | safe integer | boolean | |

`tenants` methods:

| Method | Args | Returns | Rules |
|---|---|---|---|
| `resolveTenantByStripeCustomer(customerId)` | string | ctx or `null` | No ctx argument: webhook entry point. Unknown customer returns `null`, never throws. |
| `linkCustomer(ctx, customerId)` | ctx, non-empty string | `{ customerId, tenantId }` | Re-linking the same pair is a no-op. Linking one customer to two tenants throws. |
| `customerIdFor(ctx)` | ctx | string or `null` | |
| `setTier(ctx, { status, subscription })` | ctx, object | `{ status, priceId, updatedAt }` | |
| `tierOf(ctx)` | ctx | `{ status, priceId, updatedAt }` or `null` | |

Every method except `resolveTenantByStripeCustomer` rejects with `TenantScopeError` when the ctx is `undefined`, `null`, a raw string, `{}`, `{ tenantId: '' }` or `{ tenantId: '../evil' }`.

Consumer plans must import these names exactly. Any rename is a seam change and must go through the stitch step.

### Explicitly out of scope

- Stripe webhook signature handling, route wiring in `orchestrator/server.js` or `cli/`, the flat-file-to-Postgres migration script, and the debit policy (when to call `debitWallet`, cap and ceiling logic). Owned by the consumer and migration plans.
- Schema DDL. This plan reads the tables; it does not create them.
- Changing any on-disk format. The file adapter writes the same `ledger.jsonl` and `tenant-store.json` shapes; the only addition is an optional `idem_key` field on debit rows.

---

## Files touched (exact)

Create:

- `orchestrator/storage/index.js`
- `orchestrator/storage/file-store.js`
- `orchestrator/storage/pg-backend.js`
- `orchestrator/storage/contract-suite.js`
- `orchestrator/test/storage-factory.test.js`
- `orchestrator/test/storage-contract.test.js`
- `orchestrator/test/storage-contract-file.test.js`
- `orchestrator/test/storage-contract-pg.test.js`

Modify:

- `orchestrator/wallet.js` (add optional `idemKey` to `debitWalletMicros`, plus an idempotency check; existing exports unchanged)
- `orchestrator/test/wallet.test.js` (one added test for debit idempotency; existing tests untouched)
- `orchestrator/storage/pg-wallet.js` (only if Task 0 check C fails; then add idempotent debit)

Read only (reference, not edited): `orchestrator/tenant-scope.js`, `orchestrator/tenant-store.js`, `orchestrator/ledger.js`, `orchestrator/tenant-ledger.js`, `orchestrator/storage/interface.js`, `orchestrator/storage/file-backend.js`, `orchestrator/storage/pg-pool.js`, `orchestrator/storage/migrator.js`.

---

## Task 0: Preflight (seam verification and baseline)

**Files:** none modified.

- [ ] **Step 1: Confirm branch and clean tree for touched files**

```bash
cd /e/repos/AALS && git rev-parse --abbrev-ref HEAD && git status --short -- orchestrator/wallet.js orchestrator/test/wallet.test.js orchestrator/storage orchestrator/test/storage-factory.test.js orchestrator/test/storage-contract.test.js
```

Expected: branch is `feat/ouroboros-console` or a child branch (not `main`). The status command prints nothing for the touched paths. If the branch is `main`, run `git checkout -b feat/storage-contract-factory` first.

- [ ] **Step 2: Verify sibling exports exist**

```bash
cd /e/repos/AALS && node -e "
const must = {
  'orchestrator/money-micros.js': ['usdToMicros','microsToUsd'],
  'orchestrator/storage/interface.js': ['LEDGER_METHODS','TENANT_METHODS','assertStoreShape'],
  'orchestrator/storage/file-backend.js': ['createFileBackend'],
  'orchestrator/storage/pg-pool.js': ['createPool'],
  'orchestrator/storage/pg-wallet.js': ['creditWallet','debitWallet','balanceOf','InsufficientBalance'],
  'orchestrator/storage/migrator.js': ['runMigrations'],
  'orchestrator/wallet.js': ['creditWalletMicros','debitWalletMicros','balanceOfMicros','hasSufficientBalanceMicros'],
};
let bad = [];
for (const [f, names] of Object.entries(must)) {
  let m;
  try { m = require('./' + f); } catch (e) { bad.push(f + ' -> ' + e.message.split('\n')[0]); continue; }
  for (const n of names) if (!(n in m)) bad.push(f + ' missing ' + n);
}
console.log(bad.length ? 'MISSING:\n' + bad.join('\n') : 'ALL SIBLING EXPORTS PRESENT');
process.exit(bad.length ? 1 : 0);
"
```

Expected output: `ALL SIBLING EXPORTS PRESENT`, exit 0. If anything is missing, STOP. The sibling plan named in the Inputs section must be executed first. Do not re-implement its modules here.

- [ ] **Step 3: Check C - pg-wallet debit idempotency and idem_key column**

```bash
cd /e/repos/AALS && grep -n "idem" orchestrator/storage/pg-wallet.js orchestrator/storage/migrations/0002_ledger_entries.sql
```

Expected: `pg-wallet.js` references `idemKey` inside `debitWallet`, and the migration contains `idem_key` with a partial unique index. If the debit path does not check or write `idem_key`, Task 6 is mandatory. Record which case applies in the commit message of Task 6.

- [ ] **Step 4: Baseline the test suite**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet.test.js orchestrator/test/tenant 2>&1 | tail -n 8
```

Expected: `Tests:` line with 0 failed. Record the passing count. Then:

```bash
cd /e/repos/AALS && npm test 2>&1 | tail -n 6
```

Expected: `Test Suites:` and `Tests:` lines with 0 failed. Record the count. Any pre-existing failure is a STOP: fix or report before starting.

- [ ] **Step 5: Confirm the Postgres gate environment (optional for file-only run)**

```bash
cd /e/repos/AALS && node -e "console.log(process.env.TEST_DATABASE_URL ? 'TEST_DATABASE_URL set' : 'TEST_DATABASE_URL unset (pg contract will be skipped)')"
```

Expected: one of the two lines. Both outcomes are valid for this plan. The Postgres run is verified in Task 8 with a real database.

---

## Task 1: Factory selection tests (red)

**Files:**
- Create: `orchestrator/test/storage-factory.test.js`

- [ ] **Step 1: Write the failing factory test**

Create `orchestrator/test/storage-factory.test.js` with exactly this content:

```javascript
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStore, selectBackend } = require('../storage');
const { assertStoreShape } = require('../storage/interface');

describe('selectBackend', () => {
  test('defaults to file under NODE_ENV=test with no DATABASE_URL', () => {
    expect(selectBackend({ NODE_ENV: 'test' })).toBe('file');
  });

  test('DATABASE_URL selects postgres', () => {
    expect(selectBackend({ DATABASE_URL: 'postgres://u:p@h/db' })).toBe('postgres');
  });

  test('explicit STORAGE_BACKEND=file wins over DATABASE_URL', () => {
    expect(selectBackend({ STORAGE_BACKEND: 'file', DATABASE_URL: 'postgres://u:p@h/db' })).toBe('file');
  });

  test('explicit STORAGE_BACKEND=postgres without DATABASE_URL throws loudly', () => {
    expect(() => selectBackend({ STORAGE_BACKEND: 'postgres' })).toThrow(/DATABASE_URL/);
  });

  test('unknown STORAGE_BACKEND throws (fail closed)', () => {
    expect(() => selectBackend({ STORAGE_BACKEND: 'mongo' })).toThrow(/STORAGE_BACKEND/);
  });

  test('no env at all defaults to file', () => {
    expect(selectBackend({})).toBe('file');
  });
});

describe('createStore', () => {
  let dataDir;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-factory-'));
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  test('file backend returns the frozen shape and passes assertStoreShape', async () => {
    const store = await createStore({ env: { NODE_ENV: 'test' }, dataDir });
    expect(store.kind).toBe('file');
    expect(() => assertStoreShape(store)).not.toThrow();
    expect(typeof store.close).toBe('function');
    await store.close();
  });

  test('file backend writes nothing until a mutation happens', async () => {
    const store = await createStore({ env: { NODE_ENV: 'test' }, dataDir });
    await store.close();
    expect(fs.existsSync(path.join(dataDir, 'runs', 'ledger.jsonl'))).toBe(false);
  });

  test('backend override is honoured for tests', async () => {
    const calls = [];
    const fake = {
      kind: 'postgres',
      ledger: {}, tenants: {},
      close: async () => { calls.push('close'); },
    };
    const store = await createStore({
      env: { STORAGE_BACKEND: 'postgres', DATABASE_URL: 'postgres://u:p@h/db' },
      dataDir,
      backend: 'postgres',
      _makePostgres: async () => fake,
    });
    expect(store).toBe(fake);
    await store.close();
    expect(calls).toEqual(['close']);
  });

  test('createStore rejects a backend that fails assertStoreShape', async () => {
    await expect(createStore({
      env: { NODE_ENV: 'test' },
      dataDir,
      backend: 'file',
      _makeFile: async () => ({ kind: 'file', ledger: {}, tenants: {}, close: async () => {} }),
    })).rejects.toThrow(/ledger\.creditWallet/);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage-factory.test.js 2>&1 | tail -n 12
```

Expected: FAIL with `Cannot find module '../storage'` (the index does not exist yet). Exit code non-zero.

- [ ] **Step 3: Commit the red test**

```bash
cd /e/repos/AALS && git add orchestrator/test/storage-factory.test.js && git commit -m "test(storage): factory selection and shape tests (red)" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

Expected: one commit line printed.

---

## Task 2: createStore factory (green)

**Files:**
- Create: `orchestrator/storage/index.js`

- [ ] **Step 1: Implement the factory**

Create `orchestrator/storage/index.js` with exactly this content:

```javascript
'use strict';

const path = require('path');
const { assertStoreShape } = require('./interface');

const BACKENDS = ['file', 'postgres'];

function selectBackend(env = {}) {
  const explicit = env.STORAGE_BACKEND;
  if (explicit !== undefined && explicit !== '') {
    if (!BACKENDS.includes(explicit)) {
      throw new Error('STORAGE_BACKEND must be one of: ' + BACKENDS.join(', ') + ' (got ' + explicit + ')');
    }
    if (explicit === 'postgres' && !env.DATABASE_URL) {
      throw new Error('STORAGE_BACKEND=postgres requires DATABASE_URL');
    }
    return explicit;
  }
  if (env.DATABASE_URL) return 'postgres';
  return 'file';
}

async function makeFile({ env, dataDir }) {
  const { makeFileStore } = require('./file-store');
  if (typeof dataDir !== 'string' || dataDir.length === 0) {
    throw new Error('createStore: dataDir is required for the file backend');
  }
  return makeFileStore({ dataDir: path.resolve(dataDir) });
}

async function makePostgres({ env }) {
  const { makePgStore } = require('./pg-backend');
  return makePgStore({ env });
}

async function createStore({ env = process.env, dataDir, backend, _makeFile, _makePostgres } = {}) {
  const kind = backend || selectBackend(env);
  if (!BACKENDS.includes(kind)) {
    throw new Error('createStore: unknown backend ' + kind);
  }
  const make = kind === 'file'
    ? (_makeFile || (args => makeFile(args)))
    : (_makePostgres || (args => makePostgres(args)));
  const store = await make({ env, dataDir });
  assertStoreShape(store);
  return store;
}

module.exports = { createStore, selectBackend, BACKENDS };
```

Note on the test expectations: `createStore` in Task 1 passes `_makePostgres` and `_makeFile` as injection hooks. The override test passes `backend: 'postgres'` and a `_makePostgres` that returns a fake; the fake has `ledger: {}`, so `assertStoreShape` would throw. Update the override test in Step 2 before running it.

- [ ] **Step 2: Fix the backend-override test so the fake passes the shape check**

In `orchestrator/test/storage-factory.test.js`, replace the `fake` object in the `backend override is honoured for tests` case with a shape-valid fake built from the interface constants. Use Edit on that exact block:

Replace:

```javascript
    const fake = {
      kind: 'postgres',
      ledger: {}, tenants: {},
      close: async () => { calls.push('close'); },
    };
```

with:

```javascript
    const { LEDGER_METHODS, TENANT_METHODS } = require('../storage/interface');
    const fake = {
      kind: 'postgres',
      ledger: Object.fromEntries(LEDGER_METHODS.map(m => [m, async () => ({})])),
      tenants: Object.fromEntries(TENANT_METHODS.map(m => [m, async () => null])),
      close: async () => { calls.push('close'); },
    };
```

Note: `LEDGER_METHODS` and `TENANT_METHODS` are the arrays exported by the sibling `interface.js`. Task 0 already verified they exist.

- [ ] **Step 3: Run the factory test**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage-factory.test.js 2>&1 | tail -n 20
```

Expected: `Tests: 10 passed, 10 total` (6 selectBackend + 4 createStore). The `file backend returns the frozen shape` case needs `file-store.js` (Task 3). Until Task 3 is done, that case fails with `Cannot find module './file-store'`. Expected at this point: `Tests: 9 passed` plus one failure for the frozen-shape case. Do not proceed to commit until Task 3 turns it green.

- [ ] **Step 4: Commit after Task 3 is green (see Task 3 Step 6)**

No commit yet. The factory and the file adapter land together to keep the tree green.

---

## Task 3: Debit idempotency field in wallet.js (red then green)

**Files:**
- Modify: `orchestrator/wallet.js`
- Modify: `orchestrator/test/wallet.test.js`

- [ ] **Step 1: Add the failing test**

Append this block to the end of `orchestrator/test/wallet.test.js` (inside the file, after the last existing `describe`; do not modify existing tests):

```javascript
describe('debitWalletMicros idempotency (storage-contract)', () => {
  const { debitWalletMicros, creditWalletMicros, balanceOfMicros } = require('../wallet');
  const { readTenantLedger } = require('../tenant-ledger');
  const os = require('os');
  const fsx = require('fs');
  const pathx = require('path');
  const { createTenantContext } = require('../tenant-scope');

  test('repeat idemKey writes no second row and returns the same balance', () => {
    const runsDir = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'debit-idem-'));
    const acme = createTenantContext('acme');
    creditWalletMicros(runsDir, acme, { amountMicros: 5000000, idemKey: 'seed' });
    const args = { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostMicros: 1000000, runId: 'r1', idemKey: 'dbt-1' };
    const first = debitWalletMicros(runsDir, acme, args, 1.5);
    const second = debitWalletMicros(runsDir, acme, args, 1.5);
    expect(second).toBe(first);
    expect(readTenantLedger(runsDir, acme).filter(r => r.kind === 'debit')).toHaveLength(1);
    expect(balanceOfMicros(runsDir, acme)).toBe(5000000 - 1500000);
    fsx.rmSync(runsDir, { recursive: true, force: true });
  });

  test('debit without idemKey keeps the legacy behaviour (always appends)', () => {
    const runsDir = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'debit-legacy-'));
    const acme = createTenantContext('acme');
    creditWalletMicros(runsDir, acme, { amountMicros: 5000000, idemKey: 'seed' });
    const args = { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostMicros: 100, runId: 'r1' };
    debitWalletMicros(runsDir, acme, args, 1);
    debitWalletMicros(runsDir, acme, args, 1);
    expect(readTenantLedger(runsDir, acme).filter(r => r.kind === 'debit')).toHaveLength(2);
    fsx.rmSync(runsDir, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run and confirm the first case fails**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet.test.js -t "debitWalletMicros idempotency" 2>&1 | tail -n 15
```

Expected: the `repeat idemKey writes no second row` case FAILS (length 2 instead of 1). The legacy case passes already.

- [ ] **Step 3: Implement the idempotent debit (green)**

Edit `orchestrator/wallet.js`. In `debitWalletMicros`, change the destructured parameter list from `{ provider, model, tokensIn, tokensOut, providerCostMicros, runId }` to include `idemKey`, add the early-return check after the validation block, and write `idem_key` on the row. Use Edit with this exact `old_string` (the block inside `debitWalletMicros` that starts at `  appendTenantLedgerEntry(baseRunsDir, tenantContext, {` and ends at `  return balanceOfMicros(baseRunsDir, tenantContext);` immediately after `run_id: runId || null,`):

old_string:

```javascript
  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_micros: providerCostMicros,
    marked_up_micros: Math.round(providerCostMicros * marginMultiplier),
    run_id: runId || null,
  });
```

new_string:

```javascript
  if (idemKey !== undefined && idemKey !== null) {
    if (typeof idemKey !== 'string' || idemKey.length === 0) {
      throw new Error('idemKey must be a non-empty string when provided');
    }
    const existing = readTenantLedger(baseRunsDir, tenantContext);
    if (existing.some(row => row && row.kind === 'debit' && row.idem_key === idemKey)) {
      return balanceOfMicros(baseRunsDir, tenantContext);
    }
  }
  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_micros: providerCostMicros,
    marked_up_micros: Math.round(providerCostMicros * marginMultiplier),
    run_id: runId || null,
    idem_key: idemKey || null,
  });
```

Then change the function signature's destructuring from:

```javascript
  { provider, model, tokensIn, tokensOut, providerCostMicros, runId } = {},
```

to:

```javascript
  { provider, model, tokensIn, tokensOut, providerCostMicros, runId, idemKey } = {},
```

Use Edit on that exact line (it is unique to `debitWalletMicros`; verify with `grep -n "providerCostMicros, runId } = {}" orchestrator/wallet.js` first: it must match once).

Also add `readTenantLedger` to the existing import line if it is not already imported. Check with `grep -n "require('./tenant-ledger')" orchestrator/wallet.js`. The sibling already imports `{ appendTenantLedgerEntry, readTenantLedger }`; do not add a duplicate import.

Do not touch `creditWallet`, `debitWallet`, `balanceOf`, `hasSufficientBalance` or the USD functions.

- [ ] **Step 4: Run the wallet suite**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet.test.js 2>&1 | tail -n 8
```

Expected: `Tests:` with 0 failed. Both new cases pass; all pre-existing wallet tests still pass.

- [ ] **Step 5: ASCII check on touched files**

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/wallet.js orchestrator/test/wallet.test.js; echo "exit=$?"
```

Expected: `exit=1` (no matches).

- [ ] **Step 6: Commit (wallet change only; factory still pending)**

```bash
cd /e/repos/AALS && git add orchestrator/wallet.js orchestrator/test/wallet.test.js && git commit -m "feat(wallet): idempotent debitWalletMicros via optional idemKey" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Shared contract suite (written before the adapters)

**Files:**
- Create: `orchestrator/storage/contract-suite.js`

- [ ] **Step 1: Write the suite factory**

Create `orchestrator/storage/contract-suite.js` with exactly this content:

```javascript
'use strict';

// Shared contract for every storage backend. Each case runs against a store
// returned by makeStore(); both the file and Postgres adapters must pass the
// same cases unchanged. Jest globals are used, so this file is only loaded
// from test files.

const { createTenantContext, TenantScopeError } = require('../tenant-scope');

const ACME = () => createTenantContext('acme');
const OTHER = () => createTenantContext('other');

function defineStoreContract(label, makeStore) {
  describe('storage contract: ' + label, () => {
    let store;
    let cleanup;

    beforeEach(async () => {
      const made = await makeStore();
      store = made.store;
      cleanup = made.cleanup;
    });

    afterEach(async () => {
      if (cleanup) await cleanup();
    });

    describe('ledger.creditWallet', () => {
      test('adds amountMicros and returns the new balance', async () => {
        const res = await store.ledger.creditWallet(ACME(), { amountMicros: 5000000, stripeRef: 'pi_1', idemKey: 'c1' });
        expect(res).toEqual({ balanceMicros: 5000000 });
      });

      test('repeat idemKey is a no-op and returns the current balance', async () => {
        const first = await store.ledger.creditWallet(ACME(), { amountMicros: 1000000, idemKey: 'dup' });
        const second = await store.ledger.creditWallet(ACME(), { amountMicros: 1000000, idemKey: 'dup' });
        expect(second).toEqual(first);
        expect(second.balanceMicros).toBe(1000000);
      });

      test('concurrent duplicate idemKey credits exactly once', async () => {
        const results = await Promise.all(
          Array.from({ length: 10 }, () => store.ledger.creditWallet(ACME(), { amountMicros: 2000000, idemKey: 'race' }))
        );
        expect(new Set(results.map(r => r.balanceMicros))).toEqual(new Set([2000000]));
        expect((await store.ledger.balanceOf(ACME())).balanceMicros).toBe(2000000);
      });

      test('rejects non-integer, zero, negative and non-number amounts', async () => {
        for (const bad of [0, -1, 1.5, '100', NaN, Infinity]) {
          await expect(
            store.ledger.creditWallet(ACME(), { amountMicros: bad, idemKey: 'bad-' + String(bad) })
          ).rejects.toThrow(/amountMicros/);
        }
      });

      test('requires a non-empty idemKey', async () => {
        await expect(store.ledger.creditWallet(ACME(), { amountMicros: 1 })).rejects.toThrow(/idemKey/);
        await expect(store.ledger.creditWallet(ACME(), { amountMicros: 1, idemKey: '' })).rejects.toThrow(/idemKey/);
      });
    });

    describe('ledger.debitWallet', () => {
      const debitArgs = (overrides = {}) => ({
        provider: 'claude', model: 'm', tokensIn: 10, tokensOut: 20,
        providerCostMicros: 1000000, runId: 'run-1', idemKey: 'd-1', ...overrides,
      });

      test('records the marked-up charge and lowers the balance', async () => {
        await store.ledger.creditWallet(ACME(), { amountMicros: 5000000, idemKey: 'seed' });
        const res = await store.ledger.debitWallet(ACME(), debitArgs(), 1.5);
        expect(res).toEqual({ balanceMicros: 5000000 - 1500000 });
        const debit = (await store.ledger.readTenantLedger(ACME())).find(r => r.kind === 'debit');
        expect(debit).toBeDefined();
      });

      test('repeat idemKey writes no second row and returns the same balance', async () => {
        await store.ledger.creditWallet(ACME(), { amountMicros: 5000000, idemKey: 'seed' });
        const first = await store.ledger.debitWallet(ACME(), debitArgs(), 1.5);
        const second = await store.ledger.debitWallet(ACME(), debitArgs(), 1.5);
        expect(second).toEqual(first);
        const debits = (await store.ledger.readTenantLedger(ACME())).filter(r => r.kind === 'debit');
        expect(debits).toHaveLength(1);
      });

      test('rejects a margin below 1 and a negative or non-integer cost', async () => {
        await expect(store.ledger.debitWallet(ACME(), debitArgs(), 0.9)).rejects.toThrow(/marginMultiplier/);
        await expect(store.ledger.debitWallet(ACME(), debitArgs({ providerCostMicros: -1 }), 1)).rejects.toThrow(/providerCostMicros/);
        await expect(store.ledger.debitWallet(ACME(), debitArgs({ providerCostMicros: 1.5 }), 1)).rejects.toThrow(/providerCostMicros/);
      });
    });

    describe('ledger.appendCostLedgerEntry', () => {
      test('writes an informational row and never changes the balance', async () => {
        await store.ledger.creditWallet(ACME(), { amountMicros: 3000000, idemKey: 'seed' });
        const res = await store.ledger.appendCostLedgerEntry(ACME(), {
          runId: 'run-9', provider: 'gemini', model: 'g', tokensIn: 1, tokensOut: 2, providerCostMicros: 500, stage: 'input',
        });
        expect(res).toEqual({ ok: true });
        expect((await store.ledger.balanceOf(ACME())).balanceMicros).toBe(3000000);
        const rows = await store.ledger.readTenantLedger(ACME());
        expect(rows.some(r => r.kind === 'cost' && r.run_id === 'run-9')).toBe(true);
      });
    });

    describe('tenant isolation (fail closed)', () => {
      const badContexts = [undefined, null, 'acme', {}, { tenantId: '' }, { tenantId: '../evil' }];

      test('every scoped ledger method rejects a bad context', async () => {
        for (const bad of badContexts) {
          await expect(store.ledger.creditWallet(bad, { amountMicros: 1, idemKey: 'x' })).rejects.toThrow(TenantScopeError);
          await expect(store.ledger.balanceOf(bad)).rejects.toThrow(TenantScopeError);
          await expect(store.ledger.readTenantLedger(bad)).rejects.toThrow(TenantScopeError);
        }
      });

      test('one tenant never sees another tenant rows', async () => {
        await store.ledger.creditWallet(ACME(), { amountMicros: 7000000, idemKey: 'a1' });
        expect((await store.ledger.balanceOf(OTHER())).balanceMicros).toBe(0);
        expect(await store.ledger.readTenantLedger(OTHER())).toEqual([]);
      });
    });

    describe('tenants', () => {
      test('resolveTenantByStripeCustomer returns null for an unknown customer', async () => {
        expect(await store.tenants.resolveTenantByStripeCustomer('cus_nobody')).toBeNull();
      });

      test('linkCustomer then resolve returns the tenant context', async () => {
        await store.tenants.linkCustomer(ACME(), 'cus_acme_1');
        const ctx = await store.tenants.resolveTenantByStripeCustomer('cus_acme_1');
        expect(ctx.tenantId).toBe('acme');
        expect(await store.tenants.customerIdFor(ACME())).toBe('cus_acme_1');
      });

      test('re-linking the same pair is a no-op', async () => {
        await store.tenants.linkCustomer(ACME(), 'cus_acme_2');
        await expect(store.tenants.linkCustomer(ACME(), 'cus_acme_2')).resolves.toEqual({ customerId: 'cus_acme_2', tenantId: 'acme' });
      });

      test('linkCustomer rejects an empty customer id and a bad tenant context', async () => {
        await expect(store.tenants.linkCustomer(ACME(), '')).rejects.toThrow(/customerId/);
        await expect(store.tenants.linkCustomer(undefined, 'cus_x')).rejects.toThrow(TenantScopeError);
      });

      test('setTier then tierOf round-trips status and priceId', async () => {
        const subscription = { items: { data: [{ price: { id: 'price_pro' } }] } };
        const written = await store.tenants.setTier(ACME(), { status: 'active', subscription });
        expect(written).toEqual(expect.objectContaining({ status: 'active', priceId: 'price_pro' }));
        const read = await store.tenants.tierOf(ACME());
        expect(read).toEqual(expect.objectContaining({ status: 'active', priceId: 'price_pro' }));
      });

      test('tierOf is null for a tenant that never had a tier set', async () => {
        expect(await store.tenants.tierOf(OTHER())).toBeNull();
      });
    });
  });
}

module.exports = { defineStoreContract };
```

- [ ] **Step 2: Confirm the file is ASCII**

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/storage/contract-suite.js; echo "exit=$?"
```

Expected: `exit=1`.

- [ ] **Step 3: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/storage/contract-suite.js && git commit -m "test(storage): shared store contract suite factory" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: File adapter (green against the contract)

**Files:**
- Create: `orchestrator/storage/file-store.js`
- Create: `orchestrator/test/storage-contract-file.test.js`

- [ ] **Step 1: Write the file-backed contract runner (red)**

Create `orchestrator/test/storage-contract-file.test.js` with exactly this content:

```javascript
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { defineStoreContract } = require('../storage/contract-suite');
const { makeFileStore } = require('../storage/file-store');

defineStoreContract('file', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-contract-file-'));
  const store = await makeFileStore({ dataDir });
  return {
    store,
    cleanup: async () => {
      await store.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
});
```

- [ ] **Step 2: Run and confirm it fails**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage-contract-file.test.js 2>&1 | tail -n 6
```

Expected: FAIL with `Cannot find module '../storage/file-store'`.

- [ ] **Step 3: Implement the file adapter**

Create `orchestrator/storage/file-store.js` with exactly this content:

```javascript
'use strict';

// File adapter for the storage contract. Delegates wallet and tenant state to
// the existing flat-file modules through createFileBackend (sibling plan
// storage-interface-file-backend). The on-disk format is unchanged: runs live
// in <dataDir>/runs/<tenant>/ledger.jsonl and the tenant store is
// <dataDir>/tenant-store.json. The only additions are the optional idem_key
// field on debit rows and cost rows with kind 'cost'.

const path = require('path');
const { createFileBackend } = require('./file-backend');
const wallet = require('../wallet');
const { appendTenantLedgerEntry, readTenantLedger } = require('../tenant-ledger');
const { createTenantContext, TenantScopeError } = require('../tenant-scope');

function assertCtx(ctx) {
  if (ctx == null || typeof ctx !== 'object' || typeof ctx.tenantId !== 'string' || ctx.tenantId.length === 0) {
    throw new TenantScopeError('tenant context is required (fail closed)');
  }
  return createTenantContext(ctx.tenantId);
}

async function makeFileStore({ dataDir }) {
  if (typeof dataDir !== 'string' || dataDir.length === 0) {
    throw new Error('makeFileStore: dataDir is required');
  }
  const runsDir = path.join(dataDir, 'runs');
  const tenantStorePath = path.join(dataDir, 'tenant-store.json');
  const base = createFileBackend({ runsDir, tenantStorePath });

  const ledger = {
    creditWallet: async (ctx, args) => {
      const c = assertCtx(ctx);
      return base.ledger.creditWallet(c, args);
    },

    debitWallet: async (ctx, args = {}, marginMultiplier) => {
      const c = assertCtx(ctx);
      const { idemKey, ...rest } = args;
      if (typeof idemKey !== 'string' || idemKey.length === 0) {
        throw new Error('idemKey is required (non-empty string)');
      }
      return base.ledger.debitWallet(c, { ...rest, idemKey }, marginMultiplier);
    },

    readTenantLedger: async ctx => {
      const c = assertCtx(ctx);
      return readTenantLedger(runsDir, c);
    },

    appendCostLedgerEntry: async (ctx, entry = {}) => {
      const c = assertCtx(ctx);
      appendTenantLedgerEntry(runsDir, c, {
        kind: 'cost',
        run_id: entry.runId || null,
        provider: entry.provider,
        model: entry.model,
        tokens_in: entry.tokensIn,
        tokens_out: entry.tokensOut,
        provider_cost_micros: entry.providerCostMicros,
        stage: entry.stage || null,
      });
      return { ok: true };
    },

    balanceOf: async ctx => base.ledger.balanceOf(assertCtx(ctx)),

    hasSufficientBalance: async (ctx, requiredMicros) => {
      const c = assertCtx(ctx);
      return wallet.hasSufficientBalanceMicros(runsDir, c, requiredMicros);
    },
  };

  const tenants = {
    resolveTenantByStripeCustomer: async customerId => base.tenants.resolveTenantByStripeCustomer(customerId),
    linkCustomer: async (ctx, customerId) => base.tenants.linkCustomer(assertCtx(ctx), customerId),
    customerIdFor: async ctx => base.tenants.customerIdFor(assertCtx(ctx)),
    setTier: async (ctx, args) => base.tenants.setTier(assertCtx(ctx), args),
    tierOf: async ctx => base.tenants.tierOf(assertCtx(ctx)),
  };

  return {
    kind: 'file',
    ledger,
    tenants,
    close: async () => {},
  };
}

module.exports = { makeFileStore };
```

Notes for the implementer:
- `base.ledger` must expose `creditWallet`, `debitWallet`, `balanceOf`; `base.tenants` must expose `resolveTenantByStripeCustomer`, `linkCustomer`, `customerIdFor`, `setTier`, `tierOf`. If the sibling `createFileBackend` names differ (Task 0 Step 2 prints the export list; inspect with `node -e "console.log(Object.keys(require('./orchestrator/storage/file-backend').createFileBackend({runsDir:'x',tenantStorePath:'y'}).tenants))"`), adapt the wrapper names here, not the frozen surface.
- `base.ledger.debitWallet` is the sibling plan's micro-native method. It forwards `idemKey` to `debitWalletMicros` through the wrapper in `file-backend.js`. If the sibling wrapper drops unknown fields, add `idemKey` to its pass-through list (Task 3 already made `debitWalletMicros` honour it).
- The wrapper maps the frozen surface `{ amountMicros, ... }` straight through; no USD conversion happens here.
- `hasSufficientBalance` is a non-frozen convenience. It is exposed for the consumers' cap checks and is included in the frozen `ledger` table above.

- [ ] **Step 4: Run the file contract**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage-contract-file.test.js 2>&1 | tail -n 25
```

Expected: `Tests:` with 0 failed. Count is about 27 cases (6 credit, 3 debit, 1 cost, 2 isolation, 6 tenant). If a case fails because the sibling wrapper behaves differently (for example it returns a plain number instead of `{ balanceMicros }`), fix `file-store.js` to normalise the return to `{ balanceMicros }`; do not weaken the contract cases.

- [ ] **Step 5: Run the factory test (now green)**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage-factory.test.js 2>&1 | tail -n 8
```

Expected: `Tests: 10 passed, 10 total`.

- [ ] **Step 6: Commit factory plus file adapter together**

```bash
cd /e/repos/AALS && git add orchestrator/storage/index.js orchestrator/storage/file-store.js orchestrator/test/storage-contract-file.test.js && git commit -m "feat(storage): createStore factory and flat-file adapter" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Postgres adapter (gated)

**Files:**
- Create: `orchestrator/storage/pg-backend.js`
- Create: `orchestrator/test/storage-contract-pg.test.js`
- Modify only if Task 0 check C failed: `orchestrator/storage/pg-wallet.js`

- [ ] **Step 1: Write the gated Postgres contract runner (red)**

Create `orchestrator/test/storage-contract-pg.test.js` with exactly this content:

```javascript
'use strict';

const { defineStoreContract } = require('../storage/contract-suite');
const { makePgStore } = require('../storage/pg-backend');
const { runMigrations } = require('../storage/migrator');
const { createPool } = require('../storage/pg-pool');

const url = process.env.TEST_DATABASE_URL;
const describeIfDb = url ? describe : describe.skip;

describeIfDb('postgres storage contract', () => {
  defineStoreContract('postgres', async () => {
    const pool = createPool({ DATABASE_URL: url });
    await runMigrations(pool);
    await pool.query('TRUNCATE ledger_entries, stripe_customers, tenants CASCADE');
    const store = await makePgStore({ pool });
    return {
      store,
      cleanup: async () => {
        await pool.query('TRUNCATE ledger_entries, stripe_customers, tenants CASCADE');
        await pool.end();
      },
    };
  });
});

if (!url) {
  test('postgres contract skipped without TEST_DATABASE_URL', () => {
    expect(url).toBeUndefined();
  });
}
```

Implementation note: `makePgStore` takes either `{ env }` (factory path, used by `index.js`) or `{ pool }` (test path). Task 6 Step 2 implements both branches.

- [ ] **Step 2: Implement the Postgres adapter**

Create `orchestrator/storage/pg-backend.js` with exactly this content:

```javascript
'use strict';

// Postgres (Neon) adapter for the storage contract. Wallet money paths reuse
// the sibling pg-wallet.js (transactional, idempotent via ledger_entries.idem_key).
// Tenant state is implemented here against tenants and stripe_customers.
// Every SQL statement is parameterised.

const { createPool } = require('./pg-pool');
const pgWallet = require('./pg-wallet');
const { createTenantContext, TenantScopeError } = require('../tenant-scope');

function assertCtx(ctx) {
  if (ctx == null || typeof ctx !== 'object' || typeof ctx.tenantId !== 'string' || ctx.tenantId.length === 0) {
    throw new TenantScopeError('tenant context is required (fail closed)');
  }
  return createTenantContext(ctx.tenantId);
}

function tierRowToObject(row) {
  if (!row) return null;
  return {
    status: row.tier_status,
    priceId: row.tier_price_id,
    updatedAt: row.tier_updated_at instanceof Date ? row.tier_updated_at.toISOString() : row.tier_updated_at,
  };
}

function buildPgBackend(pool) {
  async function ensureTenant(tenantId) {
    await pool.query('INSERT INTO tenants (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING', [tenantId]);
  }

  const ledger = {
    creditWallet: async (ctx, args = {}) => {
      const c = assertCtx(ctx);
      await ensureTenant(c.tenantId);
      return pgWallet.creditWallet(pool, c, args);
    },

    debitWallet: async (ctx, args = {}, marginMultiplier) => {
      const c = assertCtx(ctx);
      await ensureTenant(c.tenantId);
      return pgWallet.debitWallet(pool, c, args, marginMultiplier);
    },

    readTenantLedger: async ctx => {
      const c = assertCtx(ctx);
      const res = await pool.query(
        'SELECT kind, amount_micros, marked_up_micros, provider_cost_micros, provider, model, ' +
        'tokens_in, tokens_out, run_id, idem_key, stage, created_at ' +
        'FROM ledger_entries WHERE tenant_id = $1 ORDER BY id ASC',
        [c.tenantId]
      );
      return res.rows.map(r => ({
        tenant_id: c.tenantId,
        kind: r.kind,
        amount_micros: r.amount_micros === null ? undefined : Number(r.amount_micros),
        marked_up_micros: r.marked_up_micros === null ? undefined : Number(r.marked_up_micros),
        provider_cost_micros: r.provider_cost_micros === null ? undefined : Number(r.provider_cost_micros),
        provider: r.provider || undefined,
        model: r.model || undefined,
        tokens_in: r.tokens_in === null ? undefined : Number(r.tokens_in),
        tokens_out: r.tokens_out === null ? undefined : Number(r.tokens_out),
        run_id: r.run_id || null,
        idem_key: r.idem_key || null,
        stage: r.stage || null,
        timestamp: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
      }));
    },

    appendCostLedgerEntry: async (ctx, entry = {}) => {
      const c = assertCtx(ctx);
      await ensureTenant(c.tenantId);
      await pool.query(
        'INSERT INTO ledger_entries (tenant_id, kind, provider, model, tokens_in, tokens_out, provider_cost_micros, run_id, stage) ' +
        "VALUES ($1, 'cost', $2, $3, $4, $5, $6, $7, $8)",
        [
          c.tenantId,
          entry.provider || null,
          entry.model || null,
          entry.tokensIn ?? null,
          entry.tokensOut ?? null,
          entry.providerCostMicros ?? null,
          entry.runId || null,
          entry.stage || null,
        ]
      );
      return { ok: true };
    },

    balanceOf: async ctx => {
      const c = assertCtx(ctx);
      return pgWallet.balanceOf(pool, c);
    },

    hasSufficientBalance: async (ctx, requiredMicros) => {
      const c = assertCtx(ctx);
      const { balanceMicros } = await pgWallet.balanceOf(pool, c);
      return balanceMicros >= requiredMicros;
    },
  };

  const tenants = {
    resolveTenantByStripeCustomer: async customerId => {
      if (typeof customerId !== 'string' || customerId.length === 0) return null;
      const res = await pool.query('SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id = $1', [customerId]);
      if (res.rows.length === 0) return null;
      return createTenantContext(res.rows[0].tenant_id);
    },

    linkCustomer: async (ctx, customerId) => {
      const c = assertCtx(ctx);
      if (typeof customerId !== 'string' || customerId.length === 0) {
        throw new Error('customerId is required');
      }
      await ensureTenant(c.tenantId);
      await pool.query(
        'INSERT INTO stripe_customers (stripe_customer_id, tenant_id) VALUES ($1, $2) ' +
        'ON CONFLICT (stripe_customer_id) DO NOTHING',
        [customerId, c.tenantId]
      );
      const check = await pool.query('SELECT tenant_id FROM stripe_customers WHERE stripe_customer_id = $1', [customerId]);
      if (check.rows[0].tenant_id !== c.tenantId) {
        throw new Error('customer ' + customerId + ' is already linked to another tenant');
      }
      return { customerId, tenantId: c.tenantId };
    },

    customerIdFor: async ctx => {
      const c = assertCtx(ctx);
      const res = await pool.query('SELECT stripe_customer_id FROM stripe_customers WHERE tenant_id = $1 LIMIT 1', [c.tenantId]);
      return res.rows.length ? res.rows[0].stripe_customer_id : null;
    },

    setTier: async (ctx, { status, subscription } = {}) => {
      const c = assertCtx(ctx);
      const priceId = subscription && subscription.items && subscription.items.data &&
        subscription.items.data[0] && subscription.items.data[0].price &&
        subscription.items.data[0].price.id || null;
      const res = await pool.query(
        'UPDATE stripe_customers SET tier_status = $2, tier_price_id = $3, tier_updated_at = now() ' +
        'WHERE tenant_id = $1 RETURNING tier_status, tier_price_id, tier_updated_at',
        [c.tenantId, status || null, priceId]
      );
      if (res.rows.length === 0) {
        await pool.query(
          'UPDATE tenants SET tier_status = $2, tier_price_id = $3, tier_updated_at = now() WHERE tenant_id = $1',
          [c.tenantId, status || null, priceId]
        );
        const fallback = await pool.query(
          'SELECT tier_status, tier_price_id, tier_updated_at FROM tenants WHERE tenant_id = $1',
          [c.tenantId]
        );
        return tierRowToObject(fallback.rows[0]);
      }
      return tierRowToObject(res.rows[0]);
    },

    tierOf: async ctx => {
      const c = assertCtx(ctx);
      const res = await pool.query(
        'SELECT tier_status, tier_price_id, tier_updated_at FROM stripe_customers WHERE tenant_id = $1 ' +
        'ORDER BY tier_updated_at DESC NULLS LAST LIMIT 1',
        [c.tenantId]
      );
      return tierRowToObject(res.rows[0]);
    },
  };

  return {
    kind: 'postgres',
    ledger,
    tenants,
    close: async () => { await pool.end(); },
  };
}

async function makePgStore({ env, pool } = {}) {
  const realPool = pool || createPool(env || process.env);
  return buildPgBackend(realPool);
}

module.exports = { makePgStore, buildPgBackend };
```

Schema assumptions the code depends on (verified in Task 0 check C and by the Step 4 run):
- `tenants` has a `tier_status`, `tier_price_id`, `tier_updated_at` columns in the sibling schema. If `0001_tenants.sql` does not have them, the `setTier` fallback `UPDATE tenants` fails. In that case, STOP and raise a schema change to the `neon-schema-migrations` owner; do not add a column silently from this plan.
- `stripe_customers` has `stripe_customer_id` UNIQUE, `tenant_id`, `tier_status`, `tier_price_id`, `tier_updated_at`. A tenant with no customer row cannot hold a tier through `stripe_customers`; `setTier` falls back to `tenants` for that case. This is the reason the fallback exists. If the sibling schema puts tier columns only on `stripe_customers`, delete the fallback branch and make `setTier` throw `tenant has no linked customer` when no row matches; the contract case `setTier then tierOf round-trips` then needs `linkCustomer` first (edit that single case to link first).
- `ledger_entries` columns used: `id` (ordering), `tenant_id`, `kind`, `amount_micros`, `marked_up_micros`, `provider_cost_micros`, `provider`, `model`, `tokens_in`, `tokens_out`, `run_id`, `idem_key`, `stage`, `created_at`. If `stage` is absent from `0002_ledger_entries.sql`, drop it from the INSERT and SELECT here and from `appendCostLedgerEntry` in `file-store.js` (the contract case does not assert it on the file side).

- [ ] **Step 3: Check C branch - idempotent debit in pg-wallet**

If Task 0 Step 3 showed `debitWallet` in `orchestrator/storage/pg-wallet.js` does not accept `idemKey`, edit it so that `debitWallet(pool, ctx, args, marginMultiplier)` does the following inside one transaction:

1. `SELECT 1 FROM ledger_entries WHERE tenant_id = $1 AND idem_key = $2 AND kind = 'debit'`. If a row exists, `COMMIT` and return `{ balanceMicros: await balanceOf(...) }` without inserting.
2. Otherwise insert the debit row with `idem_key = $2` and `marked_up_micros = Math.round(providerCostMicros * marginMultiplier)`.

Relying on the partial unique index alone is not enough: a concurrent second insert would raise a unique violation. Catch SQLSTATE `23505` on the insert, roll back, and return the current balance. Add a focused test to `orchestrator/test/storage-contract-pg.test.js` only if the contract suite does not already cover it (it does, through the repeat idemKey case, so no new test is required).

If the check passes, make no edit to `pg-wallet.js`.

- [ ] **Step 4: Run the Postgres contract against a real database**

Start the local database (docker-compose service named `postgres`, defined by the `postgres-backend-wallet` plan):

```powershell
docker compose up -d postgres; docker compose ps postgres
```

Expected: the status line shows `(healthy)`. If it does not, STOP and report the compose output; do not fall back to a non-Postgres run for this step.

Then run the contract, pointing at the local database:

```powershell
$env:TEST_DATABASE_URL = 'postgres://aal:aal@localhost:5432/aal_test'
npx jest orchestrator/test/storage-contract-pg.test.js 2>&1 | Select-Object -Last 25
```

Expected: `Tests:` with 0 failed, about 27 passing cases, and no `skipped`. If the output shows `skipped`, `TEST_DATABASE_URL` was not seen by Jest; re-check the variable in the same shell. If the output shows `TEST_DATABASE_URL is set but Postgres is unreachable`, the database is down: STOP and report.

Clear the variable afterward:

```powershell
Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
```

- [ ] **Step 5: Run the Postgres contract without the variable (skip path)**

```bash
cd /e/repos/AALS && unset TEST_DATABASE_URL && npx jest orchestrator/test/storage-contract-pg.test.js 2>&1 | tail -n 6
```

Expected: `Tests: 1 skipped, 1 passed` (the placeholder test passes; the suite is skipped). Exit code 0.

- [ ] **Step 6: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/storage/pg-backend.js orchestrator/test/storage-contract-pg.test.js && git commit -m "feat(storage): postgres adapter behind the shared store contract" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

If Task 6 Step 3 edited `pg-wallet.js`, add it to the same commit and state that in the message body.

---

## Task 7: Top-level contract entry and factory end-to-end

**Files:**
- Create: `orchestrator/test/storage-contract.test.js`

- [ ] **Step 1: Write the entry test that proves both backends run the same cases**

Create `orchestrator/test/storage-contract.test.js` with exactly this content:

```javascript
'use strict';

// Single entry point that names the contract surface. The per-backend runners
// (storage-contract-file.test.js, storage-contract-pg.test.js) hold the actual
// cases; this file pins the frozen method names so a rename fails here first.

const { LEDGER_METHODS, TENANT_METHODS } = require('../storage/interface');

const FROZEN_LEDGER = [
  'creditWallet', 'debitWallet', 'readTenantLedger', 'appendCostLedgerEntry', 'balanceOf', 'hasSufficientBalance',
];
const FROZEN_TENANTS = [
  'resolveTenantByStripeCustomer', 'linkCustomer', 'customerIdFor', 'setTier', 'tierOf',
];

describe('frozen storage surface', () => {
  test('ledger methods required by the sibling interface are a subset of the frozen surface', () => {
    for (const m of LEDGER_METHODS) expect(FROZEN_LEDGER).toContain(m);
  });

  test('tenant methods required by the sibling interface are a subset of the frozen surface', () => {
    for (const m of TENANT_METHODS) expect(FROZEN_TENANTS).toContain(m);
  });

  test('the file adapter exposes every frozen method', async () => {
    const fs = require('fs');
    const os = require('os');
    const path = require('path');
    const { makeFileStore } = require('../storage/file-store');
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-surface-'));
    const store = await makeFileStore({ dataDir });
    for (const m of FROZEN_LEDGER) expect(typeof store.ledger[m]).toBe('function');
    for (const m of FROZEN_TENANTS) expect(typeof store.tenants[m]).toBe('function');
    await store.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run the whole storage group**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage 2>&1 | tail -n 10
```

Expected: `Test Suites:` all passed (factory, contract-file, contract-pg skipped unless the env var is set, contract entry). `Tests:` 0 failed.

- [ ] **Step 3: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/test/storage-contract.test.js && git commit -m "test(storage): pin the frozen storage surface" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Full verification

**Files:** none.

- [ ] **Step 1: Full Jest suite, file backend**

```bash
cd /e/repos/AALS && unset TEST_DATABASE_URL && npm test 2>&1 | tail -n 8
```

Expected: `Tests:` count equal to Task 0's baseline plus the new cases (about 27 file contract + 10 factory + 1 pg placeholder + 3 surface + 2 wallet), with 0 failed. Read the actual numbers: do not treat exit 0 alone as a pass.

- [ ] **Step 2: Full Jest suite, Postgres backend**

```powershell
$env:TEST_DATABASE_URL = 'postgres://aal:aal@localhost:5432/aal_test'
npm test 2>&1 | Select-Object -Last 8
Remove-Item Env:TEST_DATABASE_URL -ErrorAction SilentlyContinue
```

Expected: `Tests:` 0 failed, and the postgres contract cases now run (not skipped). Confirm with `npx jest orchestrator/test/storage-contract-pg.test.js --verbose 2>&1 | Select-String "passed"` returning about 27 lines.

- [ ] **Step 3: ASCII and encoding check on every new or touched file**

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/storage/index.js orchestrator/storage/file-store.js orchestrator/storage/pg-backend.js orchestrator/storage/contract-suite.js orchestrator/test/storage-factory.test.js orchestrator/test/storage-contract.test.js orchestrator/test/storage-contract-file.test.js orchestrator/test/storage-contract-pg.test.js orchestrator/wallet.js orchestrator/test/wallet.test.js; echo "exit=$?"
```

Expected: `exit=1`.

- [ ] **Step 4: On-disk format regression check**

Run a credit and a debit through the file adapter in a scratch directory and confirm the row keys match the pre-existing format (`amount_usd` rows from legacy code are still readable; new rows carry `amount_micros`, `provider_cost_micros`, `marked_up_micros`, `idem_key`):

```bash
cd /e/repos/AALS && node -e "
const fs=require('fs'),os=require('os'),path=require('path');
const { makeFileStore } = require('./orchestrator/storage/file-store');
(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(),'fmt-'));
  const s = await makeFileStore({ dataDir: d });
  const { createTenantContext } = require('./orchestrator/tenant-scope');
  const ctx = createTenantContext('acme');
  await s.ledger.creditWallet(ctx, { amountMicros: 2000000, idemKey: 'c' });
  await s.ledger.debitWallet(ctx, { provider:'claude', model:'m', tokensIn:1, tokensOut:1, providerCostMicros:1000, runId:'r', idemKey:'d' }, 1.5);
  const lines = fs.readFileSync(path.join(d,'runs','acme','ledger.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  console.log(JSON.stringify(lines.map(r => Object.keys(r).sort())));
  console.log(JSON.stringify(await s.ledger.balanceOf(ctx)));
  fs.rmSync(d,{recursive:true,force:true});
})();
"
```

Expected output: two key lists (one for the credit row, one for the debit row) that include `amount_micros` on the credit and `marked_up_micros`, `provider_cost_micros`, `idem_key` on the debit, followed by `{"balanceMicros":1998500}`. Exact key order is not significant. If the file path is `runs/acme/ledger.jsonl` but the sibling uses a different per-tenant subdirectory, adjust the path in this check only and record the actual path in the commit message.

- [ ] **Step 5: Confirm no file outside the touched list changed**

```bash
cd /e/repos/AALS && git status --short && git diff --stat main...HEAD -- orchestrator | tail -n 15
```

Expected: only the files listed in "Files touched (exact)" appear in the diff.

---

## Acceptance criteria

- `createStore({ env, dataDir })` returns `{ kind, ledger, tenants, close }` for both backends, and `assertStoreShape` passes for both.
- `STORAGE_BACKEND` precedence: explicit value wins; otherwise `DATABASE_URL` selects postgres; otherwise file. Invalid or incomplete combinations throw.
- Repeat `idemKey` on `creditWallet` and `debitWallet` returns the current balance and writes no row, on both backends, including under 10 concurrent duplicate calls.
- Every scoped method rejects an invalid tenant context with `TenantScopeError` on both backends.
- The file adapter produces the same `ledger.jsonl` and `tenant-store.json` format as before, plus the optional `idem_key` field on debit rows. Legacy USD rows remain readable through the sibling `balanceOfMicros`.
- The same `defineStoreContract` cases run unchanged against the file adapter (always) and the Postgres adapter (when `TEST_DATABASE_URL` is set).
- No new npm dependency beyond `pg` (already added by the migrator plan).
- Every touched file is ASCII only.

## Risks and notes

- **Sibling shape drift.** The file adapter and Postgres adapter depend on exact export names from sibling plans. Task 0 fails fast if they are missing. If a sibling renames a function, change only the wrapper in `file-store.js` or `pg-backend.js`, never the frozen surface.
- **Tenant tier columns.** `pg-backend.js` `setTier` assumes tier columns exist on `tenants` or `stripe_customers`. Task 6 Step 2 lists the two fallbacks. Resolve the schema question with the `neon-schema-migrations` owner before merging.
- **DATABASE_URL in test.** The postgres contract deliberately uses `TEST_DATABASE_URL`, never `DATABASE_URL`. A developer with a production `DATABASE_URL` in their shell must not have the destructive `TRUNCATE` in `cleanup` run against it.
- **Lock behaviour.** The file adapter inherits the sibling per-tenant lock; this plan adds no new locking. Multi-process write safety is the sibling's responsibility and is tested there.
- **Consumer overlap.** `debit-idempotency-key-design` owns the policy (which calls send an `idemKey`, how keys are derived). This plan owns the mechanism. If that consumer plan proposes a different row field name than `idem_key`, the stitch step must reconcile before either is executed.
- **Parent item deviations.** The table in "Decisions that reconcile the parent item" lists every place this plan departs from the parent text. Owner sign-off on those rows is required before Task 2 is executed.
