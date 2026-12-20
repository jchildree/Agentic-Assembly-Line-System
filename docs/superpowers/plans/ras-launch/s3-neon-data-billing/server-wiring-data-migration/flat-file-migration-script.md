# Flat-file to Postgres Migration Script Implementation Plan

> Leaf plan (depth 4). Execute task by task with TDD. Steps use checkbox syntax.

**Parent:** `s3-neon-data-billing/server-wiring-data-migration` (ADR-0002 section 3, Data and billing on Neon).
**Sibling dependencies:** storage factory and Postgres adapter (storage-factory-consumers plan), Neon schema and money column (prior Neon data plan). See "Seam contracts" below; this plan does not build either.
**Output consumers:** the E2E test and the owner cutover checklist read the reconciliation report format defined here.

**Goal:** Ship a one-time, idempotent, dry-run-capable importer that moves the flat-file wallet ledger (`runs/<tenant>/ledger.jsonl`), the tenant store JSON, and run snapshots (`runs/<tenant>/<runId>/snapshot.json`) into Postgres on Neon, converting dollar floats to integer micro-dollars, and emits a per-tenant reconciliation report whose before (flat files) and after (Postgres) balances must match to zero micro-dollars.

**Architecture:** Two layers. A pure core module `orchestrator/migration/flat-file-migration.js` reads flat files, plans rows, computes balances, applies writes through an injected store object, and builds the report. A thin CLI `scripts/migrate-flat-files-to-pg.js` parses arguments, opens the store via the storage factory (injectable for tests), and writes the report file. No test touches a real database; tests use an in-memory fake store that implements the seam contract.

**Tech Stack:** Node.js (CommonJS, `'use strict'`), Jest 29.7.0 (`orchestrator/test/`), `crypto` for SHA-256. No new npm dependencies.

---

## Current-state facts (verified in source)

- `orchestrator/money-math.js` exports only `round2` (cent rounding via `Math.round((n + Number.EPSILON) * 100) / 100`) and `isFiniteNumber`. There is no micro-dollar helper. This plan adds `toMicros` using the same EPSILON-nudged rounding and enforces cent granularity.
- `orchestrator/wallet.js` derives balance by folding rows: credit adds `amount_usd`, debit subtracts `marked_up_price_usd`, final value `round2`. Credits carry `idem_key` and `stripe_ref`. Debits carry `provider`, `model`, `tokens_in`, `tokens_out`, `provider_cost_usd`, `marked_up_price_usd`, `run_id`. Neither row kind has a row id; `ledger.js` only adds `timestamp`.
- `orchestrator/tenant-ledger.js` stores tenant rows at `<baseRunsDir>/<tenantId>/ledger.jsonl` and stamps `tenant_id` on each row.
- `orchestrator/tenant-store.js` persists one JSON file `{ byCustomer: {stripeCustomerId: tenantId}, tiers: {tenantId: {status, priceId, updatedAt}} }`. Its `load()` is not exported, so this plan re-parses the same shape.
- `orchestrator/snapshot.js` writes `<runsDir>/<runId>/snapshot.json` (`runId, state, envelopePath, totalCostUsd, reason, abortedAt`). It carries no money column that enters the wallet.
- `orchestrator/index.js` calls `appendLedgerEntry(runsDir, {runId, projectSlug, outcome, totalUsd, lanes, cacheSavingsUsd})`. These are per-run cost records with `outcome` and no `kind`. They are NOT wallet rows and this importer must skip them.
- `orchestrator/tenant-scope.js` exports `createTenantContext(tenantId)` (returns an object with `tenantId`; throws `TenantScopeError` on non-slug input). Slug regex: `^[a-z0-9][a-z0-9_-]*$` (case-insensitive).
- No storage factory exists yet (`orchestrator/storage/` is absent). The CLI requires it lazily and tests inject a fake.

## Decisions made in this plan

1. **Money unit:** `amount_micros` is a signed BIGINT. Credit = `+toMicros(amount_usd)`. Debit = `-toMicros(marked_up_price_usd)`. Balance = `SUM(amount_micros)`. `provider_cost_micros` is stored for debits (nullable). Sub-cent input (not a multiple of 10000 micros) is a blocker, not a silent round, because `wallet.js` only ever writes cents.
2. **Entry id:** flat-file rows have no id. `entry_key = sha256(tenantId + "\n" + lineNo + "\n" + rawLine)`. Idempotency key is the pair `(source_sha256, entry_key)`, matching the item requirement "source file hash plus ledger entry id".
3. **Changed source is a hard blocker.** If a flat file's current SHA-256 differs from the one recorded in `import_sources` for the same path, apply refuses. There is no override flag. Appending to a live file after a partial import would otherwise double-insert.
4. **Fail closed on bad rows.** Unparseable JSON lines, unknown `kind`, tenant_id mismatch with the directory, sub-cent amounts, and invalid tenant slugs are all blockers (exit 2). `ledger.js` silently skips bad lines; the importer must not.
5. **Cost records are skipped, not imported:** rows with no `kind` and an `outcome` key (from `orchestrator/index.js`) are counted in `skipped_cost_rows` and are not wallet money.
6. **Tenant discovery:** a top-level directory under `runs/` is a tenant if its name passes `createTenantContext` AND it has no top-level `snapshot.json` (a run dir). Otherwise it is listed in `skipped_dirs`. A top-level `runs/ledger.jsonl` that contains any row with a `kind` is a blocker (cannot attribute to a tenant).
7. **Dry-run:** prints the full report JSON to stdout and writes nothing to disk. If a database URL is supplied, it also reads `hasEntry` to report `ledger_to_insert` vs `ledger_already_present`, and it never calls a write method. Apply writes the report to a file.
8. **Reconciliation after-balance** is computed only over rows whose `source_sha256` is one of this run's ledger source hashes, so live post-cutover writes do not create false drift.

## Seam contracts

### Inputs this plan needs (provided by sibling plans; faked in tests)

**From storage-factory-consumers plan:** module `orchestrator/storage/index.js` exporting `createStorage({ databaseUrl }) -> Promise<Store>`. The `Store` object must expose exactly:

