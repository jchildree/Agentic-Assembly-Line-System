# Migration Dry-Run and Reconciliation Zero-Drift (Case 4) Implementation Plan

> OVERRIDE (wave 5): D10 shipped as `orchestrator/migration/flat-file-migration.js`, `pg-target.js` and `scripts/migrate-flat-files-to-pg.js` (npm run migrate:flat-files, dry-run default, explicit tenant mapping file). Consume those real modules instead of the plan's pinned contract. DB tests use TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/aals_test PG_SSL=disable (disposable); never run against Neon.

> Leaf plan (depth 5, max depth). Execute task by task with TDD. Steps use checkbox syntax.
> Stop and report if any seam input listed below does not match the repo.

**Plan ID:** ras-launch / s3-neon-data-billing / server-wiring-data-migration / e2e-billing-integration-test / migration-dry-run-zero-drift
**Parent ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 3, Data and billing on Neon)
**Parent plan:** `docs/superpowers/plans/ras-launch/s3-neon-data-billing/server-wiring-data-migration/` (e2e-billing-integration-test)
**Estimated size:** ~40k execution tokens (leaf, single session)
**Branch:** create `feat/ras-s3-migration-drift` from the current feature branch before Task 1. Never commit on `main`.

**Goal:** Add a Jest integration case ("case 4") that seeds a flat-file fixture (per-tenant `ledger.jsonl` files and a `tenant-store.json`) under a temporary `AAL_RUNS_DIR`, runs the flat-file to Postgres migration in dry-run mode, runs the reconciliation report, and asserts: (a) dry-run writes zero Postgres rows, (b) each tenant's credit total, debit total and balance in integer micro-dollars equal the file-backend `balanceOf`, and (c) drift count is 0. The case is skipped unless `DATABASE_URL` points at a disposable Neon branch. It also delivers a shared fixture builder (`buildBillingFixture`) reused by the billing gate.

**Architecture:** Pure helpers and the fixture builder are tested with no database. One integration file gates on the environment and drives the real migration module through its dry-run entry point with an injected Postgres store. The migration core and its report format are owned by `flat-file-migration-script`; this plan consumes them and does not define them. A single contract module (`orchestrator/test/fixtures/migration-report-contract.js`) is the only place that names report fields, so a field rename in the sibling plan changes one file.

**Tech Stack:** Node.js (CommonJS, `'use strict'`), Jest 29.7.0 (`orchestrator/test/`), `fs`, `os`, `path`, `crypto`. No new npm dependencies.

---

## Seam contracts

### Inputs consumed (provided by sibling plans; this plan does not build them)

**From `flat-file-migration-script` plan** (`docs/superpowers/plans/ras-launch/s3-neon-data-billing/server-wiring-data-migration/flat-file-migration-script.md`):

| Input | Expected by this plan | Verified in |
|---|---|---|
| Pure core module `orchestrator/migration/flat-file-migration.js` exporting a dry-run entry point (name as defined in its "Seam contracts" section, call it `planMigration`) that accepts `{ runsDir, store, dryRun: true }` and resolves to a report object | Shape documented in that plan | Task 1, step 1 |
| CLI `scripts/migrate-flat-files-to-pg.js` with a `--dry-run` flag (dry-run prints the report JSON to stdout and writes no files) | Used only through the module entry point in this plan, not by spawning the CLI | Task 1, step 1 |
| Reconciliation report format: top-level `drift_count`, `dry_run`, per-tenant entries with tenant id, credit total, debit total, balance in micros | Field names are read from the sibling plan's "Reconciliation report format" section and pinned in `migration-report-contract.js` (Task 2) | Task 2, step 1 |
| Store object shape (`store.ledger.hasEntry`, `store.ledger.insertIfAbsent`, `store.ledger.sumMicrosBySourceSha256`, `store.importSources.*`, `store.withTransaction`, `store.close`) | Read-only usage in dry run; write methods are wrapped in spies that must record zero calls | Task 5 |

