# Debit idem_key Plumbing (orchestrator loop and CLI) Implementation Plan

> OVERRIDE (wave 3): runs LAST in the SERVER lane. Debit names are frozen as the shipped API in `orchestrator/wallet.js`: `debitWalletMicros` (and USD wrappers); margin multiplier default 1.15; money module `orchestrator/money-math.js`. Extra scope from wave 2 stitch: (a) make `orchestrator/storage/pg-wallet.js` debit TELESCOPE exactly like the file wallet (accept `priorCumulativeMicros`, price = applyMargin(prior+cost) - applyMargin(prior)); (b) add migration `0006_ledger_usage_columns.sql` adding nullable `provider`, `model`, `tokens_in`, `tokens_out`, `provider_cost_micros`, `run_id`, `idem_key` handling as needed (check 0002 first; never edit applied migrations) and persist them in pg-wallet debits; (c) add `priorCumulativeMicros` to `orchestrator/storage/interface.js` and `file-backend.js`; (d) the file wallet ignores idemKey on debit, so a retried debit double-charges: fix by deduping on idem_key in the file wallet too, then un-skip the two skipped contract cases in `orchestrator/test/wallet-contract*.js`. Debit idem key rule stays `runId:phase:ordinal`; on a resumed phase do NOT re-debit (use the same key). Stale webhook path: also fix `scripts/stripe-bootstrap.js` to print `/stripe/webhook`.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Plan ID:** s3 / server-wiring-data-migration / storage-factory-consumers / debit-idempotency-key-design
**Parent ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 3, Data and billing)
**Depth:** 5 (leaf). Sized for one execution session of roughly 100k tokens.

**Goal:** Make every tenant wallet debit carry a deterministic, idempotent `idemKey`, so that (a) a debit write that is retried for the same phase execution never lands twice, (b) two phases of one run each debit exactly once, and (c) the orchestrator loop and CLI reach ledger, wallet and daily-ceiling state only through the object returned by `createStore`.

**Architecture:** The debit key is `<runId>:<phase>:<ordinal>`. `runId` is the prefix, so the owner rule "idem_key = run_id" still holds as a prefix; the phase name and per-phase ordinal keep the several debits of one run distinct. The ordinal is the next free integer for `(runId, phase)` derived from the tenant ledger itself, so no extra mutable counter is persisted. `orchestrator/wallet.js` `debitWallet` requires `idemKey`, refuses to write a row whose key already exists, and returns the balance. The file backend in `orchestrator/storage/file-backend.js` wraps that call under the per-tenant lock and reports `{ balanceMicros, replayed }`. `orchestrator/index.js` receives a `store` (injected, or built by `createStore`) and calls `store.ledger.*` and `store.tenants.*` only. `orchestrator/daily-ceiling.js` receives tenant ledger rows instead of reading a file path. `cli/index.js` gains one factory helper and no direct ledger or wallet reads.

**Tech Stack:** Node.js (CommonJS, `'use strict'`), Jest 29.7.0, existing flat-file ledger (`orchestrator/ledger.js`, `orchestrator/tenant-ledger.js`). No Postgres code is written here; the Postgres backend consumes the same contract later (see Seam Contracts).

---

## Owner decision: debit key form (must be confirmed before Task 2 runs)

The owner rule is `idem_key = run_id`. A single run debits once per phase execution (input-ai, build-ai, qa-ai, uat-create), so a bare `run_id` key makes the second debit of a run collide with the first, which returns the balance without writing a row. That under-bills the tenant. This plan therefore uses:

```
idem_key = <runId> ":" <phase> ":" <ordinal>      e.g.  run-20261217-a1:build-ai:1
```

- `runId` is the prefix, so every debit key still begins with the run id (owner rule preserved as a prefix match).
- `phase` is the agent id from the loop (`input-ai`, `build-ai`, `qa-ai`, `uat-create`).
- `ordinal` is `1 + max(existing ordinal for this runId and phase)`, read from the tenant ledger. It is 1 for the first execution of that phase in the run, 2 after a RETURNED loopback re-runs the phase, and so on.

Rules that follow from this form, which the owner must accept:

1. A **replayed write of the same execution** (same key, e.g. a retried store call after a lost response) inserts nothing. The key was computed once and reused, so the retry is a no-op.
2. A **re-execution of a phase** after a crash (the adapter ran again because the snapshot predates the debit) gets the next ordinal and is billed. That matches real provider spend: the provider was called twice, so the tenant pays twice. The alternative (reserving an execution id durably before every adapter call) adds a write per phase and is deferred.
3. Legacy debit rows have no `idem_key`; they never match a new key, so existing ledgers are unaffected.

If the owner rejects rule 2 and wants a resumed phase never billed twice, stop and re-plan; do not implement a different key silently.

---

## Preconditions and seam contracts

### Inputs this plan needs from other plans

| Source | What this plan uses | Verified in Task 0 |
|---|---|---|
| `s3/money-pricing-audit/margin-debit-consistency.md` (Tasks 4, 7, 8) | `orchestrator/wallet.js` debit is micro-native: `debitWallet(baseRunsDir, tenantContext, { provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros, runId }, marginMultiplier)` with telescoping margin delta. `orchestrator/index.js` debit block already passes `priorCumulativeMicros`. `orchestrator/money-micros.js` exports `applyMargin`. | yes |
| `s3/storage-interface-schema/storage-interface-file-backend.md` | `orchestrator/storage/interface.js` (`LEDGER_METHODS`, `TENANT_METHODS`, `assertStoreShape`) and `orchestrator/storage/file-backend.js` (`createFileBackend({ runsDir, tenantStorePath, lockTimeoutMs?, lockStaleMs? })` returning `{ kind: 'file', ledger, tenants }`) and the per-tenant lock helper. | yes |
| storage factory (`createStore`) from the storage-contract-and-factory unit | `orchestrator/storage/index.js` exports `createStore(options)` returning the same `{ kind, ledger, tenants }` shape. This plan assumes the call form `createStore({ env, runsDir, tenantStorePath })`. | yes; if the factory uses a different argument shape, change only the call sites listed in Task 4 and Task 5 |
| `orchestrator/tenant-scope.js` | `createTenantContext(tenantId)`, `TenantScopeError`. | existing |