| Method | Semantics |
|---|---|
| `store.ledger.assertSchema()` | Throws if `ledger_entries` lacks the columns in the Neon contract below or `amount_micros` is not BIGINT. |
| `store.ledger.hasEntry(sourceSha256, entryKey) -> Promise<boolean>` | Read-only. |
| `store.ledger.insertIfAbsent(record) -> Promise<'inserted' \| 'existing'>` | Insert; `ON CONFLICT (source_sha256, entry_key) DO NOTHING`; report which. |
| `store.ledger.sumMicrosBySourceSha256(shas) -> Promise<Map<tenantId, number>>` | `SUM(amount_micros) GROUP BY tenant_id WHERE source_sha256 = ANY(shas)`. Returns JS numbers (safe up to 2^53 micros, about 9e9 USD; the owner's ledger is far below). |
| `store.tenants.upsertCustomer({stripeCustomerId, tenantId, sourceSha256})` | Upsert by `stripe_customer_id`. |
| `store.tenants.upsertTier({tenantId, status, priceId, updatedAt, sourceSha256})` | Upsert by `tenant_id`. |
| `store.runs.upsertSnapshot({tenantId, runId, sourceSha256, snapshot})` | Upsert by `(tenant_id, run_id)`; `snapshot` stored as JSONB. |
| `store.importSources.findByPath(path) -> Promise<{path, sha256, row_count} \| null>` | Read. |
| `store.importSources.record({path, sha256, rowCount})` | Upsert by `path`. |
| `store.withTransaction(fn)` | Runs `fn(txStore)` in one transaction; `txStore` has the same shape. |
| `store.close()` | Releases the pool. |

**Neon schema contract (from prior Neon data plan):**

- `ledger_entries(tenant_id text not null, entry_key text not null, source_sha256 text not null, source_line int not null, kind text not null check (kind in ('credit','debit')), amount_micros bigint not null, provider_cost_micros bigint null, idem_key text null, stripe_ref text null, run_id text null, provider text null, model text null, tokens_in int null, tokens_out int null, created_at timestamptz null, unique (source_sha256, entry_key))`.
- `tenants_customers(stripe_customer_id text primary key, tenant_id text not null)`
- `tenant_tiers(tenant_id text primary key, status text null, price_id text null, updated_at timestamptz null, source_sha256 text not null)`
- `run_snapshots(tenant_id text not null, run_id text not null, source_sha256 text not null, body jsonb not null, primary key (tenant_id, run_id))`
- `import_sources(path text primary key, sha256 text not null, row_count int not null, imported_at timestamptz not null default now())`

**Assumption to verify in Task 0:** the Neon plan names the money column `amount_micros` and uses signed values. If it chose another name or unsigned pairs, update the `mapLedgerEntry` return shape and `sumMicrosBySourceSha256` in the store, not this plan's logic. Task 0 greps the Neon plan to confirm.

### Outputs this plan provides

1. **Core module** `orchestrator/migration/flat-file-migration.js` exports: `readSources`, `planImport`, `beforeBalancesMicros`, `tenantIdsOf`, `legacyWalletUsd`, `checkPreviousImports`, `previewImport`, `applyImport`, `buildReport`, `exitCodeFor`, `EXIT`, `REPORT_SCHEMA_VERSION`.
2. **CLI** `scripts/migrate-flat-files-to-pg.js` exports `main(argv, deps)` and `parseCliArgs(argv)`. Command: `node scripts/migrate-flat-files-to-pg.js [--dry-run|--apply] [--runs-dir DIR] [--tenant-store FILE] [--report FILE] [--database-url URL]`. npm alias `migrate:flat-files`.
3. **Reconciliation report JSON** (schema_version 1), shape below. Consumed by the E2E test and the cutover checklist.
4. **Exit codes:** `0` passed; `1` drift or legacy-wallet mismatch on at least one tenant; `2` blockers present, or any runtime failure (DB error, schema mismatch, corrupt tenant store); `64` usage error.

### Report format (schema_version 1)

```json
{
  "schema_version": 1,
  "mode": "dry-run | apply",
  "generated_at": "ISO-8601",
  "money_unit": "micro_usd",
  "inputs": { "runs_dir": "...", "tenant_store": "... or null", "ledger_files": 0, "snapshot_files": 0 },
  "tenants": [
    {
      "tenant_id": "tenant-a",
      "ledger_records": 2,
      "before_micros": 9970000,
      "after_micros": 9970000,
      "drift_micros": 0,
      "legacy_wallet_usd": 9.97,
      "legacy_wallet_matches": true,
      "status": "planned | ok | drift | legacy-mismatch | blocked"
    }
  ],
  "write": { "ledger_inserted": 2, "ledger_existing": 0, "customers": 1, "tiers": 1, "snapshots": 1, "sources_recorded": 3 },
  "summary": {
    "tenant_count": 1, "ledger_records": 2, "customers": 1, "tiers": 1, "snapshots": 1, "source_files": 3,
    "skipped_cost_rows": 0, "skipped_dirs": [],
    "blockers": [ { "file": "...", "lineNo": 3, "message": "..." } ],
    "drift_tenants": [], "legacy_mismatch_tenants": [], "max_abs_drift_micros": 0, "passed": true
  }
}
```

`write` is `null` when no database URL is given. In dry-run with a database it is `{ "ledger_to_insert": n, "ledger_already_present": m }` (preview keys, not write keys). `after_micros` and `drift_micros` are `null` in dry-run.

---

## File Structure

| Path | Action | Responsibility |
|---|---|---|
| `orchestrator/money-math.js` | Modify | Add `toMicros`, `MICROS_PER_USD`, `MICROS_PER_CENT`. |
| `orchestrator/test/money-math.test.js` | Create | Unit tests for `toMicros`. |
| `orchestrator/migration/flat-file-migration.js` | Create | Pure core: read, plan, balances, apply, report, exit codes. |
| `orchestrator/test/helpers/flat-file-fixture.js` | Create | `writeFixture(root)` builds runs/tenant-store fixture; `makeFakeStore()` implements the seam contract in memory. |
| `orchestrator/test/flat-file-migration.test.js` | Create | Core unit and integration tests. |
| `scripts/migrate-flat-files-to-pg.js` | Create | CLI wrapper, argument parsing, report file write. |
| `orchestrator/test/migrate-flat-files-cli.test.js` | Create | CLI tests with injected fake store. |
| `package.json` | Modify | Add script `migrate:flat-files`. |

No other files are touched. Do NOT stage `.claude/settings.json` (already modified in the working tree, unrelated).

---

## Task 0: Preflight verification

**Files:** none modified.

- [ ] **Step 1: Confirm branch and clean scope**

Run: `git -C E:/repos/AALS rev-parse --abbrev-ref HEAD`
Expected: a branch name that is NOT `main` or `master`. Current expected value: `feat/ouroboros-console`. If it is `main`, stop and create a feature branch before continuing.

- [ ] **Step 2: Confirm the Neon money column name**

Run: `git -C E:/repos/AALS ls-files docs/superpowers/plans/ras-launch | findstr /i neon`
Then read the Neon data plan file the listing returns, and grep it for `amount_micros`.
Expected: the plan names the money column `amount_micros` (signed BIGINT). If it names a different column, STOP and report the name; the `mapLedgerEntry` return shape and the store seam must be updated before implementation.

- [ ] **Step 3: Confirm the tenant-store default path**

Run (PowerShell): `Select-String -Path E:\repos\AALS\orchestrator\server.js -Pattern 'createTenantStore|TENANT_STORE|tenant-store'`
Expected: one line showing how `server.js` builds the store path. Record that path. The CLI default in Task 8 must equal it, relative to `--runs-dir`. If the server uses an absolute env var only, the CLI default is `process.env.TENANT_STORE_PATH || path.join(runsDir, 'tenant-store.json')`; update Task 8 accordingly.

- [ ] **Step 4: Run the existing suite for a baseline**

Run: `npx jest --silent`
Expected: all existing suites pass. Record the final `Tests:` line. If anything is red before this work starts, stop and report it; do not mix pre-existing failures into this change.

- [ ] **Step 5: Confirm ASCII-only rule for new files**

Run (PowerShell): `Select-String -Path E:\repos\AALS\docs\superpowers\plans\ras-launch\s3-neon-data-billing\server-wiring-data-migration\flat-file-migration-script.md -Pattern '[^\x00-\x7F]'`
Expected: no output. (This plan is ASCII; keep it that way when editing.)

---

## Task 1: Add `toMicros` to money-math

**Files:**
- Modify: `orchestrator/money-math.js`
- Create: `orchestrator/test/money-math.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/money-math.test.js`:

```js
'use strict';

const { toMicros, MICROS_PER_USD, MICROS_PER_CENT, round2 } = require('../money-math');

describe('toMicros', () => {
  test('converts cent-exact USD floats to integer micro-dollars', () => {
    expect(toMicros(0.29)).toBe(290000);
    expect(toMicros(12)).toBe(12000000);
    expect(toMicros(-1.5)).toBe(-1500000);
    expect(toMicros(0)).toBe(0);
  });

  test('absorbs float drift on cent-exact sums', () => {
    expect(toMicros(0.1 + 0.2)).toBe(300000);
    expect(Number.isInteger(toMicros(0.1 + 0.2))).toBe(true);
  });

  test('rejects sub-cent amounts instead of rounding silently', () => {
    expect(() => toMicros(0.001)).toThrow(RangeError);
    expect(() => toMicros(1.005)).toThrow(RangeError);
  });

  test('rejects non-finite and non-number input', () => {
    expect(() => toMicros('1')).toThrow(TypeError);
    expect(() => toMicros(NaN)).toThrow(TypeError);
    expect(() => toMicros(Infinity)).toThrow(TypeError);
    expect(() => toMicros(undefined)).toThrow(TypeError);
  });

  test('exports the unit constants and agrees with round2', () => {
    expect(MICROS_PER_USD).toBe(1000000);
    expect(MICROS_PER_CENT).toBe(10000);
    expect(toMicros(round2(3.14159))).toBe(3140000);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx jest orchestrator/test/money-math.test.js`
Expected: FAIL. `toMicros is not a function` (or undefined), since the export does not exist yet.

- [ ] **Step 3: Implement**

Replace the full contents of `orchestrator/money-math.js` with:

```js
'use strict';

const MICROS_PER_USD = 1000000;
const MICROS_PER_CENT = 10000;

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function toMicros(usd) {
  if (!isFiniteNumber(usd)) {
    throw new TypeError('toMicros: amount must be a finite number');
  }
  const micros = Math.round((usd + Number.EPSILON) * MICROS_PER_USD);
  if (micros % MICROS_PER_CENT !== 0) {
    throw new RangeError('toMicros: sub-cent amount ' + usd);
  }
  return micros;
}

module.exports = { round2, isFiniteNumber, toMicros, MICROS_PER_USD, MICROS_PER_CENT };
```

Note on the rounding rule: the EPSILON nudge mirrors `round2`. Because `toMicros` rejects anything that is not a whole cent after rounding to micros, the nudge never changes a value that `wallet.js` could have written.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest orchestrator/test/money-math.test.js`
Expected: `PASS orchestrator/test/money-math.test.js`, `Tests: 5 passed, 5 total`.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/money-math.js orchestrator/test/money-math.test.js
git commit -m "feat(money): add toMicros cent-exact micro-dollar conversion

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Source readers (tenant discovery, tenant store, ledgers, snapshots)

**Files:**
- Create: `orchestrator/migration/flat-file-migration.js` (readers only in this task)
- Create: `orchestrator/test/helpers/flat-file-fixture.js`
- Create: `orchestrator/test/flat-file-migration.test.js` (reader tests)

- [ ] **Step 1: Create the fixture helper**

Create `orchestrator/test/helpers/flat-file-fixture.js`:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function makeTempRoot(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

const LEDGER_ROWS = [
  { timestamp: '2026-12-01T00:00:00.000Z', kind: 'credit', amount_usd: 10, stripe_ref: 'ch_1', idem_key: 'evt-1', tenant_id: 'tenant-a' },
  { timestamp: '2026-12-01T00:01:00.000Z', kind: 'debit', provider: 'claude', model: 'm', tokens_in: 100, tokens_out: 50, provider_cost_usd: 0.02, marked_up_price_usd: 0.03, run_id: 'run-1', tenant_id: 'tenant-a' },
];

function writeFixture(root) {
  const runs = path.join(root, 'runs');
  const tenantDir = path.join(runs, 'tenant-a');
  fs.mkdirSync(path.join(tenantDir, 'run-1'), { recursive: true });
  fs.writeFileSync(path.join(tenantDir, 'ledger.jsonl'), LEDGER_ROWS.map(r => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(tenantDir, 'run-1', 'snapshot.json'), JSON.stringify({ runId: 'run-1', state: 'PHASE_COMPLETE', totalCostUsd: 0.02 }, null, 2));
  const tenantStore = path.join(root, 'tenant-store.json');
  fs.writeFileSync(tenantStore, JSON.stringify({
    byCustomer: { cus_1: 'tenant-a' },
    tiers: { 'tenant-a': { status: 'active', priceId: 'price_1', updatedAt: '2026-12-02T00:00:00.000Z' } },
  }, null, 2));
  return { root, runs, tenantStore, tenantDir };
}

function makeFakeStore() {
  const ledgerRows = new Map();
  const customers = new Map();
  const tiers = new Map();
  const snapshots = new Map();
  const sources = new Map();
  const state = { ledgerRows, customers, tiers, snapshots, sources, sumDelta: 0 };
  const store = {
    ledger: {
      assertSchema: async () => {},
      hasEntry: async (sha, key) => ledgerRows.has(sha + '|' + key),
      insertIfAbsent: async rec => {
        const k = rec.sourceSha256 + '|' + rec.entryKey;
        if (ledgerRows.has(k)) return 'existing';
        ledgerRows.set(k, rec);
        return 'inserted';
      },
      sumMicrosBySourceSha256: async shas => {
        const wanted = new Set(shas);
        const out = new Map();
        for (const rec of ledgerRows.values()) {
          if (!wanted.has(rec.sourceSha256)) continue;
          out.set(rec.tenantId, (out.get(rec.tenantId) || 0) + rec.amountMicros);
        }
        if (state.sumDelta && out.size) {
          const first = [...out.keys()][0];
          out.set(first, out.get(first) + state.sumDelta);
        }
        return out;
      },
    },
    tenants: {
      upsertCustomer: async c => { customers.set(c.stripeCustomerId, c); },
      upsertTier: async t => { tiers.set(t.tenantId, t); },
    },
    runs: {
      upsertSnapshot: async s => { snapshots.set(s.tenantId + '|' + s.runId, s); },
    },
    importSources: {
      findByPath: async p => sources.get(p) || null,
      record: async f => { sources.set(f.path, { path: f.path, sha256: f.sha256, row_count: f.rowCount }); },
    },
    withTransaction: async fn => fn(store),
    close: async () => {},
    _state: state,
  };
  return store;
}

module.exports = { makeTempRoot, writeFixture, makeFakeStore, LEDGER_ROWS };
```

- [ ] **Step 2: Write the failing reader tests**

Create `orchestrator/test/flat-file-migration.test.js`:

```js
'use strict';

const fs = require('fs');
const path = require('path');
const { makeTempRoot, writeFixture } = require('./helpers/flat-file-fixture');
const { readSources } = require('../migration/flat-file-migration');

describe('readSources', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });

  test('discovers the tenant, its ledger, its snapshot and the tenant store', () => {
    const s = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    expect(s.ledgers).toHaveLength(1);
    expect(s.ledgers[0].tenantId).toBe('tenant-a');
    expect(s.ledgers[0].entries.map(e => e.lineNo)).toEqual([1, 2]);
    expect(s.ledgers[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(s.snapshots.map(x => x.runId)).toEqual(['run-1']);
    expect(s.tenantStore.byCustomer).toEqual({ cus_1: 'tenant-a' });
    expect(s.errors).toEqual([]);
    expect(s.skipped).toEqual([]);
  });

  test('skips a run directory at top level and an invalid slug, reporting both', () => {
    fs.mkdirSync(path.join(fx.runs, 'run-9'));
    fs.writeFileSync(path.join(fx.runs, 'run-9', 'snapshot.json'), '{}');
    fs.mkdirSync(path.join(fx.runs, 'Bad Name!'));
    const s = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    expect(s.skipped.map(x => x.name).sort()).toEqual(['Bad Name!', 'run-9']);
    expect(s.ledgers.map(l => l.tenantId)).toEqual(['tenant-a']);
  });

  test('records unparseable lines instead of skipping them', () => {
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), '{not json\n');
    const s = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    expect(s.ledgers[0].parseErrors).toEqual([expect.objectContaining({ lineNo: 3 })]);
  });

  test('flags an untenanted top-level ledger that holds wallet rows', () => {
    fs.writeFileSync(path.join(fx.runs, 'ledger.jsonl'), JSON.stringify({ kind: 'credit', amount_usd: 1 }) + '\n');
    const s = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    expect(s.errors).toEqual([expect.objectContaining({ file: path.join(fx.runs, 'ledger.jsonl') })]);
  });

  test('ignores a top-level ledger that holds only run cost records', () => {
    fs.writeFileSync(path.join(fx.runs, 'ledger.jsonl'), JSON.stringify({ outcome: 'complete', totalUsd: 0.5 }) + '\n');
    const s = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    expect(s.errors).toEqual([]);
  });

  test('fails closed on a corrupt tenant store', () => {
    fs.writeFileSync(fx.tenantStore, '{broken');
    expect(() => readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore })).toThrow(/tenant store is corrupt/);
  });

  test('returns null tenant store when the path is absent', () => {
    const s = readSources({ runsDir: fx.runs, tenantStorePath: path.join(fx.root, 'missing.json') });
    expect(s.tenantStore).toBeNull();
  });
});
```

Note on the untenanted-ledger rule: a top-level `ledger.jsonl` is an error only if some row has a `kind` key. Cost-only ledgers are ignored (Decision 5). The reader itself records the rows; the error decision is made here so `planImport` stays simple.

- [ ] **Step 3: Run to verify failure**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: FAIL with `Cannot find module '../migration/flat-file-migration'`.

- [ ] **Step 4: Implement the readers**

Create `orchestrator/migration/flat-file-migration.js`:

```js
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { createTenantContext } = require('../tenant-scope');
const { toMicros } = require('../money-math');
const walletBalanceUsd = require('../wallet').balanceOf;

const REPORT_SCHEMA_VERSION = 1;
const EXIT = { ok: 0, drift: 1, blocked: 2, usage: 64 };

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function isValidTenantId(name) {
  try {
    createTenantContext(name);
    return true;
  } catch (err) {
    return false;
  }
}

function discoverTenantDirs(runsDir) {
  const tenantDirs = [];
  const skipped = [];
  if (!fs.existsSync(runsDir)) return { tenantDirs, skipped };
  for (const name of fs.readdirSync(runsDir).sort()) {
    const dir = path.join(runsDir, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    if (fs.existsSync(path.join(dir, 'snapshot.json'))) {
      skipped.push({ name, reason: 'run directory at top level' });
      continue;
    }
    if (!isValidTenantId(name)) {
      skipped.push({ name, reason: 'not a valid tenant slug' });
      continue;
    }
    tenantDirs.push({ tenantId: name, dir });
  }
  return { tenantDirs, skipped };
}

function readTenantStoreSource(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const bytes = fs.readFileSync(filePath);
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new Error('tenant store is corrupt (' + filePath + '): ' + err.message);
  }
  return {
    path: filePath,
    sha256: sha256Hex(bytes),
    byCustomer: parsed.byCustomer || {},
    tiers: parsed.tiers || {},
  };
}

function readLedgerSource(tenantId, dir) {
  const file = path.join(dir, 'ledger.jsonl');
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  const source = { tenantId, path: file, sha256: sha256Hex(bytes), entries: [], parseErrors: [] };
  bytes.toString('utf8').split('\n').forEach((raw, idx) => {
    const line = raw.replace(/\r$/, '');
    if (line.trim() === '') return;
    try {
      source.entries.push({ lineNo: idx + 1, raw: line, row: JSON.parse(line) });
    } catch (err) {
      source.parseErrors.push({ lineNo: idx + 1, message: err.message });
    }
  });
  return source;
}

function readSnapshotSources(tenantId, dir) {
  const out = [];
  for (const runId of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, runId, 'snapshot.json');
    if (!fs.existsSync(file)) continue;
    const bytes = fs.readFileSync(file);
    out.push({
      tenantId,
      runId,
      path: file,
      sha256: sha256Hex(bytes),
      snapshot: JSON.parse(bytes.toString('utf8')),
    });
  }
  return out;
}

function hasWalletRows(entries) {
  return entries.some(e => Object.prototype.hasOwnProperty.call(e.row, 'kind'));
}

function readSources({ runsDir, tenantStorePath }) {
  const errors = [];
  const { tenantDirs, skipped } = discoverTenantDirs(runsDir);
  const legacyPath = path.join(runsDir, 'ledger.jsonl');
  if (fs.existsSync(legacyPath)) {
    const legacy = readLedgerSource(null, runsDir);
    if (legacy && hasWalletRows(legacy.entries)) {
      errors.push({ file: legacyPath, lineNo: null, message: 'untenanted ledger holds wallet rows; cannot attribute to a tenant' });
    }
  }
  const ledgers = [];
  const snapshots = [];
  for (const { tenantId, dir } of tenantDirs) {
    const ledger = readLedgerSource(tenantId, dir);
    if (ledger) ledgers.push(ledger);
    snapshots.push(...readSnapshotSources(tenantId, dir));
  }
  return {
    runsDir,
    skipped,
    errors,
    tenantStore: readTenantStoreSource(tenantStorePath),
    ledgers,
    snapshots,
  };
}

module.exports = {
  REPORT_SCHEMA_VERSION,
  EXIT,
  sha256Hex,
  readSources,
};
```

Note: `readLedgerSource(null, runsDir)` is called only to read the top-level legacy file. `readSources` never pushes that source into `ledgers`, so the legacy file is not imported.

- [ ] **Step 5: Run tests to verify pass**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: `Tests: 7 passed, 7 total`.

- [ ] **Step 6: Commit**

```bash
git add orchestrator/migration/flat-file-migration.js orchestrator/test/helpers/flat-file-fixture.js orchestrator/test/flat-file-migration.test.js
git commit -m "feat(migration): flat-file source readers for tenant ledgers, store and snapshots

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Plan rows (micro-dollar mapping, keys, blockers)

**Files:**
- Modify: `orchestrator/migration/flat-file-migration.js`
- Modify: `orchestrator/test/flat-file-migration.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `orchestrator/test/flat-file-migration.test.js`:

```js
const { planImport } = require('../migration/flat-file-migration');
const { sha256Hex } = require('../migration/flat-file-migration');

describe('planImport', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });
  const plan = () => planImport(readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore }));

  test('maps credit and debit rows to signed micro-dollars', () => {
    const p = plan();
    expect(p.blockers).toEqual([]);
    expect(p.ledgerRecords).toHaveLength(2);
    const [credit, debit] = p.ledgerRecords;
    expect(credit).toMatchObject({ kind: 'credit', tenantId: 'tenant-a', amountMicros: 10000000, idemKey: 'evt-1', stripeRef: 'ch_1', sourceLine: 1 });
    expect(debit).toMatchObject({ kind: 'debit', tenantId: 'tenant-a', amountMicros: -30000, providerCostMicros: 20000, runId: 'run-1', provider: 'claude', sourceLine: 2 });
  });

  test('entry key is sha256 over tenant, line number and raw line', () => {
    const p = plan();
    const raw = fs.readFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), 'utf8').split('\n')[0];
    expect(p.ledgerRecords[0].entryKey).toBe(sha256Hex('tenant-a\n1\n' + raw));
    expect(p.ledgerRecords[0].sourceSha256).toBe(readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore }).ledgers[0].sha256);
  });

  test('maps tenant store to customers and tiers and snapshots to run rows', () => {
    const p = plan();
    expect(p.customers).toEqual([expect.objectContaining({ stripeCustomerId: 'cus_1', tenantId: 'tenant-a' })]);
    expect(p.tiers).toEqual([expect.objectContaining({ tenantId: 'tenant-a', status: 'active', priceId: 'price_1' })]);
    expect(p.snapshots).toEqual([expect.objectContaining({ tenantId: 'tenant-a', runId: 'run-1' })]);
    expect(p.sourceFiles).toHaveLength(3);
    expect(p.ledgerSourceShas).toHaveLength(1);
  });

  test('skips run cost records (no kind, has outcome) and counts them', () => {
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), JSON.stringify({ outcome: 'complete', totalUsd: 0.5 }) + '\n');
    const p = plan();
    expect(p.skippedCostRows).toBe(1);
    expect(p.ledgerRecords).toHaveLength(2);
    expect(p.blockers).toEqual([]);
  });

  test('blocks unknown kinds, sub-cent amounts and tenant_id mismatches with line numbers', () => {
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), [
      JSON.stringify({ kind: 'refund', amount_usd: 1 }),
      JSON.stringify({ kind: 'credit', amount_usd: 0.001 }),
      JSON.stringify({ kind: 'credit', amount_usd: 1, tenant_id: 'tenant-b' }),
    ].join('\n') + '\n');
    const p = plan();
    expect(p.blockers.map(b => b.lineNo)).toEqual([3, 4, 5]);
    expect(p.blockers[0].message).toMatch(/unknown ledger kind/);
    expect(p.blockers[1].message).toMatch(/sub-cent/);
    expect(p.blockers[2].message).toMatch(/does not match directory/);
  });

  test('blocks unparseable lines and invalid customer tenant ids', () => {
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), '{oops\n');
    fs.writeFileSync(fx.tenantStore, JSON.stringify({ byCustomer: { cus_9: 'Bad Name!' }, tiers: {} }));
    const p = plan();
    expect(p.blockers.some(b => /unparseable JSON/.test(b.message) && b.lineNo === 3)).toBe(true);
    expect(p.blockers.some(b => /invalid tenant id for customer cus_9/.test(b.message))).toBe(true);
  });
});
```

Note: the tenant-store-fixture test in the last case overwrites the store; the valid `tenant-a` customer is therefore absent, which is fine because the test only asserts blockers.

- [ ] **Step 2: Run to verify failure**

Run: `npx jest orchestrator/test/flat-file-migration.test.js -t planImport`
Expected: FAIL, `planImport is not a function`.

- [ ] **Step 3: Implement planImport**

In `orchestrator/migration/flat-file-migration.js`, add these functions above `module.exports` and update the exports:

```js
function mapLedgerEntry(source, entry) {
  const { row, lineNo, raw } = entry;
  if (row.tenant_id !== undefined && row.tenant_id !== source.tenantId) {
    throw new Error('row tenant_id ' + JSON.stringify(row.tenant_id) + ' does not match directory ' + source.tenantId);
  }
  const base = {
    tenantId: source.tenantId,
    entryKey: sha256Hex(source.tenantId + '\n' + lineNo + '\n' + raw),
    sourceSha256: source.sha256,
    sourceLine: lineNo,
    createdAt: typeof row.timestamp === 'string' ? row.timestamp : null,
  };
  if (row.kind === 'credit') {
    return {
      ...base,
      kind: 'credit',
      amountMicros: toMicros(Number(row.amount_usd)),
      providerCostMicros: null,
      idemKey: row.idem_key || null,
      stripeRef: row.stripe_ref || null,
      runId: null,
      provider: null,
      model: null,
      tokensIn: null,
      tokensOut: null,
    };
  }
  if (row.kind === 'debit') {
    return {
      ...base,
      kind: 'debit',
      amountMicros: -toMicros(Number(row.marked_up_price_usd)),
      providerCostMicros: row.provider_cost_usd == null ? null : toMicros(Number(row.provider_cost_usd)),
      idemKey: null,
      stripeRef: null,
      runId: row.run_id || null,
      provider: row.provider || null,
      model: row.model || null,
      tokensIn: row.tokens_in == null ? null : row.tokens_in,
      tokensOut: row.tokens_out == null ? null : row.tokens_out,
    };
  }
  throw new Error('unknown ledger kind: ' + JSON.stringify(row.kind));
}

function isRunCostRecord(row) {
  return !Object.prototype.hasOwnProperty.call(row, 'kind') && Object.prototype.hasOwnProperty.call(row, 'outcome');
}

function planImport(sources) {
  const blockers = [];
  const ledgerRecords = [];
  let skippedCostRows = 0;
  for (const source of sources.ledgers) {
    for (const pe of source.parseErrors) {
      blockers.push({ file: source.path, lineNo: pe.lineNo, message: 'unparseable JSON: ' + pe.message });
    }
    for (const entry of source.entries) {
      if (isRunCostRecord(entry.row)) {
        skippedCostRows += 1;
        continue;
      }
      try {
        ledgerRecords.push(mapLedgerEntry(source, entry));
      } catch (err) {
        blockers.push({ file: source.path, lineNo: entry.lineNo, message: err.message });
      }
    }
  }

  const customers = [];
  const tiers = [];
  if (sources.tenantStore) {
    const store = sources.tenantStore;
    for (const [stripeCustomerId, tenantId] of Object.entries(store.byCustomer)) {
      if (!isValidTenantId(tenantId)) {
        blockers.push({ file: store.path, lineNo: null, message: 'invalid tenant id for customer ' + stripeCustomerId });
        continue;
      }
      customers.push({ stripeCustomerId, tenantId, sourceSha256: store.sha256 });
    }
    for (const [tenantId, tier] of Object.entries(store.tiers)) {
      tiers.push({
        tenantId,
        status: tier.status || null,
        priceId: tier.priceId || null,
        updatedAt: tier.updatedAt || null,
        sourceSha256: store.sha256,
      });
    }
  }

  const snapshots = sources.snapshots.map(s => ({
    tenantId: s.tenantId,
    runId: s.runId,
    sourceSha256: s.sha256,
    snapshot: s.snapshot,
  }));

  const sourceFiles = [];
  if (sources.tenantStore) {
    sourceFiles.push({ path: sources.tenantStore.path, sha256: sources.tenantStore.sha256, rowCount: customers.length + tiers.length });
  }
  for (const l of sources.ledgers) {
    sourceFiles.push({ path: l.path, sha256: l.sha256, rowCount: l.entries.length });
  }
  for (const s of sources.snapshots) {
    sourceFiles.push({ path: s.path, sha256: s.sha256, rowCount: 1 });
  }

  const ledgerSourceShas = [...new Set(sources.ledgers.map(l => l.sha256))];

  return {
    blockers,
    ledgerRecords,
    skippedCostRows,
    customers,
    tiers,
    snapshots,
    sourceFiles,
    ledgerSourceShas,
  };
}
```

Also add `isValidTenantId` to the export list later (already defined above). Update the export block to:

```js
module.exports = {
  REPORT_SCHEMA_VERSION,
  EXIT,
  sha256Hex,
  readSources,
  planImport,
};
```

Note: the `isRunCostRecord` check runs before the tenant_id check, so cost records are never attributed. The tenant store's invalid-slug path uses `isValidTenantId`, which is defined in Task 2.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: `Tests: 13 passed, 13 total`.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/migration/flat-file-migration.js orchestrator/test/flat-file-migration.test.js
git commit -m "feat(migration): plan rows with micro-dollar mapping and fail-closed blockers

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Before balances and legacy wallet cross-check

**Files:**
- Modify: `orchestrator/migration/flat-file-migration.js`
- Modify: `orchestrator/test/flat-file-migration.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `orchestrator/test/flat-file-migration.test.js`:

```js
const { beforeBalancesMicros, tenantIdsOf, legacyWalletUsd } = require('../migration/flat-file-migration');

describe('before balances', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });
  const sources = () => readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });

  test('folds credits and debits into micro-dollars per tenant', () => {
    const plan = planImport(sources());
    expect(beforeBalancesMicros(plan).get('tenant-a')).toBe(9970000);
  });

  test('matches the legacy wallet.balanceOf value to the cent', () => {
    expect(legacyWalletUsd(fx.runs, 'tenant-a')).toBe(9.97);
    expect(legacyWalletUsd(fx.runs, 'tenant-zz')).toBe(0);
  });

  test('tenantIdsOf is the sorted union across ledgers, tiers, customers and snapshots', () => {
    const s = sources();
    const p = planImport(s);
    expect(tenantIdsOf(s, p)).toEqual(['tenant-a']);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx jest orchestrator/test/flat-file-migration.test.js -t "before balances"`
Expected: FAIL, functions not exported.

- [ ] **Step 3: Implement**

Add to `orchestrator/migration/flat-file-migration.js` above `module.exports`:

```js
function beforeBalancesMicros(plan) {
  const out = new Map();
  for (const r of plan.ledgerRecords) {
    out.set(r.tenantId, (out.get(r.tenantId) || 0) + r.amountMicros);
  }
  return out;
}

function tenantIdsOf(sources, plan) {
  const ids = new Set();
  for (const l of sources.ledgers) ids.add(l.tenantId);
  for (const c of plan.customers) ids.add(c.tenantId);
  for (const t of plan.tiers) ids.add(t.tenantId);
  for (const s of plan.snapshots) ids.add(s.tenantId);
  return [...ids].sort();
}

function legacyWalletUsd(runsDir, tenantId) {
  return walletBalanceUsd(runsDir, createTenantContext(tenantId));
}
```

Also add `beforeBalancesMicros, tenantIdsOf, legacyWalletUsd` to `module.exports`.

Note: `wallet.balanceOf` rounds to cents, so `legacy_wallet_matches` compares `legacy_usd` against `before_micros / 1e6` within 1e-9. Because `toMicros` enforces whole cents, a mismatch means the flat-file arithmetic disagrees with wallet's own rounding, which is a real finding.

- [ ] **Step 4: Run tests**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: `Tests: 16 passed, 16 total`.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/migration/flat-file-migration.js orchestrator/test/flat-file-migration.test.js
git commit -m "feat(migration): before-balance folding and legacy wallet cross-check

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Idempotent apply, preview and source-change guard

**Files:**
- Modify: `orchestrator/migration/flat-file-migration.js`
- Modify: `orchestrator/test/flat-file-migration.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `orchestrator/test/flat-file-migration.test.js`:

```js
const { makeFakeStore } = require('./helpers/flat-file-fixture');
const { checkPreviousImports, previewImport, applyImport } = require('../migration/flat-file-migration');

describe('apply and idempotency', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });
  const plan = () => planImport(readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore }));

  test('first apply inserts every ledger row and records every source', async () => {
    const store = makeFakeStore();
    const counts = await applyImport(store, plan());
    expect(counts).toEqual({ ledger_inserted: 2, ledger_existing: 0, customers: 1, tiers: 1, snapshots: 1, sources_recorded: 3 });
    expect(store._state.ledgerRows.size).toBe(2);
  });

  test('re-running apply on unchanged files inserts nothing new', async () => {
    const store = makeFakeStore();
    await applyImport(store, plan());
    const second = await applyImport(store, plan());
    expect(second.ledger_inserted).toBe(0);
    expect(second.ledger_existing).toBe(2);
    expect(store._state.ledgerRows.size).toBe(2);
  });

  test('checkPreviousImports is empty on first run and on unchanged source', async () => {
    const store = makeFakeStore();
    const p = plan();
    expect(await checkPreviousImports(store, p.sourceFiles)).toEqual([]);
    await applyImport(store, p);
    expect(await checkPreviousImports(store, plan().sourceFiles)).toEqual([]);
  });

  test('checkPreviousImports blocks a source whose hash changed since last import', async () => {
    const store = makeFakeStore();
    await applyImport(store, plan());
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), JSON.stringify({ kind: 'credit', amount_usd: 1 }) + '\n');
    const blockers = await checkPreviousImports(store, plan().sourceFiles);
    expect(blockers).toEqual([expect.objectContaining({ file: path.join(fx.tenantDir, 'ledger.jsonl') })]);
    expect(blockers[0].message).toMatch(/source changed since previous import/);
  });

  test('previewImport writes nothing and counts already-present rows', async () => {
    const store = makeFakeStore();
    const p = plan();
    expect(await previewImport(store, p)).toEqual({ ledger_to_insert: 2, ledger_already_present: 0 });
    expect(store._state.ledgerRows.size).toBe(0);
    await applyImport(store, p);
    expect(await previewImport(store, plan())).toEqual({ ledger_to_insert: 0, ledger_already_present: 2 });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx jest orchestrator/test/flat-file-migration.test.js -t "apply and idempotency"`
Expected: FAIL, functions not exported.

- [ ] **Step 3: Implement**

Add above `module.exports` in `orchestrator/migration/flat-file-migration.js`:

```js
async function checkPreviousImports(store, sourceFiles) {
  const blockers = [];
  for (const f of sourceFiles) {
    const prev = await store.importSources.findByPath(f.path);
    if (prev && prev.sha256 !== f.sha256) {
      blockers.push({
        file: f.path,
        lineNo: null,
        message: 'source changed since previous import (was ' + prev.sha256.slice(0, 12) + ', now ' + f.sha256.slice(0, 12) + '); freeze the flat files and re-run',
      });
    }
  }
  return blockers;
}

async function previewImport(store, plan) {
  let present = 0;
  for (const rec of plan.ledgerRecords) {
    if (await store.ledger.hasEntry(rec.sourceSha256, rec.entryKey)) present += 1;
  }
  return {
    ledger_to_insert: plan.ledgerRecords.length - present,
    ledger_already_present: present,
  };
}

async function applyImport(store, plan) {
  return store.withTransaction(async tx => {
    const counts = {
      ledger_inserted: 0,
      ledger_existing: 0,
      customers: 0,
      tiers: 0,
      snapshots: 0,
      sources_recorded: 0,
    };
    for (const rec of plan.ledgerRecords) {
      const outcome = await tx.ledger.insertIfAbsent(rec);
      if (outcome === 'inserted') counts.ledger_inserted += 1;
      else counts.ledger_existing += 1;
    }
    for (const c of plan.customers) {
      await tx.tenants.upsertCustomer(c);
      counts.customers += 1;
    }
    for (const t of plan.tiers) {
      await tx.tenants.upsertTier(t);
      counts.tiers += 1;
    }
    for (const s of plan.snapshots) {
      await tx.runs.upsertSnapshot(s);
      counts.snapshots += 1;
    }
    for (const f of plan.sourceFiles) {
      await tx.importSources.record(f);
      counts.sources_recorded += 1;
    }
    return counts;
  });
}
```

Add `checkPreviousImports, previewImport, applyImport` to `module.exports`.

Note: `applyImport` runs in one transaction through `withTransaction`, so a mid-import failure leaves no partial state. The fake store's `withTransaction` simply calls back with itself.

- [ ] **Step 4: Run tests**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: `Tests: 21 passed, 21 total`.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/migration/flat-file-migration.js orchestrator/test/flat-file-migration.test.js
git commit -m "feat(migration): idempotent transactional apply, dry-run preview and source-change guard

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Reconciliation report and exit codes

**Files:**
- Modify: `orchestrator/migration/flat-file-migration.js`
- Modify: `orchestrator/test/flat-file-migration.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `orchestrator/test/flat-file-migration.test.js`:

```js
const { buildReport, exitCodeFor, EXIT } = require('../migration/flat-file-migration');

describe('buildReport and exitCodeFor', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });
  const inputs = () => {
    const sources = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    const plan = planImport(sources);
    return {
      sources,
      plan,
      blockers: [...sources.errors, ...plan.blockers],
      beforeMicros: beforeBalancesMicros(plan),
      legacyUsdByTenant: new Map([['tenant-a', 9.97]]),
      generatedAt: '2026-12-17T00:00:00.000Z',
    };
  };

  test('dry-run report is planned, has no after or drift, and exits 0', () => {
    const r = buildReport({ ...inputs(), mode: 'dry-run', afterMicros: null, writeCounts: null });
    expect(r.schema_version).toBe(1);
    expect(r.money_unit).toBe('micro_usd');
    expect(r.tenants).toEqual([expect.objectContaining({
      tenant_id: 'tenant-a', ledger_records: 2, before_micros: 9970000, after_micros: null, drift_micros: null,
      legacy_wallet_usd: 9.97, legacy_wallet_matches: true, status: 'planned',
    })]);
    expect(r.summary.passed).toBe(true);
    expect(exitCodeFor(r)).toBe(EXIT.ok);
  });

  test('apply with zero drift is ok and exits 0', () => {
    const r = buildReport({ ...inputs(), mode: 'apply', afterMicros: new Map([['tenant-a', 9970000]]), writeCounts: { ledger_inserted: 2 } });
    expect(r.tenants[0]).toMatchObject({ drift_micros: 0, status: 'ok' });
    expect(r.summary.drift_tenants).toEqual([]);
    expect(r.summary.passed).toBe(true);
    expect(exitCodeFor(r)).toBe(EXIT.ok);
  });

  test('a non-zero drift in either direction is flagged and exits 1', () => {
    const r = buildReport({ ...inputs(), mode: 'apply', afterMicros: new Map([['tenant-a', 9969990]]), writeCounts: { ledger_inserted: 2 } });
    expect(r.tenants[0]).toMatchObject({ drift_micros: -10, status: 'drift' });
    expect(r.summary.drift_tenants).toEqual(['tenant-a']);
    expect(r.summary.max_abs_drift_micros).toBe(10);
    expect(r.summary.passed).toBe(false);
    expect(exitCodeFor(r)).toBe(EXIT.drift);
  });

  test('a legacy wallet mismatch fails the run with exit 1', () => {
    const i = inputs();
    i.legacyUsdByTenant = new Map([['tenant-a', 9.98]]);
    const r = buildReport({ ...i, mode: 'apply', afterMicros: new Map([['tenant-a', 9970000]]), writeCounts: {} });
    expect(r.tenants[0]).toMatchObject({ legacy_wallet_matches: false, status: 'legacy-mismatch' });
    expect(r.summary.legacy_mismatch_tenants).toEqual(['tenant-a']);
    expect(exitCodeFor(r)).toBe(EXIT.drift);
  });

  test('any blocker exits 2 even in dry-run', () => {
    const i = inputs();
    i.blockers = [{ file: 'x', lineNo: 9, message: 'unknown ledger kind: "refund"' }];
    const r = buildReport({ ...i, mode: 'dry-run', afterMicros: null, writeCounts: null });
    expect(r.summary.passed).toBe(false);
    expect(exitCodeFor(r)).toBe(EXIT.blocked);
  });

  test('apply without an after reading is blocked, not passed', () => {
    const r = buildReport({ ...inputs(), mode: 'apply', afterMicros: null, writeCounts: null });
    expect(r.tenants[0].status).toBe('blocked');
    expect(r.summary.passed).toBe(false);
  });
});
```

Note: `summary.passed` in apply mode requires `afterMicros !== null`. In dry-run it requires only zero blockers.

- [ ] **Step 2: Run to verify failure**

Run: `npx jest orchestrator/test/flat-file-migration.test.js -t buildReport`
Expected: FAIL, `buildReport is not a function`.

- [ ] **Step 3: Implement**

Add above `module.exports`:

```js
function buildReport(input) {
  const {
    mode,
    generatedAt,
    sources,
    plan,
    blockers,
    beforeMicros,
    afterMicros,
    legacyUsdByTenant,
    writeCounts,
  } = input;

  const tenants = tenantIdsOf(sources, plan).map(tenantId => {
    const before = beforeMicros.get(tenantId) || 0;
    const after = afterMicros ? (afterMicros.get(tenantId) || 0) : null;
    const drift = after === null ? null : after - before;
    const legacy = legacyUsdByTenant.get(tenantId);
    const legacyMatches = legacy === undefined ? null : Math.abs(legacy - before / 1e6) < 1e-9;
    let status = 'ok';
    if (mode === 'dry-run') status = 'planned';
    else if (after === null) status = 'blocked';
    else if (drift !== 0) status = 'drift';
    else if (legacyMatches === false) status = 'legacy-mismatch';
    return {
      tenant_id: tenantId,
      ledger_records: plan.ledgerRecords.filter(r => r.tenantId === tenantId).length,
      before_micros: before,
      after_micros: after,
      drift_micros: drift,
      legacy_wallet_usd: legacy === undefined ? null : legacy,
      legacy_wallet_matches: legacyMatches,
      status,
    };
  });

  const driftTenants = tenants.filter(t => t.drift_micros !== null && t.drift_micros !== 0).map(t => t.tenant_id);
  const legacyMismatch = tenants.filter(t => t.legacy_wallet_matches === false).map(t => t.tenant_id);
  const maxAbs = tenants.reduce((m, t) => Math.max(m, Math.abs(t.drift_micros || 0)), 0);
  const passed = blockers.length === 0 && (
    mode === 'dry-run' ||
    (afterMicros !== null && driftTenants.length === 0 && legacyMismatch.length === 0)
  );

  return {
    schema_version: REPORT_SCHEMA_VERSION,
    mode,
    generated_at: generatedAt,
    money_unit: 'micro_usd',
    inputs: {
      runs_dir: sources.runsDir,
      tenant_store: sources.tenantStore ? sources.tenantStore.path : null,
      ledger_files: sources.ledgers.length,
      snapshot_files: sources.snapshots.length,
    },
    tenants,
    write: writeCounts || null,
    summary: {
      tenant_count: tenants.length,
      ledger_records: plan.ledgerRecords.length,
      customers: plan.customers.length,
      tiers: plan.tiers.length,
      snapshots: plan.snapshots.length,
      source_files: plan.sourceFiles.length,
      skipped_cost_rows: plan.skippedCostRows,
      skipped_dirs: sources.skipped,
      blockers,
      drift_tenants: driftTenants,
      legacy_mismatch_tenants: legacyMismatch,
      max_abs_drift_micros: maxAbs,
      passed,
    },
  };
}