If the sibling plan's report section is absent or its field names differ from the table in Task 2, STOP. Do not invent fields. Report the mismatch to the coordinator.

**From `storage-interface-schema` plan** (`docs/superpowers/plans/ras-launch/s3-neon-data-billing/storage-interface-schema/`):

| Input | Expected by this plan |
|---|---|
| Postgres table names: `ledger_entries` (columns `tenant_id`, `kind`, `amount_micros`, `source_sha256`, `entry_key`), `tenants`, `stripe_customers`, `runs`, `import_sources` | Used only to count rows before and after dry run (`SELECT count(*) FROM <table>`). |
| Migrations applied by `scripts/migrate.js` (from `neon-schema-migrations`) | Integration test runs `migrate` against the disposable branch in `beforeAll` (Task 5). |

### Outputs provided

1. `orchestrator/test/fixtures/billing-fixture.js` exporting `buildBillingFixture({ runsDir, tenants })`. Reused by the billing gate (the later billing-gate plan) for seeding flat files and expected balances.
2. `orchestrator/test/fixtures/migration-report-contract.js` exporting `REPORT_FIELDS` (frozen field names of the sibling report).
3. `orchestrator/test/migration-drift.test.js`: the passing case 4 (skipped without a disposable Neon branch; the pure assertions always run).
4. `orchestrator/money-micros.js` is NOT created here. Micro conversion is provided by the sibling plan (`toMicros` in `orchestrator/money-math.js`). If it is absent when Task 3 runs, add a local `toMicros` inside `billing-fixture.js` and note it in the final report, so that the balance oracle does not depend on the code under test.

### Existing repo code this plan reads (verified)

- `orchestrator/tenant-ledger.js` exports `appendTenantLedgerEntry(baseRunsDir, tenantContext, entry)` and `readTenantLedger(baseRunsDir, tenantContext)`. Rows live at `<baseRunsDir>/<tenantId>/ledger.jsonl` and each row is stamped with `tenant_id`.
- `orchestrator/tenant-scope.js` exports `createTenantContext(tenantId)` and `TenantScopeError`. Slug regex is `^[a-z0-9][a-z0-9_-]*$` (case-insensitive).
- `orchestrator/reconcile.js` exports `reconcileByProvider`. It is provider cost reconciliation against invoices and is NOT the tenant drift check. Do not reuse it for tenant balances.
- `orchestrator/wallet.js` derives balance by folding rows: credit adds `amount_usd`, debit subtracts `marked_up_price_usd`, result rounded to cents. This is the file-backend `balanceOf` oracle. Task 3 reads its actual export name.
- `orchestrator/ledger.js` silently skips unparseable lines, and `orchestrator/index.js` writes per-run cost rows (no `kind`, has `outcome`). Fixture rows must exclude these so the oracle matches the migration's skip rules.

---

## Task 0: Branch and baseline

**Files:** none modified.

- [ ] **Step 1: Create the feature branch**

```powershell
cd E:\repos\AALS
git checkout -b feat/ras-s3-migration-drift
git status --short
```

Expected: `Switched to a new branch 'feat/ras-s3-migration-drift'`. Untracked plan files from the planning session may still show; they are not staged by this plan.

- [ ] **Step 2: Record the Jest baseline**

```powershell
cd E:\repos\AALS
npx jest --silent 2>&1 | Select-Object -Last 15
```

Expected: the suite result line ends with `Tests:` and no failing suites. Record the pass count. If the baseline is red, STOP and report; do not add tests on top of a red suite.

---

## Task 1: Confirm the sibling seams

**Files:** read only.

- [ ] **Step 1: Read the sibling plan's entry point and report section**

```powershell
cd E:\repos\AALS
Select-String -Path docs\superpowers\plans\ras-launch\s3-neon-data-billing\server-wiring-data-migration\flat-file-migration-script.md -Pattern 'planMigration|Reconciliation report|drift_count|dry_run|--dry-run|balance_micros|credit_micros|debit_micros' | Select-Object -First 60
```

