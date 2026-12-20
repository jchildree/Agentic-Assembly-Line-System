# Run Debit Idempotency and Balance Guard Implementation Plan

> OVERRIDE (wave 5): billing e2e harness exists (orchestrator/test/helpers/billing-harness.js, stripe-signing.js, billing-e2e.test.js from E1) and wallet debits are already idempotent (D8, runId:phase:ordinal) with the pg overdraft check; the file backend has no overdraft check by design. Reuse E1's harness; run each case against file and postgres (TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/aals_test PG_SSL=disable). Where the plan says to change wallet behaviour that already exists, verify with tests and change nothing. Run-start fee: owner-confirmed default is NOT confirmed; keep the plan's 0.5 USD as a config default `AAL_RUN_START_FEE_USD` that can be set to 0, and note it.

> **For agentic workers:** Execute task by task. Steps use checkbox (`- [ ]`) syntax. Every task is TDD: write the failing test, run it and see it fail, implement, run it and see it pass, commit. Run all commands from `E:\repos\AALS` using Git Bash. ASCII only in every file you write. Use `--` only inside code, CLI flags, or SQL comments, never as prose punctuation.

**Goal:** Make the wallet debit path safe for a hosted launch. A debit that carries an idempotency key lands at most once (a retried debit returns the current balance and writes no second row). A debit that would push the balance below zero is rejected with a generic `insufficient balance` error, writes no row, and the HTTP layer answers `402` with a body that echoes no amounts. A run start debits the tenant wallet, so the `POST /runs` route has a real debit path that the billing e2e test can exercise.

**Architecture:** Three existing modules change, and nothing new is created in `orchestrator/`. `orchestrator/wallet.js` gains an `InsufficientBalanceError` class, an optional `idemKey` on `debitWallet`, and a balance guard that runs after the idempotency check and before the append. `orchestrator/api-router.js` maps that error code to `402` with a fixed body. `orchestrator/services.js` debits a configurable run-start fee inside `startRun` before the background executor is started. Tests extend `orchestrator/test/wallet.test.js`, `orchestrator/test/services.test.js`, `orchestrator/test/api-router.test.js`, and a new file `orchestrator/test/billing-e2e.test.js`. The debit contract below is the spec the Postgres backend must also honour.

**Tech Stack:** Node 20 (CommonJS, `'use strict'`), Jest 29 (`npx jest <path>`). No new npm dependencies.

**Branch:** `feat/ouroboros-console` or a child branch of it. Never commit to `main`.

---

## Reconciled decisions (read before executing)

The parent item was written against the source tree before this plan. Four points differ from the source. This plan resolves each one as stated here.

1. **There is no `services.createRun`.** The run-start function is `startRun(tenantContext, { prompt, capUsd })` at `orchestrator/services.js:103`. This plan wires the run-start debit into `startRun`.

2. **Idempotency cannot be keyed on `run_id` alone.** `orchestrator/index.js:246` calls `debitWallet` once per phase execution, and every one of those calls carries the same `runId`. If `run_id` alone were the dedupe key, every phase after the first would be silently uncharged. The dedupe key is therefore an explicit `idemKey` argument. Callers that pass no `idemKey` keep today's behaviour (no dedupe). The run-start debit passes `idemKey: 'run:' + runId`. The per-phase debit in `index.js` is NOT changed by this plan; its idempotency remains the documented follow-up at `orchestrator/index.js:240-245`.

3. **The Postgres uniqueness constraint is `UNIQUE (tenant_id, idem_key)`, not a constraint on `run_id`.** That is what `docs/superpowers/plans/ras-launch/s3-neon-data-billing/storage-interface-schema/neon-schema-migrations.md` defines for `ledger_entries`. A `run_id` unique index would reject legitimate per-phase debits (decision 2). The Postgres backend writes `idem_key = 'run:' + runId` for the run-start debit and relies on the unique index.