function exitCodeFor(report) {
  if (report.summary.blockers.length > 0) return EXIT.blocked;
  if (!report.summary.passed) return EXIT.drift;
  return EXIT.ok;
}
```

Add `buildReport, exitCodeFor` to `module.exports`. The `EXIT` constant is already exported.

- [ ] **Step 4: Run tests**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: `Tests: 27 passed, 27 total`.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/migration/flat-file-migration.js orchestrator/test/flat-file-migration.test.js
git commit -m "feat(migration): reconciliation report schema v1 and exit code mapping

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Verify-blocking edge cases through the core

**Files:**
- Modify: `orchestrator/test/flat-file-migration.test.js`

- [ ] **Step 1: Add the drift-injection and schema tests**

Append to `orchestrator/test/flat-file-migration.test.js`:

```js
describe('reconciliation drift detection end to end', () => {
  let fx;
  beforeEach(() => { fx = writeFixture(makeTempRoot('flatmig-')); });
  const run = async (store) => {
    const s = readSources({ runsDir: fx.runs, tenantStorePath: fx.tenantStore });
    const p = planImport(s);
    const before = beforeBalancesMicros(p);
    const legacy = new Map([['tenant-a', 9.97]]);
    const blockers = [...s.errors, ...p.blockers, ...(await checkPreviousImports(store, p.sourceFiles))];
    const counts = await applyImport(store, p);
    const after = await store.ledger.sumMicrosBySourceSha256(p.ledgerSourceShas);
    return buildReport({ sources: s, plan: p, blockers, beforeMicros: before, afterMicros: after, legacyUsdByTenant: legacy, writeCounts: counts, mode: 'apply', generatedAt: 'T' });
  };

  test('a store that loses a debit reports drift of -30000 micros and exits 1', async () => {
    const store = makeFakeStore();
    store._state.sumDelta = 30000;
    const r = await run(store);
    expect(r.tenants[0]).toMatchObject({ before_micros: 9970000, after_micros: 10000000, drift_micros: 30000, status: 'drift' });
    expect(exitCodeFor(r)).toBe(EXIT.drift);
  });

  test('a clean store round-trips to zero drift and exits 0', async () => {
    const r = await run(makeFakeStore());
    expect(r.tenants[0].drift_micros).toBe(0);
    expect(exitCodeFor(r)).toBe(EXIT.ok);
  });
});
```

The `sumDelta` hook models a broken store. Its only purpose is to prove that the reconciler detects drift; it is not a production code path.

- [ ] **Step 2: Run the full file**

Run: `npx jest orchestrator/test/flat-file-migration.test.js`
Expected: `Tests: 29 passed, 29 total`. If the drift test reports `after_micros` 10000000 but the fake's delta lands on a different tenant, the fake adds delta to the first key; with only tenant-a present that is the same tenant. Confirm the numbers, do not weaken the assertion.

- [ ] **Step 3: Commit**

```bash
git add orchestrator/test/flat-file-migration.test.js
git commit -m "test(migration): prove reconciliation detects injected store drift

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: CLI wrapper, npm script and CLI tests