Expected: matches for the entry point name, the report section heading, and each report field. Copy the exact report field names into the table in Task 2, step 1. If `planMigration` has a different name, use the sibling name everywhere below (search/replace `planMigration`).

- [ ] **Step 2: Read the wallet balance export**

```powershell
cd E:\repos\AALS
Select-String -Path orchestrator\wallet.js -Pattern 'module.exports|^function |^const .* = \(' | Select-Object -First 30
```

Expected: the exported balance function name (e.g. `balanceOf`) and its signature. Record it. The oracle in Task 3 calls exactly this function with exactly the row array shape it expects.

- [ ] **Step 3: Confirm the tenant-store path and shape**

```powershell
cd E:\repos\AALS
Select-String -Path orchestrator\tenant-store.js -Pattern 'path\.join|AAL_RUNS_DIR|TENANT_STORE|byCustomer|tiers|writeFile' | Select-Object -First 20
```

Expected: the file name and directory `tenant-store.js` uses (the fixture writes to that exact path). Record it.

---

## Task 2: Pin the report contract

**Files:**
- Create: `orchestrator/test/fixtures/migration-report-contract.js`
- Create: `orchestrator/test/migration-report-contract.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/migration-report-contract.test.js`:

```javascript
'use strict';

const { REPORT_FIELDS } = require('./fixtures/migration-report-contract');

describe('migration report contract', () => {
  test('pins every field the drift case reads', () => {
    expect(REPORT_FIELDS).toEqual({
      dryRun: 'dry_run',
      driftCount: 'drift_count',
      tenants: 'tenants',
      tenantId: 'tenant_id',
      creditMicros: 'credit_micros',
      debitMicros: 'debit_micros',
      balanceMicros: 'balance_micros',
      ledgerToInsert: 'ledger_to_insert',
      ledgerAlreadyPresent: 'ledger_already_present',
    });
  });

  test('is frozen so tests cannot mutate the contract at runtime', () => {
    expect(Object.isFrozen(REPORT_FIELDS)).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

```powershell
cd E:\repos\AALS
npx jest orchestrator/test/migration-report-contract.test.js 2>&1 | Select-Object -Last 12
```

Expected: FAIL with `Cannot find module './fixtures/migration-report-contract'`.

- [ ] **Step 3: Write the contract module**

Create `orchestrator/test/fixtures/migration-report-contract.js`. The right-hand values must equal the field names copied from the sibling plan in Task 1, step 1. The values below are the names this plan requires; if Task 1 shows different names, change the right-hand side only (keep the keys) and record the change in the commit message.

```javascript
'use strict';

const REPORT_FIELDS = Object.freeze({
  dryRun: 'dry_run',
  driftCount: 'drift_count',
  tenants: 'tenants',
  tenantId: 'tenant_id',
  creditMicros: 'credit_micros',
  debitMicros: 'debit_micros',
  balanceMicros: 'balance_micros',
  ledgerToInsert: 'ledger_to_insert',
  ledgerAlreadyPresent: 'ledger_already_present',
});

module.exports = { REPORT_FIELDS };
```

- [ ] **Step 4: Run the test to see it pass**

```powershell
cd E:\repos\AALS
npx jest orchestrator/test/migration-report-contract.test.js 2>&1 | Select-Object -Last 8
```

Expected: `Tests: 2 passed, 2 total`.

- [ ] **Step 5: Commit**

```powershell
cd E:\repos\AALS
git add orchestrator/test/fixtures/migration-report-contract.js orchestrator/test/migration-report-contract.test.js
git commit -m "test(migration): pin flat-file migration report field contract" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Shared billing fixture builder (pure, no database)

**Files:**
- Create: `orchestrator/test/fixtures/billing-fixture.js`
- Create: `orchestrator/test/billing-fixture.test.js`

The builder writes real flat files through the production writers (`appendTenantLedgerEntry`, and the tenant-store JSON shape) so the fixture exercises the same bytes the migration reads. It also computes the expected balance per tenant with the file backend (`wallet.js`), which is the oracle.

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/billing-fixture.test.js`:

```javascript
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildBillingFixture } = require('./fixtures/billing-fixture');