4. **Run-start fee amount is an owner decision.** This plan defaults it to `config.runStartFeeUsd = 0.5` (matches the existing `fleetDefaultRunCost` default) and applies `walletConfig.marginMultiplier` (default 1). The owner must confirm before launch, because per-phase debits also charge for the same run. Setting `runStartFeeUsd` to `0` disables the run-start debit entirely; in that case `startRun` writes no row.

## Seam contracts

### Inputs this plan needs

- **From the stripe-webhook-replay-harness plan:** nothing is imported from it. The billing e2e test in Task 4 is self-contained (it builds `createServices` and `createApiRouter` directly), so the shared harness is not required.
- **From the storage-interface-schema plan:** the Postgres unique index on `(tenant_id, idem_key)` for `ledger_entries` (decision 3). This plan creates no Postgres code. The file backend in `storage-interface-file-backend.md` must pass `idemKey` through its `debit` input; that is a hand-off in Task 5.
- **Existing code on the branch:** `orchestrator/wallet.js` (`creditWallet`, `balanceOf`, `hasSufficientBalance`, `round2`), `orchestrator/tenant-ledger.js` (`readTenantLedger`), `orchestrator/tenant-scope.js` (`createTenantContext`), `orchestrator/services.js`, `orchestrator/api-router.js`.

### Outputs this plan provides

**Debit contract (the spec the Postgres backend must honour):**

```
debitWallet(baseRunsDir | store, tenantContext, {
  provider, model, tokensIn, tokensOut,
  providerCostUsd,            // finite number >= 0
  runId,                      // optional, stored on the row for attribution
  idemKey,                    // optional string 1..255 chars; when present, dedupes
}, marginMultiplier)          // finite number >= 1
  -> balanceUsd (number, rounded to cents)
```

Behaviour the backend must reproduce:

1. Validation errors throw `Error` (unchanged).
2. If `idemKey` is present and a debit row with that `idem_key` already exists for the tenant, return the current balance. Write nothing. This check runs BEFORE the balance guard, so a replay after the balance was drained still succeeds.
3. Otherwise, if `balance < markedUpPriceUsd` (both rounded to cents), throw `InsufficientBalanceError` (`code === 'insufficient_balance'`, message `'insufficient balance'`). Write nothing.
4. Otherwise append one debit row and return the new balance.
5. Steps 2 to 4 must run in one transaction on Postgres (`SELECT ... FOR UPDATE` on the tenant, or a serializable transaction plus unique-index insert). The file backend cannot give that guarantee; the race is accepted there and documented.

**HTTP contract:** a service call that throws `code === 'insufficient_balance'` returns `{ status: 402, body: { error: 'insufficient balance' } }` exactly. No amounts, balances, or a `detail` field.

## Files touched

Modified:
- `orchestrator/wallet.js`
- `orchestrator/api-router.js`
- `orchestrator/services.js`
- `orchestrator/test/wallet.test.js`
- `orchestrator/test/api-router.test.js`
- `orchestrator/test/services.test.js`

Created:
- `orchestrator/test/billing-e2e.test.js`