**Files:**
- Create: `scripts/migrate-flat-files-to-pg.js`
- Create: `orchestrator/test/migrate-flat-files-cli.test.js`
- Modify: `package.json`

- [ ] **Step 1: Write the failing CLI tests**

Create `orchestrator/test/migrate-flat-files-cli.test.js`:

```js
'use strict';

const fs = require('fs');
const path = require('path');
const { makeTempRoot, writeFixture, makeFakeStore } = require('./helpers/flat-file-fixture');
const { main, parseCliArgs } = require('../../scripts/migrate-flat-files-to-pg');

function capture() {
  const chunks = [];
  return { write: s => { chunks.push(s); return true; }, text: () => chunks.join('') };
}

const FIXED = { now: () => new Date('2026-12-17T00:00:00.000Z') };

describe('parseCliArgs', () => {
  test('defaults to dry-run with runs dir and tenant store next to it', () => {
    const o = parseCliArgs(['--runs-dir', '/x/runs']);
    expect(o.mode).toBe('dry-run');
    expect(o.tenantStore).toBe(path.join('/x/runs', 'tenant-store.json'));
  });

  test('rejects unknown flags with exitCode 64', () => {
    try {
      parseCliArgs(['--nope']);
      throw new Error('should have thrown');
    } catch (err) {
      expect(err.exitCode).toBe(64);
    }
  });
});

describe('main', () => {
  let fx;
  beforeEach(() => {
    delete process.env.DATABASE_URL;
    fx = writeFixture(makeTempRoot('flatmig-cli-'));
  });

  test('dry-run without a database prints the plan, writes no files, exits 0', async () => {
    const out = capture();
    const code = await main(['--runs-dir', fx.runs, '--tenant-store', fx.tenantStore], { ...FIXED, stdout: out });
    expect(code).toBe(0);
    const report = JSON.parse(out.text());
    expect(report.mode).toBe('dry-run');
    expect(report.tenants[0]).toMatchObject({ tenant_id: 'tenant-a', before_micros: 9970000, status: 'planned' });
    expect(fs.existsSync(path.join(fx.runs, 'migrations'))).toBe(false);
  });

  test('dry-run with a database previews without writing', async () => {
    const store = makeFakeStore();
    const out = capture();
    const code = await main(['--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--database-url', 'postgres://fake'],
      { ...FIXED, stdout: out, createStore: async () => store });
    expect(code).toBe(0);
    expect(JSON.parse(out.text()).write).toEqual({ ledger_to_insert: 2, ledger_already_present: 0 });
    expect(store._state.ledgerRows.size).toBe(0);
  });

  test('apply writes the report file, reconciles to zero drift and exits 0', async () => {
    const store = makeFakeStore();
    const reportPath = path.join(fx.root, 'report.json');
    const out = capture();
    const code = await main(['--apply', '--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--report', reportPath, '--database-url', 'postgres://fake'],
      { ...FIXED, stdout: out, createStore: async () => store });
    expect(code).toBe(0);
    const saved = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(saved.mode).toBe('apply');
    expect(saved.tenants[0]).toMatchObject({ after_micros: 9970000, drift_micros: 0, status: 'ok' });
    expect(saved.write.ledger_inserted).toBe(2);
    expect(store._state.ledgerRows.size).toBe(2);
  });

  test('apply is idempotent across two runs', async () => {
    const store = makeFakeStore();
    const reportPath = path.join(fx.root, 'report.json');
    const args = ['--apply', '--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--report', reportPath, '--database-url', 'postgres://fake'];
    await main(args, { ...FIXED, stdout: capture(), createStore: async () => store });
    const code = await main(args, { ...FIXED, stdout: capture(), createStore: async () => store });
    expect(code).toBe(0);
    const saved = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(saved.write).toMatchObject({ ledger_inserted: 0, ledger_existing: 2 });
  });

  test('apply on a changed source writes nothing, reports the blocker, exits 2', async () => {
    const store = makeFakeStore();
    const reportPath = path.join(fx.root, 'report.json');
    const args = ['--apply', '--runs-dir', fx.runs, '--tenant-store', fx.tenantStore, '--report', reportPath, '--database-url', 'postgres://fake'];
    await main(args, { ...FIXED, stdout: capture(), createStore: async () => store });
    fs.appendFileSync(path.join(fx.tenantDir, 'ledger.jsonl'), JSON.stringify({ kind: 'credit', amount_usd: 1 }) + '\n');
    const before = store._state.ledgerRows.size;
    const code = await main(args, { ...FIXED, stdout: capture(), createStore: async () => store });
    expect(code).toBe(2);
    expect(store._state.ledgerRows.size).toBe(before);
    const saved = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(saved.summary.blockers[0].message).toMatch(/source changed/);
  });

  test('apply without a database URL is a usage error (exit 64)', async () => {
    await expect(main(['--apply', '--runs-dir', fx.runs, '--tenant-store', fx.tenantStore], { ...FIXED, stdout: capture() }))
      .rejects.toMatchObject({ exitCode: 64 });
  });
});
```