describe('buildBillingFixture', () => {
  let runsDir;

  beforeEach(() => {
    runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-fixture-'));
  });

  afterEach(() => {
    fs.rmSync(runsDir, { recursive: true, force: true });
  });

  test('writes one ledger.jsonl per tenant and a tenant-store.json', () => {
    const fx = buildBillingFixture({
      runsDir,
      tenants: {
        acme: {
          credits: [{ amount_usd: 10.0, idem_key: 'acme-c1', stripe_ref: 'pi_1' }],
          debits: [{ provider: 'claude', model: 'm', tokens_in: 1000, tokens_out: 500,
            provider_cost_usd: 0.01, marked_up_price_usd: 0.02, run_id: 'r1' }],
        },
        globex: {
          credits: [{ amount_usd: 5.5, idem_key: 'globex-c1', stripe_ref: 'pi_2' }],
          debits: [],
        },
      },
      stripeCustomers: { cus_acme: 'acme' },
    });

    expect(fs.existsSync(path.join(runsDir, 'acme', 'ledger.jsonl'))).toBe(true);
    expect(fs.existsSync(path.join(runsDir, 'globex', 'ledger.jsonl'))).toBe(true);
    expect(fs.existsSync(fx.tenantStorePath)).toBe(true);
    expect(fx.expectedBalanceMicros).toEqual({ acme: 9980000, globex: 5500000 });
  });

  test('excludes per-run cost rows (no kind) from wallet money', () => {
    const fx = buildBillingFixture({
      runsDir,
      tenants: { acme: { credits: [{ amount_usd: 1, idem_key: 'k', stripe_ref: 'p' }], debits: [] } },
      stripeCustomers: {},
      runCostRows: { acme: [{ runId: 'r9', projectSlug: 'p', outcome: 'ok', totalUsd: 3.33 }] },
    });
    expect(fx.expectedBalanceMicros.acme).toBe(1000000);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

```powershell
cd E:\repos\AALS
npx jest orchestrator/test/billing-fixture.test.js 2>&1 | Select-Object -Last 12
```

Expected: FAIL with `Cannot find module './fixtures/billing-fixture'`.

- [ ] **Step 3: Implement the builder**

Create `orchestrator/test/fixtures/billing-fixture.js`. Replace `WALLET_BALANCE_FN` and its require with the exact export recorded in Task 1, step 2 (the default below is `balanceOf`).

```javascript
'use strict';

const fs = require('fs');
const path = require('path');

const { appendTenantLedgerEntry } = require('../../tenant-ledger');
const { createTenantContext } = require('../../tenant-scope');
const { balanceOf: WALLET_BALANCE_FN } = require('../../wallet');

function toMicros(usd) {
  const cents = Math.round((Number(usd) + Number.EPSILON) * 100);
  return cents * 10000;
}

function buildBillingFixture({ runsDir, tenants, stripeCustomers = {}, runCostRows = {} }) {
  const expectedBalanceMicros = {};

  for (const [tenantId, spec] of Object.entries(tenants)) {
    const ctx = createTenantContext(tenantId);
    const credits = spec.credits || [];
    const debits = spec.debits || [];

    for (const credit of credits) {
      appendTenantLedgerEntry(runsDir, ctx, { kind: 'credit', ...credit });
    }
    for (const debit of debits) {
      appendTenantLedgerEntry(runsDir, ctx, { kind: 'debit', ...debit });
    }
    for (const costRow of runCostRows[tenantId] || []) {
      appendTenantLedgerEntry(runsDir, ctx, costRow);
    }

    const walletRows = [
      ...credits.map(c => ({ kind: 'credit', ...c })),
      ...debits.map(d => ({ kind: 'debit', ...d })),
    ];
    expectedBalanceMicros[tenantId] = toMicros(WALLET_BALANCE_FN(walletRows));
  }

  const tenantStorePath = path.join(runsDir, 'tenant-store.json');
  const byCustomer = {};
  const tiers = {};
  for (const [stripeCustomerId, tenantId] of Object.entries(stripeCustomers)) {
    byCustomer[stripeCustomerId] = tenantId;
    tiers[tenantId] = { status: 'active', priceId: 'price_fixture', updatedAt: '2026-12-01T00:00:00.000Z' };
  }
  fs.writeFileSync(tenantStorePath, JSON.stringify({ byCustomer, tiers }, null, 2) + '\n', 'utf8');

  return { runsDir, tenantStorePath, expectedBalanceMicros };
}

module.exports = { buildBillingFixture, toMicros };
```

Note on `runCostRows`: the production writer used by `orchestrator/index.js` is `appendLedgerEntry` (not the tenant wrapper). If the tenant wrapper rejects rows with no `kind`, write cost rows with `fs.appendFileSync` to `<runsDir>/<tenantId>/ledger.jsonl` as a single JSON line instead, and say so in a code comment only if the WHY is non-obvious.

- [ ] **Step 4: Run the test to see it pass**

```powershell
cd E:\repos\AALS
npx jest orchestrator/test/billing-fixture.test.js 2>&1 | Select-Object -Last 15
```

Expected: `Tests: 2 passed, 2 total`. If the cost-row test fails because the tenant wrapper rejects no-kind rows, apply the fallback described above, re-run, and confirm green.

- [ ] **Step 5: Commit**

```powershell
cd E:\repos\AALS
git add orchestrator/test/fixtures/billing-fixture.js orchestrator/test/billing-fixture.test.js
git commit -m "test(billing): add shared flat-file billing fixture builder" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Environment gate helper

**Files:**
- Create: `orchestrator/test/fixtures/neon-branch-gate.js`
- Create: `orchestrator/test/neon-branch-gate.test.js`

The gate returns `true` only when all three hold: `DATABASE_URL` is set, its hostname ends in `.neon.tech`, and `DISPOSABLE_NEON_BRANCH` is exactly `1`. The explicit env flag means a developer cannot point this at production by accident.

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/neon-branch-gate.test.js`:

```javascript
'use strict';

const { isDisposableNeonBranch } = require('./fixtures/neon-branch-gate');

describe('isDisposableNeonBranch', () => {
  const ok = 'postgresql://u:p@ep-cool-branch-123.us-east-2.aws.neon.tech/db?sslmode=require';

  test('true only for a neon.tech host with the explicit disposable flag', () => {
    expect(isDisposableNeonBranch({ DATABASE_URL: ok, DISPOSABLE_NEON_BRANCH: '1' })).toBe(true);
  });

  test('false when the flag is absent or not exactly 1', () => {
    expect(isDisposableNeonBranch({ DATABASE_URL: ok })).toBe(false);
    expect(isDisposableNeonBranch({ DATABASE_URL: ok, DISPOSABLE_NEON_BRANCH: 'true' })).toBe(false);
  });

  test('false for a non-Neon host even with the flag', () => {
    expect(isDisposableNeonBranch({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
      DISPOSABLE_NEON_BRANCH: '1',
    })).toBe(false);
  });

  test('false for a lookalike host that merely contains neon.tech', () => {
    expect(isDisposableNeonBranch({
      DATABASE_URL: 'postgresql://u:p@neon.tech.evil.example/db',
      DISPOSABLE_NEON_BRANCH: '1',
    })).toBe(false);
  });

  test('false when DATABASE_URL is unparseable', () => {
    expect(isDisposableNeonBranch({ DATABASE_URL: 'not a url', DISPOSABLE_NEON_BRANCH: '1' })).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

```powershell
cd E:\repos\AALS
npx jest orchestrator/test/neon-branch-gate.test.js 2>&1 | Select-Object -Last 12
```

Expected: FAIL with `Cannot find module './fixtures/neon-branch-gate'`.

- [ ] **Step 3: Implement the gate**

Create `orchestrator/test/fixtures/neon-branch-gate.js`:

```javascript
'use strict';

function isDisposableNeonBranch(env) {
  const url = env.DATABASE_URL;
  if (!url || env.DISPOSABLE_NEON_BRANCH !== '1') return false;
  let host;
  try {
    host = new URL(url).hostname;
  } catch (_err) {
    return false;
  }
  return host.endsWith('.neon.tech');
}

module.exports = { isDisposableNeonBranch };
```

- [ ] **Step 4: Run the test to see it pass**

```powershell
cd E:\repos\AALS
npx jest orchestrator/test/neon-branch-gate.test.js 2>&1 | Select-Object -Last 8
```

Expected: `Tests: 5 passed, 5 total`.

- [ ] **Step 5: Commit**

```powershell
cd E:\repos\AALS
git add orchestrator/test/fixtures/neon-branch-gate.js orchestrator/test/neon-branch-gate.test.js
git commit -m "test(billing): gate integration tests to disposable Neon branches" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Case 4 integration test (migration dry-run zero drift)

**Files:**
- Create: `orchestrator/test/migration-drift.test.js`

The file has two layers. Layer A (always runs): the dry run is driven against an in-memory store spy that records every call, asserting zero write calls and that the report's per-tenant micro balances equal the oracle with `drift_count` 0. Layer B (runs only when `isDisposableNeonBranch(process.env)` is true): the same assertions run against the real Neon store, plus a row-count check before and after the dry run proving zero Postgres rows were written.

Layer A is the case that always runs in CI; Layer B is the true end-to-end case and is skipped otherwise.

- [ ] **Step 1: Write the test file**

Create `orchestrator/test/migration-drift.test.js`:

```javascript
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildBillingFixture } = require('./fixtures/billing-fixture');
const { REPORT_FIELDS } = require('./fixtures/migration-report-contract');
const { isDisposableNeonBranch } = require('./fixtures/neon-branch-gate');
const { planMigration } = require('../migration/flat-file-migration');

const TENANTS = {
  acme: {
    credits: [
      { amount_usd: 10.0, idem_key: 'acme-c1', stripe_ref: 'pi_a1' },
      { amount_usd: 2.5, idem_key: 'acme-c2', stripe_ref: 'pi_a2' },
    ],
    debits: [
      { provider: 'claude', model: 'claude-x', tokens_in: 1200, tokens_out: 300,
        provider_cost_usd: 0.0081, marked_up_price_usd: 0.02, run_id: 'run-a1' },
      { provider: 'openai', model: 'gpt-x', tokens_in: 800, tokens_out: 100,
        provider_cost_usd: 0.0045, marked_up_price_usd: 0.01, run_id: 'run-a2' },
    ],
  },
  globex: {
    credits: [{ amount_usd: 5.5, idem_key: 'globex-c1', stripe_ref: 'pi_g1' }],
    debits: [
      { provider: 'gemini', model: 'gemini-x', tokens_in: 500, tokens_out: 50,
        provider_cost_usd: 0.0004, marked_up_price_usd: 0.01, run_id: 'run-g1' },
    ],
  },
};

const STRIPE_CUSTOMERS = { cus_acme: 'acme', cus_globex: 'globex' };

function makeSpyStore(recorded) {
  const writeMethods = ['insertIfAbsent', 'upsertCustomer', 'upsertTier', 'upsertSnapshot', 'record'];
  const wrap = (group, methods) => {
    const out = {};
    for (const name of methods) {
      out[name] = (...args) => {
        recorded.push(`${group}.${name}`);
        throw new Error(`write attempted in dry run: ${group}.${name}`);
      };
    }
    return out;
  };
  return {
    ledger: {
      ...wrap('ledger', ['insertIfAbsent']),
      hasEntry: async () => false,
      assertSchema: async () => undefined,
      sumMicrosBySourceSha256: async () => new Map(),
    },
    tenants: wrap('tenants', ['upsertCustomer', 'upsertTier']),
    runs: wrap('runs', ['upsertSnapshot']),
    importSources: {
      findByPath: async () => null,
      record: (...args) => {
        recorded.push('importSources.record');
        throw new Error('write attempted in dry run: importSources.record');
      },
    },
    withTransaction: async () => {
      recorded.push('withTransaction');
      throw new Error('transaction opened in dry run');
    },
    close: async () => undefined,
    _writeMethods: writeMethods,
  };
}

function assertZeroDriftReport(report, expectedBalanceMicros) {
  expect(report[REPORT_FIELDS.dryRun]).toBe(true);
  expect(report[REPORT_FIELDS.driftCount]).toBe(0);

  const byTenant = new Map(
    report[REPORT_FIELDS.tenants].map(t => [t[REPORT_FIELDS.tenantId], t])
  );
  for (const [tenantId, expected] of Object.entries(expectedBalanceMicros)) {
    const row = byTenant.get(tenantId);
    expect(row).toBeDefined();
    expect(Number.isInteger(row[REPORT_FIELDS.creditMicros])).toBe(true);
    expect(Number.isInteger(row[REPORT_FIELDS.debitMicros])).toBe(true);
    expect(row[REPORT_FIELDS.balanceMicros]).toBe(expected);
    expect(row[REPORT_FIELDS.creditMicros] - row[REPORT_FIELDS.debitMicros]).toBe(expected);
  }
}

describe('case 4: migration dry-run and reconciliation zero drift', () => {
  let runsDir;
  let fixture;

  beforeEach(() => {
    runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'case4-drift-'));
    fixture = buildBillingFixture({ runsDir, tenants: TENANTS, stripeCustomers: STRIPE_CUSTOMERS });
  });

  afterEach(() => {
    fs.rmSync(runsDir, { recursive: true, force: true });
  });

  test('layer A: dry run with a write-spy store writes nothing and reports zero drift', async () => {
    const recorded = [];
    const store = makeSpyStore(recorded);

    const report = await planMigration({ runsDir, store, dryRun: true });

    expect(recorded).toEqual([]);
    assertZeroDriftReport(report, fixture.expectedBalanceMicros);
  });

  test('layer A: expected balances are the file-backend oracle in micro-dollars', () => {
    expect(fixture.expectedBalanceMicros).toEqual({ acme: 12470000, globex: 5490000 });
  });

  const liveTest = isDisposableNeonBranch(process.env) ? test : test.skip;

  liveTest('layer B: real Neon dry run writes zero rows and reports zero drift', async () => {
    const { createStorage } = require('../storage');
    const store = await createStorage({ databaseUrl: process.env.DATABASE_URL });
    const { countRows } = require('./fixtures/neon-row-counts');
    try {
      const before = await countRows(store);
      const report = await planMigration({ runsDir, store, dryRun: true });
      const after = await countRows(store);

      expect(after).toEqual(before);
      assertZeroDriftReport(report, fixture.expectedBalanceMicros);
    } finally {
      await store.close();
    }
  });
});
```

Notes for the implementer:
- Layer A's spy store `hasEntry` returns false, which makes `ledger_to_insert` the full count. That is fine; the drift assertion does not depend on it.
- `countRows` is NOT in the sibling store contract. Create it in `orchestrator/test/fixtures/neon-row-counts.js` before Layer B runs. It exports `countRows(store)`, which returns `{ ledger_entries, tenants, stripe_customers, runs, import_sources }` with each value from `SELECT count(*)::int FROM <table>` run through the pool accessor the storage plan exposes (Task 1 confirms the accessor name).
- Layer B must also be run by the migration step once against the real dry run: `planMigration` must take `dryRun: true` and must never reach `insertIfAbsent`, which Layer A already enforces through the spy.

- [ ] **Step 2: Run it and expect Layer A green, Layer B skipped**

```powershell
cd E:\repos\AALS
Remove-Item Env:DISPOSABLE_NEON_BRANCH -ErrorAction SilentlyContinue
npx jest orchestrator/test/migration-drift.test.js --verbose 2>&1 | Select-Object -Last 25
```

Expected: `Tests: 2 passed, 1 skipped, 3 total`. Hand-computed oracle: acme = 10.00 + 2.50 - 0.02 - 0.01 = 12.47 USD = 12470000 micros; globex = 5.50 - 0.01 = 5.49 USD = 5490000 micros. If the run disagrees, the implementation is wrong, not the literal; do NOT change the expected value to match the implementation.

- [ ] **Step 3: Run Layer B against a disposable branch**

Only after the owner provisions a Neon branch (not production). Set env for the session, then run:

```powershell
cd E:\repos\AALS
$env:DATABASE_URL = '<disposable Neon branch URL from owner>'
$env:DISPOSABLE_NEON_BRANCH = '1'
npx jest orchestrator/test/migration-drift.test.js --verbose 2>&1 | Select-Object -Last 25
```

Expected: `Tests: 3 passed, 3 total`. Before/after row counts identical. If the URL is not a disposable branch, do not run this step. Remove the env vars after: `Remove-Item Env:DATABASE_URL; Remove-Item Env:DISPOSABLE_NEON_BRANCH`.

- [ ] **Step 4: Run the full suite**

```powershell
cd E:\repos\AALS
npx jest --silent 2>&1 | Select-Object -Last 15
```

Expected: Tests count equals the Task 0 baseline plus the new tests (2 + 2 + 5 + 2 Layer A, plus 1 skipped), with no failing suites.

- [ ] **Step 5: Commit**

```powershell
cd E:\repos\AALS
git add orchestrator/test/migration-drift.test.js orchestrator/test/fixtures/neon-row-counts.js
git commit -m "test(migration): case 4 dry-run zero-drift reconciliation" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Verify no em-dash or non-ASCII in new files and close out

**Files:** read only, plus checkpoint cleanup.

- [ ] **Step 1: ASCII scan on touched files**

```powershell
cd E:\repos\AALS
$files = @(
  'orchestrator/test/fixtures/migration-report-contract.js',
  'orchestrator/test/migration-report-contract.test.js',
  'orchestrator/test/fixtures/billing-fixture.js',
  'orchestrator/test/billing-fixture.test.js',
  'orchestrator/test/fixtures/neon-branch-gate.js',
  'orchestrator/test/neon-branch-gate.test.js',
  'orchestrator/test/migration-drift.test.js',
  'orchestrator/test/fixtures/neon-row-counts.js'
)
foreach ($f in $files) {
  $bad = Select-String -Path $f -Pattern '[^\x00-\x7F]'
  if ($bad) { "NON-ASCII: $f"; $bad } else { "ok: $f" }
}
```

Expected: `ok:` for every file. Fix any hit by replacing with ASCII (`-`, `"`, `'`) and re-run.

- [ ] **Step 2: Confirm the decision record**

Confirm `docs/superpowers/plans/ras-launch/s3-neon-data-billing/server-wiring-data-migration/e2e-billing-integration-test/migration-dry-run-zero-drift.md` is the only plan file written by this plan's author session. No plan or ADR edits are part of this plan's execution.

---

## Self-review checklist (for the executor)

- Dry run writes zero Postgres rows: Layer A (spy throws on any write, records none) and Layer B (row counts before equal after).
- Report per-tenant credit, debit and balance are integers in micro-dollars and equal the file-backend balance (`balance_micros` equals `expectedBalanceMicros[tenant]`).
- `drift_count` is 0.
- Layer B skipped unless `DATABASE_URL` is a `.neon.tech` host AND `DISPOSABLE_NEON_BRANCH=1`.
- No report field name is invented; all come from `migration-report-contract.js`, pinned in Task 2 from the sibling plan.
- Outputs: `billing-fixture.js` (shared with the billing gate), the passing case 4 file.
- Commit trailers use the Co-Authored-By line from the session attribution reminder.

## Failure handling

- Sibling seam mismatch (entry point name, report field names, store method names): STOP, do not guess, report the exact mismatch to the coordinator.
- Oracle disagreement with the hand-computed value: the implementation is wrong; fix the implementation, not the expected value.
- Jest red on baseline: STOP before Task 2.