Read-only checks (may need a one-line exclusion if they trip; see Task 3 step 4):
- `orchestrator/reconcile.js` (line 18 filters debit rows by `typeof row.provider === 'string'`)
- `orchestrator/daily-ceiling.js` (line 31 sums today's debits)

---

## Task 0: Preflight

**Files:** none modified.

- [ ] **Step 1: Confirm branch is not main**

Run:
```bash
cd E:/repos/AALS && git rev-parse --abbrev-ref HEAD
```
Expected: a branch name other than `main`. If the output is `main`, run `git checkout -b feat/run-debit-guard` before any edit.

- [ ] **Step 2: Baseline the affected suites**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/wallet.test.js orchestrator/test/services.test.js orchestrator/test/api-router.test.js 2>&1 | tail -n 15
```
Expected: `Tests: N passed, N total` with zero failed. Record N as the baseline. If anything fails before any edit, stop and report the failing names; do not continue on a red baseline.

- [ ] **Step 3: Read the router's authenticate and catch shape**

Read `orchestrator/api-router.js` lines 20 to 62. Confirm two things and record them in the execution log:
- `authenticate(headers)` is called inside the `try` at line 41 and its return value is the `tenantContext` passed to services.
- The outer `catch` for service dispatch (the block returning `{ status: 500, body: { error: 'internal', detail: err.message } }`, around lines 59-60) is the one Task 2 edits.

- [ ] **Step 4: Read the services test fixtures for startRun**

Read `orchestrator/test/services.test.js` and find every test that calls `startRun`. Note each tenant it uses. Task 3 must credit those tenants before the fee is charged.

---

## Task 1: Add InsufficientBalanceError and the idempotent, guarded debit

**Files:**
- Modify: `orchestrator/wallet.js`
- Test: `orchestrator/test/wallet.test.js`

- [ ] **Step 1: Write the failing tests**

Edit `orchestrator/test/wallet.test.js`. Change the import block (lines 6-12) to:

```js
const {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
  InsufficientBalanceError,
} = require('../wallet');
```

Append this new `describe` block at the end of the file:

```js
describe('debitWallet idempotency and balance guard', () => {
  const ctx = () => createTenantContext('acme');
  const debit = (c, cost, extra = {}) =>
    debitWallet(
      baseRunsDir,
      c,
      { provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: cost, ...extra },
      1.0
    );

  test('same idemKey debited twice reduces the balance once and writes one row', () => {
    const c = ctx();
    creditWallet(baseRunsDir, c, { amountUsd: 10, idemKey: 'evt_1' });
    debit(c, 2, { runId: 'r1', idemKey: 'run:r1' });
    const second = debit(c, 2, { runId: 'r1', idemKey: 'run:r1' });
    expect(second).toBe(8);
    expect(balanceOf(baseRunsDir, c)).toBe(8);
    const debits = readTenantLedger(baseRunsDir, c).filter(r => r.kind === 'debit');
    expect(debits).toHaveLength(1);
    expect(debits[0].idem_key).toBe('run:r1');
  });

  test('debits without idemKey are not deduped, even with the same runId (per-phase debits)', () => {
    const c = ctx();
    creditWallet(baseRunsDir, c, { amountUsd: 10, idemKey: 'evt_1' });
    debit(c, 1, { runId: 'r1' });
    debit(c, 1, { runId: 'r1' });
    expect(balanceOf(baseRunsDir, c)).toBe(8);
  });

  test('over-balance debit throws InsufficientBalanceError and writes no row', () => {
    const c = ctx();
    creditWallet(baseRunsDir, c, { amountUsd: 5, idemKey: 'evt_1' });
    let caught = null;
    try {
      debit(c, 6, { runId: 'r2', idemKey: 'run:r2' });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(InsufficientBalanceError);
    expect(caught.code).toBe('insufficient_balance');
    expect(caught.message).toBe('insufficient balance');
    expect(balanceOf(baseRunsDir, c)).toBe(5);
    expect(readTenantLedger(baseRunsDir, c).filter(r => r.kind === 'debit')).toHaveLength(0);
  });

  test('a debit exactly equal to the balance is allowed and leaves zero', () => {
    const c = ctx();
    creditWallet(baseRunsDir, c, { amountUsd: 5, idemKey: 'evt_1' });
    expect(debit(c, 5)).toBe(0);
  });

  test('replay of a debit still returns the balance after the balance was drained', () => {
    const c = ctx();
    creditWallet(baseRunsDir, c, { amountUsd: 5, idemKey: 'evt_1' });
    debit(c, 5, { idemKey: 'run:r3' });
    expect(debit(c, 5, { idemKey: 'run:r3' })).toBe(0);
    expect(balanceOf(baseRunsDir, c)).toBe(0);
  });

  test('an empty or over-long idemKey is rejected', () => {
    const c = ctx();
    creditWallet(baseRunsDir, c, { amountUsd: 5, idemKey: 'evt_1' });
    expect(() => debit(c, 1, { idemKey: '' })).toThrow('idemKey');
    expect(() => debit(c, 1, { idemKey: 'x'.repeat(256) })).toThrow('idemKey');
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/wallet.test.js -t "idempotency and balance guard" 2>&1 | tail -n 40
```
Expected: the new tests FAIL. `InsufficientBalanceError` is `undefined`, and the first test shows a balance of 6 instead of 8.

- [ ] **Step 3: Implement the guard and idempotency in wallet.js**

Edit `orchestrator/wallet.js`. Add this block directly after the `const { round2, isFiniteNumber } = require('./money-math');` line:

```js
class InsufficientBalanceError extends Error {
  constructor() {
    super('insufficient balance');
    this.name = 'InsufficientBalanceError';
    this.code = 'insufficient_balance';
  }
}
```

Replace the entire `debitWallet` function (from `function debitWallet(` through its closing brace, before `function balanceOf`) with:

```js
function debitWallet(
  baseRunsDir,
  tenantContext,
  { provider, model, tokensIn, tokensOut, providerCostUsd, runId, idemKey } = {},
  marginMultiplier
) {
  if (!isFiniteNumber(providerCostUsd) || providerCostUsd < 0) {
    throw new Error('providerCostUsd must be a finite number >= 0');
  }
  if (!isFiniteNumber(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
  }
  const hasIdemKey = idemKey !== undefined && idemKey !== null;
  if (hasIdemKey && (typeof idemKey !== 'string' || idemKey.length === 0 || idemKey.length > 255)) {
    throw new Error('idemKey must be a non-empty string of at most 255 characters');
  }

  const markedUpPriceUsd = round2(providerCostUsd * marginMultiplier);

  // Checked before the balance guard so a replayed debit still succeeds after
  // the original debit drained the balance.
  if (hasIdemKey) {
    const rows = readTenantLedger(baseRunsDir, tenantContext);
    if (rows.some(row => row && row.kind === 'debit' && row.idem_key === idemKey)) {
      return balanceOf(baseRunsDir, tenantContext);
    }
  }

  if (balanceOf(baseRunsDir, tenantContext) < markedUpPriceUsd) {
    throw new InsufficientBalanceError();
  }

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_usd: round2(providerCostUsd),
    marked_up_price_usd: markedUpPriceUsd,
    run_id: runId || null,
    idem_key: hasIdemKey ? idemKey : null,
  });

  return balanceOf(baseRunsDir, tenantContext);
}
```

Replace the `module.exports` block at the bottom of the file with:

```js
module.exports = {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
  InsufficientBalanceError,
};
```

The `row.kind === 'debit'` check keeps a credit and a debit that share a key from colliding.

- [ ] **Step 4: Run the wallet suite and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/wallet.test.js 2>&1 | tail -n 15
```
Expected: the baseline count plus 6 new tests, zero failures. If an existing debit test (lines 39-165) fails, read the failing assertion. A test that depends on overdraft (balance going negative) must be fixed to credit the tenant first, and the change must be reported in the commit message. Do not weaken the guard.

- [ ] **Step 5: Commit**

Run:
```bash
cd E:/repos/AALS && git add orchestrator/wallet.js orchestrator/test/wallet.test.js && git commit -m "feat(wallet): idempotent debit by idemKey and insufficient-balance guard" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Map InsufficientBalanceError to a generic 402 in the API router

**Files:**
- Modify: `orchestrator/api-router.js`
- Test: `orchestrator/test/api-router.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `orchestrator/test/api-router.test.js`. Use the file's existing names for the tenant context and the services stub. The tests below assume a tenant constant `TENANT` and a router built with `createApiRouter({ authenticate, services })`, which is the signature in `api-router.js`. If the file's constants differ, keep the assertions identical and adapt only the names.

```js
test('an insufficient_balance service error answers 402 with a generic body', async () => {
  const err = Object.assign(new Error('insufficient balance'), { code: 'insufficient_balance' });
  const services = {
    getWallet: jest.fn(), startRun: jest.fn(async () => { throw err; }),
    getRun: jest.fn(), resumeRun: jest.fn(), listRuns: jest.fn(), createTopUp: jest.fn(),
  };
  const handle = createApiRouter({ authenticate: () => TENANT, services });
  const out = await handle({ method: 'POST', path: '/runs', headers: {}, body: { prompt: 'build X', capUsd: 5 } });
  expect(out.status).toBe(402);
  expect(JSON.stringify(out.body)).toBe('{"error":"insufficient balance"}');
});

test('other service errors still answer 500', async () => {
  const services = {
    getWallet: jest.fn(), startRun: jest.fn(async () => { throw new Error('boom'); }),
    getRun: jest.fn(), resumeRun: jest.fn(), listRuns: jest.fn(), createTopUp: jest.fn(),
  };
  const handle = createApiRouter({ authenticate: () => TENANT, services });
  const out = await handle({ method: 'POST', path: '/runs', headers: {}, body: { prompt: 'x' } });
  expect(out.status).toBe(500);
});
```

- [ ] **Step 2: Run and confirm the 402 test fails**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/api-router.test.js 2>&1 | tail -n 30
```
Expected: the 402 test FAILS with status 500. The 500 test passes.

- [ ] **Step 3: Add the mapping**

Read `orchestrator/api-router.js` lines 35 to 62. In the service-dispatch `catch (err)` block that returns `{ status: 500, body: { error: 'internal', detail: err.message } }`, insert this branch directly above that `return`:

```js
    if (err && err.code === 'insufficient_balance') {
      return { status: 402, body: { error: 'insufficient balance' } };
    }
```

Do NOT touch the `authenticate` catch (the one returning 401). Do not change the 500 body in this task; the `detail` leak is a security-plan item (ADR-0002 section 2, generic error bodies) and is out of scope here.

- [ ] **Step 4: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/api-router.test.js 2>&1 | tail -n 10
```
Expected: all tests pass, including both new ones.

- [ ] **Step 5: Commit**

Run:
```bash
cd E:/repos/AALS && git add orchestrator/api-router.js orchestrator/test/api-router.test.js && git commit -m "feat(api): map insufficient_balance to generic 402" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Debit the run-start fee inside services.startRun

**Files:**
- Modify: `orchestrator/services.js`
- Test: `orchestrator/test/services.test.js`

- [ ] **Step 1: Write the failing tests**

Add to the imports at the top of `orchestrator/test/services.test.js` if they are not already present:

```js
const { balanceOf, creditWallet } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');
```

Append a new `describe` block to the file. It uses the file's existing `tmpRunsDir` helper, and its `createServices` and `createTenantContext` imports:

```js
describe('startRun run-start debit', () => {
  const TEN = createTenantContext('acme');
  let n = 0;
  const make = (extra = {}) => {
    const runsDir = tmpRunsDir();
    const runExecutor = jest.fn(async () => ({}));
    const services = createServices({
      runsDir,
      config: { runStartFeeUsd: 1.0, ...extra },
      runExecutor,
      idGen: () => 'run-' + (++n),
    });
    return { runsDir, runExecutor, services };
  };

  test('starting a run debits the fee once under idemKey run:<runId>', () => {
    const { runsDir, services, runExecutor } = make();
    creditWallet(runsDir, TEN, { amountUsd: 10, idemKey: 'evt_1' });
    const out = services.startRun(TEN, { prompt: 'p', capUsd: 5 });
    expect(balanceOf(runsDir, TEN)).toBe(9);
    const rows = readTenantLedger(runsDir, TEN).filter(r => r.kind === 'debit' && r.idem_key === 'run:' + out.runId);
    expect(rows).toHaveLength(1);
    expect(runExecutor).toHaveBeenCalledTimes(1);
  });

  test('insufficient balance throws before the executor starts and writes no row', () => {
    const { runsDir, services, runExecutor } = make();
    creditWallet(runsDir, TEN, { amountUsd: 0.5, idemKey: 'evt_1' });
    let caught = null;
    try { services.startRun(TEN, { prompt: 'p', capUsd: 5 }); } catch (e) { caught = e; }
    expect(caught && caught.code).toBe('insufficient_balance');
    expect(balanceOf(runsDir, TEN)).toBe(0.5);
    expect(readTenantLedger(runsDir, TEN).filter(r => r.kind === 'debit')).toHaveLength(0);
    expect(runExecutor).not.toHaveBeenCalled();
  });

  test('runStartFeeUsd of 0 writes no debit row', () => {
    const { runsDir, services } = make({ runStartFeeUsd: 0 });
    creditWallet(runsDir, TEN, { amountUsd: 10, idemKey: 'evt_1' });
    services.startRun(TEN, { prompt: 'p', capUsd: 5 });
    expect(balanceOf(runsDir, TEN)).toBe(10);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/services.test.js -t "run-start debit" 2>&1 | tail -n 30
```
Expected: the first and second new tests FAIL (balance stays 10, no throw). The third passes trivially.

- [ ] **Step 3: Implement the debit in services.js**

Edit `orchestrator/services.js`.

Change line 11 from `const { balanceOf } = require('./wallet');` to:

```js
const { balanceOf, debitWallet } = require('./wallet');
```

Inside `createServices`, directly after the line `const stripeTestPaymentMethod = config.stripeTestPaymentMethod || 'pm_card_visa';`, add:

```js
  const runStartFeeUsd = Number.isFinite(config.runStartFeeUsd) ? config.runStartFeeUsd : 0.5;
  const runStartMargin = config.walletConfig && Number.isFinite(config.walletConfig.marginMultiplier)
    && config.walletConfig.marginMultiplier >= 1
    ? config.walletConfig.marginMultiplier
    : 1;
```

Replace the existing `startRun` function (from `function startRun(tenantContext, { prompt, capUsd } = {}) {` through its closing brace) with:

```js
  function startRun(tenantContext, { prompt, capUsd } = {}) {
    if (typeof runExecutor !== 'function') {
      throw new Error('runExecutor is required to start a run');
    }
    const runId = idGen();
    if (runStartFeeUsd > 0) {
      debitWallet(
        runsDir,
        tenantContext,
        {
          provider: 'run-start',
          model: null,
          tokensIn: 0,
          tokensOut: 0,
          providerCostUsd: runStartFeeUsd,
          runId,
          idemKey: 'run:' + runId,
        },
        runStartMargin
      );
    }
    const cap = Number.isFinite(capUsd) ? capUsd : defaultCapUsd;
    Promise.resolve()
      .then(() => runExecutor({
        runId,
        capUsd: cap,
        adapters,
        runsDir,
        tenantContext,
        walletConfig: config.walletConfig || null,
        prompt,
      }))
      .catch(err => { console.error('[AAL] run ' + runId + ' failed: ' + err.message); });
    return { runId, capUsd: cap, state: 'INPUT_RUNNING' };
  }
```

`debitWallet` throws before the executor is scheduled, so an unaffordable start never spawns work.

- [ ] **Step 4: Check reconcile and daily-ceiling against the new provider name**

Read `orchestrator/reconcile.js` around line 18 and `orchestrator/daily-ceiling.js` around line 31.

- If `reconcile.js` would report a `provider: 'run-start'` row as an unknown provider discrepancy, add `if (row.provider === 'run-start') continue;` in that loop, and add a one-line test to the existing reconcile test file asserting the row is skipped. Add both files to the Task 3 commit.
- If `daily-ceiling.js` sums all debits, leave it unchanged. The fee should count toward the daily ceiling.

Record the decision in the execution log either way.

- [ ] **Step 5: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/services.test.js 2>&1 | tail -n 30
```
Expected: all tests pass. Existing `startRun` tests will fail if their tenant has no credit. For each such test, add `creditWallet(runsDir, <tenant>, { amountUsd: 10, idemKey: 'seed' });` immediately before its `startRun` call, using the tenant the test already uses. Do not set `runStartFeeUsd: 0` in those tests, because that hides the new behaviour.

Then run the broader set:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/services.test.js orchestrator/test/reconcile 2>&1 | tail -n 10
```
Expected: zero failures.

- [ ] **Step 6: Commit**

Run:
```bash
cd E:/repos/AALS && git add orchestrator/services.js orchestrator/test/services.test.js && git commit -m "feat(services): debit run-start fee under idemKey before starting a run" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```
Add `orchestrator/reconcile.js` and its test to the `git add` line if Step 4 changed them.

---

## Task 4: Billing e2e test (cases 2 and 3)

**Files:**
- Create: `orchestrator/test/billing-e2e.test.js`

- [ ] **Step 1: Write the test file**

Create `orchestrator/test/billing-e2e.test.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createServices } = require('../services');
const { createApiRouter } = require('../api-router');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet, debitWallet, balanceOf } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');

const TENANT = createTenantContext('acme');

let runsDir;
let services;
let handle;
let executor;
let counter;

beforeEach(() => {
  runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-e2e-'));
  counter = 0;
  executor = jest.fn(async () => ({}));
  services = createServices({
    runsDir,
    config: { runStartFeeUsd: 1.0 },
    runExecutor: executor,
    idGen: () => 'run-' + (++counter),
  });
  handle = createApiRouter({ authenticate: () => TENANT, services });
});

afterEach(() => {
  fs.rmSync(runsDir, { recursive: true, force: true });
});

const debitRows = () => readTenantLedger(runsDir, TENANT).filter(r => r.kind === 'debit');

describe('billing e2e: run debit idempotency and balance guard', () => {
  test('case 2: the same run debited twice leaves the balance reduced once', () => {
    creditWallet(runsDir, TENANT, { amountUsd: 10, idemKey: 'evt_seed' });
    const opts = {
      provider: 'p', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 2,
      runId: 'run-replay', idemKey: 'run:run-replay',
    };
    debitWallet(runsDir, TENANT, opts, 1.0);
    const replayed = debitWallet(runsDir, TENANT, opts, 1.0);
    expect(replayed).toBe(8);
    expect(balanceOf(runsDir, TENANT)).toBe(8);
    expect(debitRows().filter(r => r.run_id === 'run-replay')).toHaveLength(1);
  });

  test('case 3: an over-balance debit returns a generic error and leaves balanceOf unchanged', async () => {
    creditWallet(runsDir, TENANT, { amountUsd: 0.5, idemKey: 'evt_seed' });
    const out = await handle({
      method: 'POST',
      path: '/runs',
      headers: { authorization: 'Bearer test' },
      body: { prompt: 'build X', capUsd: 5 },
    });
    expect(out.status).toBe(402);
    expect(JSON.stringify(out.body)).toBe('{"error":"insufficient balance"}');
    expect(balanceOf(runsDir, TENANT)).toBe(0.5);
    expect(debitRows()).toHaveLength(0);
    expect(executor).not.toHaveBeenCalled();
  });

  test('wired route: a funded POST /runs debits the start fee once and starts the executor', async () => {
    creditWallet(runsDir, TENANT, { amountUsd: 10, idemKey: 'evt_seed' });
    const out = await handle({
      method: 'POST',
      path: '/runs',
      headers: { authorization: 'Bearer test' },
      body: { prompt: 'build X', capUsd: 5 },
    });
    expect(out.status).toBe(200);
    expect(out.body.runId).toBe('run-1');
    expect(balanceOf(runsDir, TENANT)).toBe(9);
    const rows = debitRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].idem_key).toBe('run:run-1');
    expect(executor).toHaveBeenCalledTimes(1);
  });
});
```

Case 3 depends on the Task 2 router mapping. Case 2 and the wired-route test exercise the wallet and services directly and do not depend on Task 2.

- [ ] **Step 2: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/billing-e2e.test.js 2>&1 | tail -n 25
```
Expected: `Tests: 3 passed, 3 total`. If the wired-route test reports a `runId` other than `run-1`, confirm the `idGen` closure is the one built in `beforeEach`. Do not change the expected value to match a wrong result.

- [ ] **Step 3: Commit**

Run:
```bash
cd E:/repos/AALS && git add orchestrator/test/billing-e2e.test.js && git commit -m "test(billing): e2e idempotent debit and over-balance 402" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Full suite verification and hand-offs

**Files:** none modified.

- [ ] **Step 1: Run the full Jest suite**

Run:
```bash
cd E:/repos/AALS && npm test 2>&1 | tail -n 40
```
Expected: `Test Suites: ... passed` and `Tests: ... passed` with zero failed. Read the summary lines; do not rely on the exit code alone. If a suite this plan did not touch fails, check whether it also fails at the commit before Task 1 (create a worktree with `git worktree add ../aals-baseline <sha-before-task-1>` and run the same suite there). Report pre-existing failures; do not fix them in this plan.

- [ ] **Step 2: Confirm the new behaviours by name**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/billing-e2e.test.js orchestrator/test/wallet.test.js orchestrator/test/services.test.js orchestrator/test/api-router.test.js --verbose 2>&1 | grep -E "idempot|guard|402|run-start|insufficient|wired|case" | head -n 40
```
Expected: a passing line for each new test name.

- [ ] **Step 3: Check encoding of changed files**

Run:
```bash
cd E:/repos/AALS && git diff --name-only HEAD~4 | xargs -I{} grep -n -P "[^\x00-\x7F]" {} ; echo "exit=$?"
```
Expected: no matching lines and `exit=1`. If a non-ASCII byte is found, replace it with an ASCII equivalent and amend only if the commit is unpushed.

- [ ] **Step 4: Record hand-offs in the execution log**

These are not implemented here. Record each one so the owning plan picks it up:

- **Storage-interface file backend** (`storage-interface-file-backend.md`): its `ledger.debit` input must accept `idemKey` and pass it to `debitWallet`.
- **Postgres backend** (`pg-pool-wallet-ledger.md`): implement the debit contract from this plan's Outputs section. The guard and the idempotent insert run in one transaction. The unique index is `(tenant_id, idem_key)`. Re-export `InsufficientBalanceError` (or an equivalent with `code === 'insufficient_balance'`) so the router mapping keeps working.
- **Per-phase debit** (`orchestrator/index.js:240-245`): still uncharged on resume and loopback re-runs. Owned by the parent Phase 10 follow-up. The new guard means an over-balance phase debit now throws inside the executor. The `.catch` in `startRun` logs it, no row is written, and the run is NOT moved to ABORTED. Routing this into the cost-cap ABORTED path is a follow-up.
- **Owner decision**: `runStartFeeUsd` (default 0.5) and whether it stacks with per-phase debits. Record the answer in ADR-0002 before launch.
- **Security plan** (ADR-0002 section 2): the router's 500 body still echoes `err.message` as `detail`. Not changed here.

---

## Rollback

Each task is one commit. To undo, revert the commits in reverse order, Task 4 back to Task 1. Reverting Task 3 alone stops the run-start debit. Reverting Task 1 restores overdraft behaviour.

## Expected end state

- `debitWallet` with an `idemKey` is idempotent, guarded by balance, and writes no row on rejection.
- `POST /runs` answers `402 {"error":"insufficient balance"}` for an unaffordable start and debits the fee once for an affordable one.
- `orchestrator/test/billing-e2e.test.js` passes 3 of 3; the wallet, services, and api-router suites are green; `npm test` shows zero failures attributable to this plan.