Note: `main()` must throw on usage errors and let the caller set the exit code. The bottom-of-file runner maps `err.exitCode` to `process.exitCode`.

- [ ] **Step 2: Run to verify failure**

Run: `npx jest orchestrator/test/migrate-flat-files-cli.test.js`
Expected: FAIL, `Cannot find module '../../scripts/migrate-flat-files-to-pg'`.

- [ ] **Step 3: Implement the CLI**

Create `scripts/migrate-flat-files-to-pg.js`:

```js
#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const core = require('../orchestrator/migration/flat-file-migration');

const { EXIT } = core;

function usageError(message) {
  const err = new Error(message);
  err.exitCode = EXIT.usage;
  return err;
}

function requireValue(argv, i, flag) {
  if (i >= argv.length || argv[i].startsWith('--')) {
    throw usageError(flag + ' requires a value');
  }
  return argv[i];
}

function parseCliArgs(argv) {
  const opts = {
    mode: 'dry-run',
    runsDir: 'runs',
    tenantStore: null,
    reportPath: null,
    databaseUrl: process.env.DATABASE_URL || null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.mode = 'apply';
    else if (a === '--dry-run') opts.mode = 'dry-run';
    else if (a === '--runs-dir') opts.runsDir = requireValue(argv, ++i, a);
    else if (a === '--tenant-store') opts.tenantStore = requireValue(argv, ++i, a);
    else if (a === '--report') opts.reportPath = requireValue(argv, ++i, a);
    else if (a === '--database-url') opts.databaseUrl = requireValue(argv, ++i, a);
    else throw usageError('unknown argument ' + a);
  }
  if (!opts.tenantStore) opts.tenantStore = path.join(opts.runsDir, 'tenant-store.json');
  return opts;
}

async function main(argv, deps = {}) {
  const stdout = deps.stdout || process.stdout;
  const now = deps.now || (() => new Date());
  const opts = parseCliArgs(argv);
  if (opts.mode === 'apply' && !opts.databaseUrl) {
    throw usageError('--apply requires --database-url or DATABASE_URL');
  }

  const sources = core.readSources({ runsDir: opts.runsDir, tenantStorePath: opts.tenantStore });
  const plan = core.planImport(sources);
  const blockers = [...sources.errors, ...plan.blockers];
  const beforeMicros = core.beforeBalancesMicros(plan);
  const legacyUsdByTenant = new Map(
    core.tenantIdsOf(sources, plan).map(id => [id, core.legacyWalletUsd(opts.runsDir, id)])
  );

  let writeCounts = null;
  let afterMicros = null;
  if (opts.databaseUrl) {
    const createStore = deps.createStore || require('../orchestrator/storage').createStorage;
    const store = await createStore({ databaseUrl: opts.databaseUrl });
    try {
      await store.ledger.assertSchema();
      blockers.push(...await core.checkPreviousImports(store, plan.sourceFiles));
      if (opts.mode === 'dry-run') {
        writeCounts = await core.previewImport(store, plan);
      } else if (blockers.length === 0) {
        writeCounts = await core.applyImport(store, plan);
        afterMicros = await store.ledger.sumMicrosBySourceSha256(plan.ledgerSourceShas);
      }
    } finally {
      await store.close();
    }
  }

  const generatedAt = now().toISOString();
  const report = core.buildReport({
    mode: opts.mode,
    generatedAt,
    sources,
    plan,
    blockers,
    beforeMicros,
    afterMicros,
    legacyUsdByTenant,
    writeCounts,
  });

  if (opts.mode === 'apply') {
    const reportPath = opts.reportPath ||
      path.join(opts.runsDir, 'migrations', 'flat-file-' + generatedAt.replace(/[:.]/g, '-') + '.json');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    stdout.write('report written: ' + reportPath + '\n');
  }
  stdout.write(JSON.stringify(report, null, 2) + '\n');
  return core.exitCodeFor(report);
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    code => { process.exitCode = code; },
    err => {
      process.stderr.write('migrate-flat-files-to-pg: ' + err.message + '\n');
      process.exitCode = err.exitCode || EXIT.blocked;
    }
  );
}

module.exports = { main, parseCliArgs };
```