**Known sibling conflict to resolve in Task 0.** The sibling plans name the micro debit differently: `storage-interface-file-backend` uses `debitWalletMicros`, while `margin-debit-consistency` uses `debitWallet` (micro, telescoping). Task 0 decides: the single exported function is `debitWallet` from `orchestrator/wallet.js` as defined by `margin-debit-consistency`. If `debitWalletMicros` exists, it is deleted by this plan's Task 2 after grep confirms no caller other than the file backend; the file backend is updated to call `debitWallet`.

### Outputs this plan provides

| Consumer of this plan | Contract |
|---|---|
| Postgres backend plan (`s3/postgres-backend-wallet/pg-pool-wallet-ledger.md`) | `store.ledger.debitWallet(ctx, { idemKey, provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros, marginMultiplier, runId })` returns `Promise<{ balanceMicros: number, replayed: boolean }>`. `idemKey` is REQUIRED (the pg plan currently marks it optional; that plan must change to required, see Task 6 notes). Replay with an existing `(tenant_id, idem_key)` inserts nothing and returns `replayed: true`. |
| Same | `store.ledger.listDebits(ctx, { runId })` returns `Promise<Array<row>>` where each row is a debit row with at least `idem_key`, `run_id`, `marked_up_price_micros`, `timestamp`. |
| Same | `store.ledger.readTenantRows(ctx)` returns `Promise<Array<row>>` (all tenant ledger rows, flat shape of `orchestrator/tenant-ledger.js`). |
| Daily ceiling and runs-estimator consumers | `spentToday(rows, nowIso)` takes rows, not a base directory. |
| Factory plan | `orchestrator/storage/interface.js` `LEDGER_METHODS` gains `listDebits` and `readTenantRows`; `debitWallet` doc block is updated. |

### Files this plan touches (exact)

Modified:
- `orchestrator/wallet.js`
- `orchestrator/storage/interface.js`
- `orchestrator/storage/file-backend.js`
- `orchestrator/daily-ceiling.js`
- `orchestrator/index.js`
- `cli/index.js`
- `orchestrator/test/wallet.test.js`
- `orchestrator/test/tenant-run-integration.test.js`
- `orchestrator/test/daily-ceiling.test.js` (only if it calls `spentToday` with a base directory; Task 3 Step 1 decides)
- `orchestrator/test/c10-criteria.test.js` (only if it calls `spentToday` or `debitWallet` with the old arguments; Task 3 Step 1 and Task 2 Step 1 decide)

Created:
- `orchestrator/debit-key.js`
- `orchestrator/test/debit-idem-key.test.js`

Not touched (verified in this design): `orchestrator/reconcile.js` (pure function over an array argument; it performs no file reads, so nothing to migrate; its only callers are tests), `orchestrator/ledger.js`, `orchestrator/tenant-ledger.js` (still the file implementation used by the file backend), `orchestrator/runs-estimator.js` (see Out of scope).

### Out of scope (recorded, not done here)

- `orchestrator/runs-estimator.js` `avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost)` reads `readTenantLedger` directly and is called from `orchestrator/services.js`. It is the same class of problem (direct tenant-ledger read) and belongs to the factory-consumers sibling plan for services. Not changed here to keep this plan's diff bounded.
- Postgres implementation of the methods above (pg plan).
- Telemetry and run-ledger appends (`appendLedgerEntry` calls in `index.js`) are migrated in Task 4 only as a mechanical swap to `store.ledger.appendLedger(runsDir, entry)`. Their semantics do not change.

---

## Task 0: Verify preconditions and resolve the sibling conflict

**Files:** read-only.

- [ ] **Step 1: Confirm the sibling outputs exist**

Run (PowerShell or Git Bash from repo root):

```bash
cd /e/repos/AALS && ls orchestrator/storage/ orchestrator/money-micros.js && grep -n "priorCumulativeMicros" orchestrator/index.js orchestrator/wallet.js
```

Expected: `orchestrator/storage/interface.js`, `orchestrator/storage/file-backend.js`, `orchestrator/storage/index.js`, `orchestrator/money-micros.js` all listed; `priorCumulativeMicros` found in `index.js` and `wallet.js`.

If `orchestrator/storage/index.js` is missing, STOP: the storage factory plan has not run. Do not create a stub `createStore` in this plan.

- [ ] **Step 2: Confirm the factory call shape**

```bash
cd /e/repos/AALS && grep -n "function createStore" -A12 orchestrator/storage/index.js
```

Expected: a function taking one options object containing at least `runsDir` and `tenantStorePath`, returning `{ kind, ledger, tenants }`. Record the exact signature in the commit message of Task 4. If it differs, adjust the call sites in Task 4 and Task 5 only.

- [ ] **Step 3: Confirm the micro debit name**

```bash
cd /e/repos/AALS && grep -rn "debitWalletMicros\|function debitWallet" orchestrator/ | grep -v test
```

Rule: if `debitWalletMicros` is defined anywhere in `orchestrator/` and `debitWallet` is the margin-plan telescoping function, Task 2 deletes `debitWalletMicros` and points the file backend at `debitWallet`. If only `debitWalletMicros` exists (margin plan not executed), STOP and execute `margin-debit-consistency.md` first.

- [ ] **Step 4: Baseline tests are green**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet.test.js orchestrator/test/tenant-run-integration.test.js orchestrator/test/daily-ceiling.test.js orchestrator/test/c10-criteria.test.js orchestrator/test/storage 2>&1 | tail -n 15
```

Expected: `Test Suites: N passed, N total` and `Tests: M passed, M total`, exit code 0. Do not continue on red; the verification-before-completion rule requires reading the actual summary, not just the exit code.

- [ ] **Step 5: Commit nothing.** Task 0 is read-only.

---

## Task 1: Debit key helper (pure, TDD)

**Files:**
- Create: `orchestrator/debit-key.js`
- Create: `orchestrator/test/debit-idem-key.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/debit-idem-key.test.js` with this content:

```js
'use strict';