- [ ] **Step 4: Add the npm script**

In `package.json`, inside the `"scripts"` object, add this entry (keep valid JSON; add a trailing comma only if another key follows):

```json
    "migrate:flat-files": "node scripts/migrate-flat-files-to-pg.js"
```

Save as UTF-8 without BOM. Verify with: `node -e "JSON.parse(require('fs').readFileSync('package.json','utf8')); console.log('ok')"`
Expected: `ok`.

- [ ] **Step 5: Run the CLI tests**

Run: `npx jest orchestrator/test/migrate-flat-files-cli.test.js`
Expected: `Tests: 8 passed, 8 total`.

- [ ] **Step 6: Smoke-test the real CLI against a throwaway fixture**

Run (PowerShell):
```powershell
node -e "const f=require('./orchestrator/test/helpers/flat-file-fixture');const r=f.makeTempRoot('smoke-');f.writeFixture(r);console.log(r)"
```
Take the printed directory as `<ROOT>`, then run:
`node scripts/migrate-flat-files-to-pg.js --runs-dir <ROOT>/runs --tenant-store <ROOT>/tenant-store.json`
Expected: exit code 0 (`$LASTEXITCODE` is 0), JSON on stdout with `"mode": "dry-run"`, `"before_micros": 9970000`, and `"status": "planned"`, and no `migrations` directory created under `<ROOT>/runs`.