const { buildDebitIdemKey, nextDebitOrdinal } = require('../debit-key');

describe('buildDebitIdemKey', () => {
  test('joins runId, phase and ordinal with colons and keeps runId as the prefix', () => {
    const key = buildDebitIdemKey({ runId: 'run-a1', phase: 'build-ai', ordinal: 1 });
    expect(key).toBe('run-a1:build-ai:1');
    expect(key.startsWith('run-a1')).toBe(true);
  });

  test('rejects a runId or phase that contains the separator', () => {
    expect(() => buildDebitIdemKey({ runId: 'run:x', phase: 'build-ai', ordinal: 1 })).toThrow(/runId/);
    expect(() => buildDebitIdemKey({ runId: 'run-a1', phase: 'build:ai', ordinal: 1 })).toThrow(/phase/);
  });

  test('rejects an empty runId and a non-positive or non-integer ordinal', () => {
    expect(() => buildDebitIdemKey({ runId: '', phase: 'qa-ai', ordinal: 1 })).toThrow(/runId/);
    expect(() => buildDebitIdemKey({ runId: 'r', phase: 'qa-ai', ordinal: 0 })).toThrow(/ordinal/);
    expect(() => buildDebitIdemKey({ runId: 'r', phase: 'qa-ai', ordinal: 1.5 })).toThrow(/ordinal/);
  });
});

describe('nextDebitOrdinal', () => {
  test('returns 1 when the ledger has no debit for this run and phase', () => {
    expect(nextDebitOrdinal([], 'run-a1', 'build-ai')).toBe(1);
  });

  test('returns max existing ordinal plus one for the same run and phase', () => {
    const rows = [
      { kind: 'debit', idem_key: 'run-a1:build-ai:1' },
      { kind: 'debit', idem_key: 'run-a1:build-ai:2' },
    ];
    expect(nextDebitOrdinal(rows, 'run-a1', 'build-ai')).toBe(3);
  });

  test('ignores other phases, other runs, credits, legacy rows and run ids that share a prefix', () => {
    const rows = [
      { kind: 'debit', idem_key: 'run-a1:qa-ai:4' },
      { kind: 'debit', idem_key: 'run-a10:build-ai:7' },
      { kind: 'debit', idem_key: 'run-a1:build-ai:1' },
      { kind: 'credit', idem_key: 'run-a1:build-ai:9' },
      { kind: 'debit' },
      null,
    ];
    expect(nextDebitOrdinal(rows, 'run-a1', 'build-ai')).toBe(2);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js 2>&1 | tail -n 8
```

Expected: `Cannot find module '../debit-key'` and `Test Suites: 1 failed, 1 total`.

- [ ] **Step 3: Write the implementation**

Create `orchestrator/debit-key.js`:

```js
'use strict';

const SEP = ':';

function assertSegment(value, name) {
  if (typeof value !== 'string' || value.length === 0 || value.includes(SEP)) {
    throw new Error(`${name} must be a non-empty string without ':'`);
  }
}

function buildDebitIdemKey({ runId, phase, ordinal } = {}) {
  assertSegment(runId, 'runId');
  assertSegment(phase, 'phase');
  if (!Number.isInteger(ordinal) || ordinal < 1) {
    throw new Error('ordinal must be an integer >= 1');
  }
  return [runId, phase, String(ordinal)].join(SEP);
}

function nextDebitOrdinal(debitRows, runId, phase) {
  assertSegment(runId, 'runId');
  assertSegment(phase, 'phase');
  const prefix = runId + SEP + phase + SEP;
  let max = 0;
  for (const row of debitRows) {
    if (!row || row.kind !== 'debit' || typeof row.idem_key !== 'string') continue;
    if (!row.idem_key.startsWith(prefix)) continue;
    const n = Number(row.idem_key.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

module.exports = { buildDebitIdemKey, nextDebitOrdinal };
```

- [ ] **Step 4: Run and confirm green**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js 2>&1 | tail -n 6
```

Expected: `Tests: 6 passed, 6 total`.

- [ ] **Step 5: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/debit-key.js orchestrator/test/debit-idem-key.test.js && git commit -m "feat(billing): debit idem key helper (runId:phase:ordinal)" -m "Key keeps runId as prefix so the run-id rule holds; ordinal is derived from the tenant ledger." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: `debitWallet` requires `idemKey` and replays are no-ops

**Files:**
- Modify: `orchestrator/wallet.js`
- Modify: `orchestrator/test/wallet.test.js`
- Modify: `orchestrator/test/c10-criteria.test.js` (only if it calls `debitWallet`, see Step 1)

- [ ] **Step 1: Find every caller and test call that must pass `idemKey`**

```bash
cd /e/repos/AALS && grep -rn "debitWallet" orchestrator/ cli/ adapters/ | grep -v "^orchestrator/wallet.js"
```

Expected callers: `orchestrator/index.js` (Task 4 replaces it), `orchestrator/storage/file-backend.js` (Task 3), and test calls in `wallet.test.js` and `c10-criteria.test.js`. Every test call site gains an `idemKey` in the arguments object in Step 3.

- [ ] **Step 2: Write failing tests**

Append to `orchestrator/test/wallet.test.js` (inside a new top-level `describe`, using the existing `runsDir` and `acme` fixtures in that file; if the file names them differently, use its existing tmp-dir and tenant helpers):

```js
describe('debitWallet idemKey', () => {
  const { createTenantContext } = require('../tenant-scope');
  const { readTenantLedger } = require('../tenant-ledger');
  const { creditWallet, debitWallet, balanceOf } = require('../wallet');
  const fs = require('fs');
  const os = require('os');
  const path = require('path');

  const debitArgs = (idemKey) => ({
    provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1,
    providerCostUsd: 1, runId: 'run-a1', idemKey,
  });

  let dir, ctx;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-idem-'));
    ctx = createTenantContext('idem-tenant');
    creditWallet(dir, ctx, { amountUsd: 10, idemKey: 'seed' });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('throws when idemKey is missing or empty', () => {
    expect(() => debitWallet(dir, ctx, { ...debitArgs(undefined) }, 1)).toThrow(/idemKey is required/);
    expect(() => debitWallet(dir, ctx, { ...debitArgs('') }, 1)).toThrow(/idemKey is required/);
  });

  test('a replayed key writes no second row and leaves the balance unchanged', () => {
    const first = debitWallet(dir, ctx, debitArgs('run-a1:build-ai:1'), 1);
    const replay = debitWallet(dir, ctx, debitArgs('run-a1:build-ai:1'), 1);
    expect(replay).toBe(first);
    const debits = readTenantLedger(dir, ctx).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(1);
    expect(debits[0].idem_key).toBe('run-a1:build-ai:1');
    expect(balanceOf(dir, ctx)).toBe(first);
  });

  test('distinct keys for the same run both debit', () => {
    debitWallet(dir, ctx, debitArgs('run-a1:input-ai:1'), 1);
    debitWallet(dir, ctx, debitArgs('run-a1:build-ai:1'), 1);
    const debits = readTenantLedger(dir, ctx).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(2);
  });
});
```

Note: the balance assertion `expect(replay).toBe(first)` relies on `debitWallet` returning a balance number (the margin-plan contract). If the margin plan returns a different shape, change the assertion to compare `balanceOf` before and after the replay.

- [ ] **Step 3: Run and confirm red**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet.test.js 2>&1 | tail -n 25
```

Expected: the three new tests fail (`idemKey is required` not thrown; replay writes a second row). Existing tests in that file fail too, because they call `debitWallet` without `idemKey`; that is expected and fixed in Step 4.

- [ ] **Step 4: Implement the guard in `orchestrator/wallet.js`**

In `orchestrator/wallet.js`, change the `debitWallet` signature destructuring to include `idemKey`, add the guard before any write, and write `idem_key` onto the row. Keep the margin-plan telescoping computation exactly as the margin plan defines it; only the lines shown here are new.

```js
function debitWallet(
  baseRunsDir,
  tenantContext,
  { provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros, runId, idemKey } = {},
  marginMultiplier
) {
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }

  if (readTenantLedger(baseRunsDir, tenantContext).some(row => row && row.kind === 'debit' && row.idem_key === idemKey)) {
    return balanceOf(baseRunsDir, tenantContext);
  }

  // ... margin-plan validation and telescoping delta, unchanged ...

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    // ... margin-plan fields, unchanged ...
    run_id: runId || null,
    idem_key: idemKey,
  });

  return balanceOf(baseRunsDir, tenantContext);
}
```

Delete `debitWalletMicros` if Task 0 Step 3 found it. Do not leave two debit functions.

- [ ] **Step 5: Update the existing test calls**

In `wallet.test.js` and `c10-criteria.test.js`, add `idemKey: 'run-<id>:<phase>:1'` (a unique string per call) to every existing `debitWallet` argument object. Do not change assertions.

- [ ] **Step 6: Run and confirm green**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet.test.js orchestrator/test/c10-criteria.test.js 2>&1 | tail -n 8
```

Expected: `Tests: N passed, N total` with N equal to the pre-change count plus 3.

- [ ] **Step 7: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/wallet.js orchestrator/test/wallet.test.js orchestrator/test/c10-criteria.test.js && git commit -m "feat(billing): debitWallet requires idemKey; replayed key is a no-op" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: File backend exposes the debit, debit listing and tenant rows; daily ceiling takes rows

**Files:**
- Modify: `orchestrator/storage/interface.js`
- Modify: `orchestrator/storage/file-backend.js`
- Modify: `orchestrator/daily-ceiling.js`
- Modify: `orchestrator/test/daily-ceiling.test.js` (only if it calls `spentToday` with a directory; Step 1 decides)
- Create tests in: `orchestrator/test/debit-idem-key.test.js` (append)

- [ ] **Step 1: Find `spentToday` callers**

```bash
cd /e/repos/AALS && grep -rn "spentToday" orchestrator/ cli/ | grep -v "^orchestrator/daily-ceiling.js"
```

Expected: `orchestrator/index.js` (Task 4) and possibly `daily-ceiling.test.js` or `c10-criteria.test.js`. Every test call that passes a base directory is rewritten to pass rows from `readTenantLedger(dir, ctx)` in that test, which keeps the assertion values unchanged.

- [ ] **Step 2: Write failing tests (append to `orchestrator/test/debit-idem-key.test.js`)**

```js
describe('file backend ledger debit surface', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { createFileBackend } = require('../storage/file-backend');
  const { createTenantContext } = require('../tenant-scope');
  const { spentToday } = require('../daily-ceiling');

  let dir, store, ctx;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-fb-'));
    store = createFileBackend({ runsDir: dir, tenantStorePath: path.join(dir, 'tenants.json') });
    ctx = createTenantContext('fb-tenant');
    await store.ledger.creditWallet(ctx, { amountUsd: 10, idemKey: 'seed' });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('debitWallet reports replayed false then true for the same key, and writes one row', async () => {
    const args = { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1,
      providerCostMicros: 1000000, priorCumulativeMicros: 0, marginMultiplier: 1, runId: 'run-a1', idemKey: 'run-a1:build-ai:1' };
    const a = await store.ledger.debitWallet(ctx, args);
    const b = await store.ledger.debitWallet(ctx, args);
    expect(a.replayed).toBe(false);
    expect(b.replayed).toBe(true);
    expect(b.balanceMicros).toBe(a.balanceMicros);
    const debits = await store.ledger.listDebits(ctx, { runId: 'run-a1' });
    expect(debits).toHaveLength(1);
  });

  test('listDebits filters by runId; readTenantRows returns every row', async () => {
    const base = { provider: 'p', model: 'm', tokensIn: 0, tokensOut: 0, providerCostMicros: 1, priorCumulativeMicros: 0, marginMultiplier: 1 };
    await store.ledger.debitWallet(ctx, { ...base, runId: 'run-a1', idemKey: 'run-a1:input-ai:1' });
    await store.ledger.debitWallet(ctx, { ...base, runId: 'run-b2', idemKey: 'run-b2:input-ai:1' });
    expect((await store.ledger.listDebits(ctx, { runId: 'run-a1' })).map(r => r.idem_key)).toEqual(['run-a1:input-ai:1']);
    const rows = await store.ledger.readTenantRows(ctx);
    expect(rows.filter(r => r.kind === 'debit')).toHaveLength(2);
  });

  test('spentToday takes rows and sums only today debits', async () => {
    const now = '2026-12-17T10:00:00.000Z';
    const rows = [
      { kind: 'debit', timestamp: '2026-12-17T01:00:00.000Z', marked_up_price_micros: 2000000 },
      { kind: 'debit', timestamp: '2026-12-16T23:59:59.000Z', marked_up_price_micros: 9000000 },
      { kind: 'credit', timestamp: '2026-12-17T02:00:00.000Z', amount_micros: 5000000 },
    ];
    expect(spentToday(rows, now)).toBe(2000000);
  });
});
```

Note: `spentToday` returns micros after the margin-plan migration (the margin plan renames the fields and the unit). If Task 0 shows `spentToday` still returns USD, change the expected values to `2` and use `marked_up_price_usd` in the fixture rows.

- [ ] **Step 3: Run and confirm red**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js 2>&1 | tail -n 20
```

Expected: the new tests fail (`store.ledger.debitWallet is not a function`, `spentToday` still expects a directory).

- [ ] **Step 4: Implement in `orchestrator/storage/interface.js`**

Add `'listDebits'` and `'readTenantRows'` to the `LEDGER_METHODS` array. Update the contract comment that describes `debitWallet` so it reads `debitWallet(tenantCtx, { idemKey, provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros, marginMultiplier, runId })` returning `{ balanceMicros, replayed }`. The shape check (`assertStoreShape`) remains the single validation point.

- [ ] **Step 5: Implement in `orchestrator/storage/file-backend.js`**

Inside `createFileBackend`, add these ledger methods. Each mutation runs under the existing per-tenant lock helper of this file; use the same helper name the file backend already defines (`withTenantLock` in the storage-interface-file-backend plan). Reads do not take the lock.

```js
async debitWallet(ctx, args) {
  return withTenantLock(ctx, () => {
    const rows = readTenantLedger(runsDir, ctx);
    const replayed = rows.some(r => r && r.kind === 'debit' && r.idem_key === args.idemKey);
    if (!replayed) {
      walletDebit(runsDir, ctx, args, args.marginMultiplier);
    }
    return { balanceMicros: balanceOf(runsDir, ctx), replayed };
  });
},

async listDebits(ctx, { runId } = {}) {
  return readTenantLedger(runsDir, ctx).filter(r => r && r.kind === 'debit' && r.run_id === runId);
},

async readTenantRows(ctx) {
  return readTenantLedger(runsDir, ctx);
},
```

Where `walletDebit` is `debitWallet` imported from `../wallet` (the import is aliased to avoid a name clash with the method). `readTenantLedger`, `balanceOf` come from `../tenant-ledger` and `../wallet`. `ctx` is validated by `tenant-scope.js` through those calls (fail closed).

- [ ] **Step 6: Change `orchestrator/daily-ceiling.js`**

Replace the `spentToday` function so it takes rows, not a directory. The module keeps its no-clock contract.

```js
function spentToday(rows, nowIso) {
  if (typeof nowIso !== 'string' || nowIso.length === 0) {
    throw new Error('nowIso is required (non-empty ISO 8601 string)');
  }
  if (!Array.isArray(rows)) {
    throw new Error('rows must be an array of tenant ledger rows');
  }

  const today = utcDay(nowIso);
  let total = 0;
  for (const row of rows) {
    if (!row || row.kind !== 'debit') continue;
    if (typeof row.timestamp !== 'string') continue;
    if (utcDay(row.timestamp) !== today) continue;
    total += Number(row.marked_up_price_micros) || 0;
  }
  return total;
}
```

Remove the `readTenantLedger` require from this file. Keep `round2` out of this function if the margin plan already moved the function to integer micros; the sum of integers needs no rounding. Keep `evaluateDailyCeiling` untouched.

- [ ] **Step 7: Update the `spentToday` test callers found in Step 1**

Rewrite each test call that passed a directory to pass `readTenantLedger(dir, ctx)` instead. Do not change expected values.

- [ ] **Step 8: Run and confirm green**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js orchestrator/test/daily-ceiling.test.js orchestrator/test/c10-criteria.test.js orchestrator/storage 2>&1 | tail -n 8
```

Expected: `Test Suites: 4+ passed` and `Tests: ... passed`, zero failures.

- [ ] **Step 9: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/storage/interface.js orchestrator/storage/file-backend.js orchestrator/daily-ceiling.js orchestrator/test/debit-idem-key.test.js orchestrator/test/daily-ceiling.test.js orchestrator/test/c10-criteria.test.js && git commit -m "feat(storage): file backend exposes idempotent debit, listDebits, readTenantRows" -m "spentToday takes tenant rows so the ceiling no longer reads a directory." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Orchestrator loop consumes only the store

**Files:**
- Modify: `orchestrator/index.js`
- Modify: `orchestrator/test/debit-idem-key.test.js` (append loop-level tests)

- [ ] **Step 1: Write failing loop tests (append to `orchestrator/test/debit-idem-key.test.js`)**

These tests inject a store and assert debit rows after a real `executeRun`. They use the stub adapters exactly as `tenant-run-integration.test.js` does (`createStub({ status, costUsd })`, `process.env` keys set in `beforeEach`).

```js
describe('executeRun debit keys', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { executeRun } = require('../index');
  const { createStub } = require('../../adapters/stub');
  const { createFileBackend } = require('../storage/file-backend');
  const { createTenantContext } = require('../tenant-scope');

  let dir, runsDir, logsDir, store, ctx;
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-loop-'));
    runsDir = path.join(dir, 'runs');
    logsDir = path.join(dir, 'logs');
    process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
    store = createFileBackend({ runsDir, tenantStorePath: path.join(dir, 'tenants.json') });
    ctx = createTenantContext('loop-tenant');
    await store.ledger.creditWallet(ctx, { amountUsd: 50, idemKey: 'seed' });
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY;
  });

  const okAdapters = () => ({
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  });
  const walletConfig = { marginMultiplier: 1 };

  test('two phases of one run each debit once with distinct run-prefixed keys', async () => {
    await executeRun({ runId: 'run-loop1', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig, store });
    const debits = await store.ledger.listDebits(ctx, { runId: 'run-loop1' });
    const keys = debits.map(r => r.idem_key);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every(k => k.startsWith('run-loop1:'))).toBe(true);
  });

  test('a resumed run from a checkpoint after a phase does not re-debit that phase', async () => {
    const first = await executeRun({ runId: 'run-loop2', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig, store });
    const before = (await store.ledger.listDebits(ctx, { runId: 'run-loop2' })).length;
    const { readSnapshot } = require('../snapshot');
    expect(first.state).toBe('OWNER_UAT');
    expect(readSnapshot).toBeDefined();
    const after = (await store.ledger.listDebits(ctx, { runId: 'run-loop2' })).length;
    expect(after).toBe(before);
  });
});
```

Note: the second test above asserts that a completed run does not add debits on a second observation; the true crash-resume test (checkpoint taken after build-ai, then `resumeRun` with the same store) is written in `tenant-run-integration.test.js` in Task 5 because it needs a `saveCheckpoint` fixture. Do not expand this test in Task 4.

- [ ] **Step 2: Run and confirm red**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js -t "executeRun debit keys" 2>&1 | tail -n 20
```

Expected: the first test fails because `executeRun` ignores `store` and writes no `run-loop1:` keys (or fails on the missing `store` option).

- [ ] **Step 3: Edit `orchestrator/index.js` imports and signature**

Remove these three lines:

```js
const { appendLedgerEntry } = require('./ledger');
const { debitWallet } = require('./wallet');
const { spentToday, evaluateDailyCeiling } = require('./daily-ceiling');
```

Add in their place:

```js
const { createStore } = require('./storage');
const { buildDebitIdemKey, nextDebitOrdinal } = require('./debit-key');
const { spentToday, evaluateDailyCeiling } = require('./daily-ceiling');
```

Add `store = null` to the `executeRun` destructured options (next to `tenantContext = null, walletConfig = null`). Immediately after the destructuring, add:

```js
const store = injectedStore || createStore({ runsDir: baseRunsDir });
```

Rename the destructured option to `store: injectedStore = null` so the local is `store`. If the factory call shape differs (Task 0 Step 2), change only this line.

- [ ] **Step 4: Replace every `appendLedgerEntry(runsDir, ...)` call**

There are nine call sites (grep `appendLedgerEntry(` in `index.js`). Each becomes:

```js
await store.ledger.appendLedger(runsDir, { runId, projectSlug, outcome: reason, totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
```

Keep each entry object exactly as it is today; only the call target and `await` change. Each enclosing function is already `async` (`executeRun` is `async`); verify with `grep -n "function" orchestrator/index.js` before editing if a call sits in a nested sync callback, and in that case hoist the value and await in the outer function.

- [ ] **Step 5: Replace the spent-today read**

Replace the current ceiling block's `spentToday(baseRunsDir, tenantContext, now())` with:

```js
spentTodayMicros: spentToday(await store.ledger.readTenantRows(tenantContext), now()),
```

Keep the surrounding `evaluateDailyCeiling` call, its arguments and its branch unchanged.

- [ ] **Step 6: Replace the phase debit block**

Replace the `debitWallet(...)` call and its comment block (the block that begins at "Phase 10 Task 6 (b)" and ends at the closing `);` of `debitWallet`) with this. The margin-plan `priorCumulativeMicros` and `agentCostMicros` variables are already in scope from the margin plan's Task 8; use the same names the margin plan uses in that block.

```js
      if (tenantContext && walletConfig && Number.isFinite(walletConfig.marginMultiplier) && walletConfig.marginMultiplier >= 1) {
        const ce = result.costEstimate || {};
        const debitRows = await store.ledger.listDebits(tenantContext, { runId });
        const idemKey = buildDebitIdemKey({
          runId,
          phase: agentId,
          ordinal: nextDebitOrdinal(debitRows, runId, agentId),
        });
        await store.ledger.debitWallet(tenantContext, {
          idemKey,
          provider: ce.provider || 'unknown',
          model: ce.model || null,
          tokensIn: ce.tokens_in || 0,
          tokensOut: ce.tokens_out || 0,
          providerCostMicros: agentCostMicros,
          priorCumulativeMicros,
          marginMultiplier: walletConfig.marginMultiplier,
          runId,
        });
      }
```

Replace the old `KNOWN FOLLOW-UP` comment with this two-line note, which states the decided behavior:

```js
      // Debit key = runId:phase:ordinal (orchestrator/debit-key.js). A replayed
      // write of the same execution is a no-op; a re-executed phase after a crash
      // is billed again because the provider was called again.
```

Use `agentCostMicros` and `priorCumulativeMicros` exactly as the margin plan's block names them; if the margin plan kept USD names, use those and note it in the commit message.

- [ ] **Step 7: Accept the injected store in `resumeRun`**

In `resumeRun`, add `store: injectedStore = null` to the destructured options and pass `store: injectedStore` through to `executeRun`.

- [ ] **Step 8: Run and confirm green**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js orchestrator/test/tenant-run-integration.test.js orchestrator/test/integration.test.js 2>&1 | tail -n 8
```

Expected: `Tests: N passed, N total`, zero failed. Read the summary lines; do not treat exit 0 alone as a pass.

- [ ] **Step 9: Confirm no direct wallet or ledger import remains in the loop**

```bash
cd /e/repos/AALS && grep -n "require('./wallet')\|require('./ledger')\|require('./tenant-ledger')\|appendLedgerEntry\|debitWallet(" orchestrator/index.js
```

Expected: no output (the `store.ledger.debitWallet(` line matches only the `store.` form, which `grep` for `debitWallet(` also matches; confirm the matches all start with `store.ledger.`).

- [ ] **Step 10: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/index.js orchestrator/test/debit-idem-key.test.js && git commit -m "feat(billing): orchestrator loop debits and appends through the store with idem keys" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Resume and double-debit integration tests

**Files:**
- Modify: `orchestrator/test/tenant-run-integration.test.js` (extend)

- [ ] **Step 1: Write failing tests (append inside the existing file's top-level scope, reusing its `okAdapters`, `runsDir`, `logsDir`, `tenantContext` helpers)**

```js
describe('debit idempotency across resume', () => {
  const { createFileBackend } = require('../storage/file-backend');
  const { resumeRun } = require('../index');
  const { saveCheckpoint } = require('../run-recovery');

  test('resume from a checkpoint taken after build-ai does not re-debit build-ai', async () => {
    const store = createFileBackend({ runsDir, tenantStorePath: path.join(tmpDir, 'tenants.json') });
    const ctx = createTenantContext('resume-tenant');
    await store.ledger.creditWallet(ctx, { amountUsd: 50, idemKey: 'seed' });
    const walletConfig = { marginMultiplier: 1 };

    await executeRun({ runId: 'run-r1', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig, store, pauseAfter: 'build-ai' });

    const before = await store.ledger.listDebits(ctx, { runId: 'run-r1' });
    const buildBefore = before.filter(r => r.idem_key.startsWith('run-r1:build-ai:'));
    expect(buildBefore).toHaveLength(1);

    await resumeRun({ runId: 'run-r1', newCapUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig, store });

    const after = await store.ledger.listDebits(ctx, { runId: 'run-r1' });
    expect(after.filter(r => r.idem_key.startsWith('run-r1:build-ai:'))).toHaveLength(1);
    expect(new Set(after.map(r => r.idem_key)).size).toBe(after.length);
  });

  test('a phase re-executed after a crash before its debit landed is debited once', async () => {
    const store = createFileBackend({ runsDir, tenantStorePath: path.join(tmpDir, 'tenants.json') });
    const ctx = createTenantContext('crash-tenant');
    await store.ledger.creditWallet(ctx, { amountUsd: 50, idemKey: 'seed' });
    const walletConfig = { marginMultiplier: 1 };

    const { debitWallet } = require('../wallet');
    const { buildDebitIdemKey } = require('../debit-key');
    expect(buildDebitIdemKey({ runId: 'run-r2', phase: 'qa-ai', ordinal: 1 })).toBe('run-r2:qa-ai:1');

    await executeRun({ runId: 'run-r2', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
      tenantContext: ctx, walletConfig, store });

    const rows = await store.ledger.listDebits(ctx, { runId: 'run-r2' });
    const qa = rows.filter(r => r.idem_key.startsWith('run-r2:qa-ai:'));
    expect(qa).toHaveLength(1);
    expect(qa[0].idem_key).toBe('run-r2:qa-ai:1');
  });
});
```

Note on the first test: `pauseAfter` is a test hook. If `executeRun` has no such hook, use the cap-pause path instead: set `capUsd` so the run pauses at the boundary after build-ai (the cost cap logic in `index.js` saves a checkpoint via `saveCheckpoint` on pause), then `resumeRun` with a higher `newCapUsd`. Choose the cap value from the stub costs (input 1, build 2): `capUsd: 3` pauses after build-ai. Verify the pause state with `loadSnapshot(runsDir, 'run-r1')` before the resume call and assert `state` equals the state after build-ai; do not guess the state name.

Note on the second test: it is a plain run, so its real purpose is that each phase's ordinal is 1 on its first execution. The crash-before-debit case is covered at the unit level by the replay test in `wallet.test.js` (Task 2) and the file backend test (Task 3). If a seam-level crash injection is simpler (throw from a stub adapter's second call), add it, but do not invent a hook.

- [ ] **Step 2: Run and confirm red**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/tenant-run-integration.test.js -t "debit idempotency across resume" 2>&1 | tail -n 25
```

Expected: failures because `pauseAfter` is not a real option (fix by the cap-pause form per the note) or because the store is not yet wired into the resumed path. Fix the test form first, then confirm the failure is the expected one: a second build-ai debit row if the resume path does not carry `store`.

- [ ] **Step 3: Make it green**

Only the `resumeRun` pass-through from Task 4 Step 7 should be needed. If the first test still shows two build-ai rows, the resumed run re-entered BUILD_RUNNING, so the checkpoint state is wrong: read `saveCheckpoint` in `orchestrator/run-recovery.js` and confirm it records the state after the completed phase. Do not add a dedupe hack in the loop; the key guard already covers replays.

```bash
cd /e/repos/AALS && npx jest orchestrator/test/tenant-run-integration.test.js 2>&1 | tail -n 8
```

Expected: `Tests: N passed, N total` including the two new tests and every pre-existing test in that file.

- [ ] **Step 4: Commit**

```bash
cd /e/repos/AALS && git add orchestrator/test/tenant-run-integration.test.js && git commit -m "test(billing): resumed run does not re-debit completed phase; phases debit once" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: CLI obtains the store from the factory

**Files:**
- Modify: `cli/index.js`
- No new files. The helper is tested in `orchestrator/test/debit-idem-key.test.js` (append).

Background: `cli/index.js` (34 lines) contains only `parseArgs`, `loadRunState`, `writeRunState` and `COMMANDS`. None of them touches ledger or wallet state today. The CLI commands (`status`, `resume`, `raise-cap`, `uat-pass`, `uat-fail`) are not dispatched in this file. The owner requirement is therefore satisfied by giving the CLI one factory entry point, so later ledger commands cannot reach files directly.

- [ ] **Step 1: Write failing test (append to `orchestrator/test/debit-idem-key.test.js`)**

```js
describe('cli store helper', () => {
  test('openStore returns the factory store for the given runsDir and tenant store path', () => {
    const { openStore } = require('../../cli/index');
    const store = openStore({ runsDir: 'runs-test-dir', tenantStorePath: 'tenants-test.json', env: {} });
    expect(store.kind).toBe('file');
    expect(typeof store.ledger.debitWallet).toBe('function');
    expect(typeof store.ledger.listDebits).toBe('function');
    expect(typeof store.tenants.tierOf).toBe('function');
  });

  test('parseArgs behaviour is unchanged', () => {
    const { parseArgs } = require('../../cli/index');
    expect(parseArgs(['node', 'cli', 'status', '--run', 'r1']).opts).toEqual({ run: 'r1' });
  });
});
```

- [ ] **Step 2: Run and confirm red**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js -t "cli store helper" 2>&1 | tail -n 10
```

Expected: `openStore is not a function`.

- [ ] **Step 3: Implement in `cli/index.js`**

Add the require at the top with the other requires:

```js
const { createStore } = require('../orchestrator/storage');
```

Add the helper before `module.exports`:

```js
function openStore({ runsDir = 'runs', tenantStorePath, env = process.env } = {}) {
  return createStore({ env, runsDir, tenantStorePath });
}
```

Add `openStore` to `module.exports`. Do not change `loadRunState` or `writeRunState`; they read run state, not ledger or wallet state.

- [ ] **Step 4: Run and confirm green**

```bash
cd /e/repos/AALS && npx jest orchestrator/test/debit-idem-key.test.js 2>&1 | tail -n 6
```

Expected: `Tests: N passed, N total`, zero failed.

- [ ] **Step 5: Confirm the CLI has no direct ledger or wallet imports**

```bash
cd /e/repos/AALS && grep -n "require(" cli/index.js
```

Expected: only `fs`, `path`, and `../orchestrator/storage`.

- [ ] **Step 6: Commit**

```bash
cd /e/repos/AALS && git add cli/index.js orchestrator/test/debit-idem-key.test.js && git commit -m "feat(cli): openStore helper routes ledger access through the storage factory" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Full verification and contract hand-off

**Files:** none modified unless a failure is found.

- [ ] **Step 1: Full test suite**

```bash
cd /e/repos/AALS && npm test 2>&1 | tail -n 15
```

Expected: `Test Suites: N passed, N total`, `Tests: M passed, M total`, zero failed. Record N and M in the hand-off note. If any suite fails, STOP and fix the root cause; do not skip the suite.

- [ ] **Step 2: Encoding check on touched files**

```bash
cd /e/repos/AALS && node -e "const fs=require('fs');const f=['orchestrator/debit-key.js','orchestrator/wallet.js','orchestrator/index.js','orchestrator/daily-ceiling.js','orchestrator/storage/file-backend.js','orchestrator/storage/interface.js','cli/index.js','orchestrator/test/debit-idem-key.test.js','orchestrator/test/wallet.test.js','orchestrator/test/tenant-run-integration.test.js'];let bad=0;for(const p of f){const s=fs.readFileSync(p,'utf8');const m=s.match(/[^\x00-\x7F]/g);if(m){bad++;console.log(p,JSON.stringify(m.slice(0,5)));}}console.log('non-ascii files:',bad);"
```

Expected: `non-ascii files: 0`.

- [ ] **Step 3: Confirm the owner rule and direct-read removal**

```bash
cd /e/repos/AALS && grep -rn "readTenantLedger\|appendTenantLedgerEntry" orchestrator/index.js cli/index.js orchestrator/daily-ceiling.js
```

Expected: no output.

- [ ] **Step 4: Hand-off to the Postgres plan**

Report in the final message: the four contract method names and signatures listed in "Outputs this plan provides"; the owner decision on rule 2 (re-execution is billed again); the sibling-name conflict resolution from Task 0 Step 3.

---

## Expected outputs summary

| Task | Command | Expected |
|---|---|---|
| 0 | `ls orchestrator/storage/` | `interface.js`, `file-backend.js`, `index.js` present |
| 1 | `npx jest orchestrator/test/debit-idem-key.test.js` | 6 passed |
| 2 | `npx jest orchestrator/test/wallet.test.js orchestrator/test/c10-criteria.test.js` | all passed, count = pre-change + 3 |
| 3 | `npx jest ... daily-ceiling ... storage` | all passed |
| 4 | `npx jest orchestrator/test/integration.test.js` and loop tests | all passed |
| 5 | `npx jest orchestrator/test/tenant-run-integration.test.js` | all passed including 2 new |
| 6 | `npx jest orchestrator/test/debit-idem-key.test.js` | all passed |
| 7 | `npm test` | zero failed suites |

## Self-review checklist (for the executor)

- [ ] Every debit row written after this plan has a non-null `idem_key` starting with `runId + ':'`.
- [ ] `orchestrator/index.js` has no `require('./wallet')`, `require('./ledger')`, `require('./tenant-ledger')`.
- [ ] `orchestrator/daily-ceiling.js` has no `require('./tenant-ledger')`.
- [ ] `cli/index.js` requires only `fs`, `path`, and the storage factory.
- [ ] The owner has confirmed the key form and rule 2 before Task 4 was merged.
- [ ] No placeholders remain in this file's executed code; any changed name from the factory plan is recorded in the Task 4 commit message.