- [ ] **Step 7: Commit**

```bash
git add scripts/migrate-flat-files-to-pg.js orchestrator/test/migrate-flat-files-cli.test.js package.json
git commit -m "feat(migration): CLI for flat-file to Postgres import with dry-run and reconciliation

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Full verification

**Files:** none modified.

- [ ] **Step 1: Run the three new suites**

Run: `npx jest orchestrator/test/money-math.test.js orchestrator/test/flat-file-migration.test.js orchestrator/test/migrate-flat-files-cli.test.js`
Expected: three `PASS` lines and `Tests: 5 passed` + `Tests: 29 passed` + `Tests: 8 passed`. Total 42, zero failures.

- [ ] **Step 2: Run the whole suite**

Run: `npx jest --silent`
Expected: same pass count as the Task 0 baseline plus 42 new tests, zero failures. If an existing suite regresses, it is most likely `wallet.test.js` or `tenant-ledger.test.js` (both use `money-math`). The only change to `money-math.js` is additive, so investigate before touching it.

- [ ] **Step 3: Confirm ASCII-only in every new or edited file**

Run (PowerShell):
```powershell
Select-String -Path E:\repos\AALS\orchestrator\money-math.js,E:\repos\AALS\orchestrator\migration\flat-file-migration.js,E:\repos\AALS\scripts\migrate-flat-files-to-pg.js,E:\repos\AALS\orchestrator\test\money-math.test.js,E:\repos\AALS\orchestrator\test\flat-file-migration.test.js,E:\repos\AALS\orchestrator\test\migrate-flat-files-cli.test.js,E:\repos\AALS\orchestrator\test\helpers\flat-file-fixture.js,E:\repos\AALS\package.json -Pattern '[^\x00-\x7F]'
```
Expected: no output. Any match must be replaced with ASCII before commit.

- [ ] **Step 4: Confirm the report schema against the seam doc**

Run: `node -e "const c=require('./orchestrator/migration/flat-file-migration');console.log(c.REPORT_SCHEMA_VERSION, JSON.stringify(c.EXIT))"`
Expected: `1 {"ok":0,"drift":1,"blocked":2,"usage":64}`. These values are the consumer contract; changing them requires bumping `schema_version`.

- [ ] **Step 5: Confirm the working tree holds only the intended files**

Run: `git status --short`
Expected: the new and modified files from this plan appear, plus the pre-existing unrelated entries (`M .claude/settings.json`, and the untracked ADR and plans directories). `.claude/settings.json` must not be staged.

---

## Task 10: Hand-off to the cutover checklist

**Files:** none modified. This task records what the owner runs and what the sibling plans must still deliver.

- [ ] **Step 1: Write the owner command sequence into the commit message of Task 8** (already committed). The owner runs, in order:

```text
1. Freeze writes: stop the hosted service or put tenant writes on hold.
2. node scripts/migrate-flat-files-to-pg.js --runs-dir runs --tenant-store <path> --dry-run   (expect exit 0)
3. node scripts/migrate-flat-files-to-pg.js --runs-dir runs --tenant-store <path> --apply --database-url $env:DATABASE_URL
4. Read the written report under runs/migrations/. Expect "passed": true and drift_tenants: [].
5. Re-run step 3 once and confirm write.ledger_inserted is 0 (idempotency check).
```

Step 3 uses the PowerShell form because the owner runs on Windows.

- [ ] **Step 2: Record the hand-off**

Nothing to commit in this task. The sibling plans must deliver the seam contracts listed above before Task 8's apply path can run against a real database. The E2E test consumes `schema_version: 1` reports; the cutover checklist consumes the exit codes and `summary.passed`.

---

## Self-review checklist (run by the executor before reporting done)

- [ ] Every task above has exact file paths and real code; no step says "add error handling" without the code.
- [ ] Expected outputs are concrete (counts, micro values, exit codes).
- [ ] `toMicros` rounding matches `round2` in shape and rejects sub-cent input.
- [ ] Idempotency: second apply inserts 0 (covered by two tests, CLI and core).
- [ ] Changed-source guard is a hard blocker with no override flag.
- [ ] Dry-run never calls `insertIfAbsent`, `upsert*`, `record`, or `withTransaction` writes; it only calls `hasEntry` and `findByPath`. Confirm in `previewImport` and `main`.
- [ ] Report schema matches the "Report format (schema_version 1)" section field for field.
- [ ] ASCII only; no em-dashes or smart quotes anywhere in the new files.
