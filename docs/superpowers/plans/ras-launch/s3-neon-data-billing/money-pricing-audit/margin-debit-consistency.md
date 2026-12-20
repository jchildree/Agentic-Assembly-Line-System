# Margin and Debit Consistency Implementation Plan

> SEAM OVERRIDE (owner decision, wave 1 -> 2): the money module is `orchestrator/money-math.js`, NOT `orchestrator/money-micros.js`. Exports: `MICROS_PER_USD`, `isMicros`, `toMicros`, `fromMicros` (returns decimal STRING), `mulMicros`, `applyMargin(micros, multiplier)` (multiplier >= 1, Math.round semantics, already shipped and tested). Do not create `money-micros.js`; replace paths accordingly. Margin is a MULTIPLIER (1.5), per owner.

> **For agentic workers:** Execute task-by-task with TDD. Steps use checkbox (`- [ ]`) syntax. Run every command from the repo root `E:\repos\AALS` (Git Bash or pwsh). Commit after each task.

**Goal:** Move run cost accumulation, cap comparisons, predictive/daily ceilings, economics guards, reconciliation, top-up validation and the wallet debit onto integer micro-dollars, so that the marked-up amount debited to a tenant wallet is computed by `applyMargin` on the same integer that `CostTracker.report()` and the economics guards read.

**Architecture:** One integer domain (micros = USD x 1,000,000) defined by the sibling plan `money-micros-and-pricing` in `orchestrator/money-micros.js`. `CostTracker` accumulates micros. The per-phase debit is the margin *delta* over the run's cumulative cost: `applyMargin(prior + cost) - applyMargin(prior)`. Summed over a run this telescopes to `applyMargin(total) - applyMargin(start)`, so per-phase rounding cannot drift from the margin applied to the run total. Floats survive only at the boundaries: pricing input (`costUsd`), Stripe cents, owner-entered USD config (`capUsd`, `dailyCeilingUsd`, `costCap`, invoices, top-up amounts), and display views (`report().total_usd`, `lanes`).

**Tech Stack:** Node.js (CommonJS, `'use strict'`), Jest 29.7.0, existing `orchestrator/tenant-ledger.js` flat-file ledger (Postgres move is a sibling plan).

---

## Scope Check

Decomposition decision: ONE leaf plan. The change touches about ten source files and about eight test files, but every source edit is a small, mechanical unit-conversion of an existing 20-70 line module, and all of them share one seam (the micro integer). Splitting would force the debit, cap and ceiling changes into separate plans that cannot each be tested without the others. Estimated execution size: about 90-100k tokens.

## Seam Contracts

### Inputs required from sibling plan `money-micros-and-pricing` (must exist before Task 1)

`orchestrator/money-micros.js` must export exactly these names, with this behaviour:

| Export | Contract |
|---|---|
| `MICROS_PER_USD` | `1000000` |
| `toMicros(usd)` | `Math.round(usd * 1000000)`. Throws unless `usd` is a finite number. Returns a safe integer. |
| `fromMicros(micros)` | `micros / 1000000`. Display and telemetry only. |
| `isMicros(n)` | `Number.isSafeInteger(n) && n >= 0` |
| `applyMargin(micros, multiplier)` | `Math.round(micros * multiplier)`. Requires `isMicros(micros)` and a finite `multiplier >= 1`. Must satisfy `applyMargin(0, k) === 0` and be monotone non-decreasing in `micros`. Telescoping in this plan depends on both properties. |

Task 0 verifies this contract and STOPS if it is missing. Do not implement the sibling module in this plan.

### Outputs this plan provides

- `CostTracker`: `add()` returns integer micros; `addRaw(agentId, micros)` takes micros; new `totalMicros()`; `report()` adds `total_micros`, `cap_micros`, `lanes_micros`, `cacheSavingsMicros` and keeps the USD view fields `total_usd`, `cap_usd`, `lanes`, `cacheSavingsUsd` (derived, display only).
- `economics.js`: `subPriceFloorMicros`, `meetsSubPriceFloor(subPriceMicros, args)`, `includedQuotaGuardHolds({subPriceMicros, includedRuns, maxRunCostMicros, infraPerUserMicros})`. The old USD-named functions are removed. No production caller exists outside tests (verified).
- `wallet.js`: `creditWallet(base, tenant, {amountMicros, stripeRef, idemKey})`; `debitWallet(base, tenant, {provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros, runId}, marginMultiplier)`; `balanceOf` and `hasSufficientBalance(base, tenant, requiredMicros)` in micros.
- New `orchestrator/ledger-micros.js`: `amountMicrosOf(row)`, `providerCostMicrosOf(row)`, `markedUpMicrosOf(row)`. Each reads the `*_micros` field, falls back to the legacy `*_usd` float for rows written before this change.
- Tenant ledger debit row shape (flat file now, Postgres later): `kind:'debit'`, `provider_cost_micros` (int), `cumulative_cost_micros` (int), `marked_up_price_micros` (int), `provider`, `model`, `tokens_in`, `tokens_out`, `run_id`, `timestamp`. Credit row: `kind:'credit'`, `amount_micros` (int), `stripe_ref`, `idem_key`. The Neon/Postgres child plan must map these to BIGINT columns with the same names.
- `cap-guard.js`, `daily-ceiling.js`, `reconcile.js`, `min-topup.js`: micro-denominated inputs and outputs (listed per task).

### Explicitly out of scope

- `app/src/viewmodel/dashboard.js` and `app/src/api/mockBackend.js` each have a private `round2`. DECISION: leave both untouched. They are display-only. The server route that serializes a balance or report (owned by the s3 billing child plans) converts with `fromMicros` at the boundary. This plan does not edit `app/`.
- Pricing rates, `config/pricing.js`, and the per-1K vs per-1M audit (sibling plan).
- Per-phase-execution debit idempotency on loopback or resume re-runs (the existing KNOWN FOLLOW-UP in `orchestrator/index.js`, owned by the parent Phase 10 plan). This plan only ensures a resumed run does not re-charge pre-abort spend (Task 8).

## Files

**Created**
- `orchestrator/ledger-micros.js`
- `orchestrator/test/margin-debit-consistency.test.js`

**Modified (source)**
- `orchestrator/cost-tracker.js`
- `orchestrator/economics.js`
- `orchestrator/wallet.js`
- `orchestrator/cap-guard.js`
- `orchestrator/daily-ceiling.js`
- `orchestrator/reconcile.js`
- `orchestrator/min-topup.js`
- `orchestrator/index.js`
- `orchestrator/stripe-webhook.js`
- `orchestrator/trial-credit.js`

**Modified (tests)**
- `orchestrator/test/cost-tracker.test.js`
- `orchestrator/test/economics.test.js` (full rewrite, Task 2)
- `orchestrator/test/wallet.test.js`
- `orchestrator/test/cap-guard.test.js`
- `orchestrator/test/daily-ceiling.test.js`
- `orchestrator/test/reconcile.test.js`
- `orchestrator/test/min-topup.test.js`
- `orchestrator/test/c10-criteria.test.js` (only if it fails after Tasks 4-6)

**Read-only verification (must stay green, edit only if they break on a renamed API)**
- `orchestrator/test/runs-estimator.test.js`, `orchestrator/test/stripe-webhook.test.js`, `orchestrator/test/owner-uat-resume.test.js`, `orchestrator/test/integration.test.js`, `orchestrator/test/tenant-ledger.test.js`

---

## Task 0: Precondition and Baseline

**Files:** none modified.

- [ ] **Step 1: Confirm the sibling micro module exists with the contract**

Run:
```bash
cd E:/repos/AALS && test -f orchestrator/money-micros.js && node -e "const m=require('./orchestrator/money-micros');console.log(['toMicros','fromMicros','applyMargin','isMicros','MICROS_PER_USD'].map(k=>k+':'+typeof m[k]).join(' '));console.log(m.toMicros(0.1), m.applyMargin(1000000,1.5), m.applyMargin(0,2), m.isMicros(-1), m.isMicros(1.5))"
```
Expected output:
```
toMicros:function fromMicros:function applyMargin:function isMicros:function MICROS_PER_USD:number
100000 1500000 0 false false
```
If `test -f` fails or any name is missing, STOP. Report to the coordinator that `money-micros-and-pricing` must land first. Do not continue.

- [ ] **Step 2: Record a green baseline**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/cost-tracker.test.js orchestrator/test/economics.test.js orchestrator/test/wallet.test.js orchestrator/test/cap-guard.test.js orchestrator/test/daily-ceiling.test.js orchestrator/test/reconcile.test.js orchestrator/test/min-topup.test.js orchestrator/test/c10-criteria.test.js 2>&1 | tail -n 15
```
Expected: `Test Suites: 8 passed, 8 total` and `Tests: ... passed` with no failures. If anything is already red, STOP and report which test; do not start the migration on a red baseline.

- [ ] **Step 3: Confirm the caller inventory has not drifted**

Run:
```bash
cd E:/repos/AALS && grep -rn "addRaw\|agentCostUsd\|creditWallet\|debitWallet\|evaluateCapBoundary\|evaluateDailyCeiling\|spentToday\|reconcileByProvider\|validateTopUp\|subPriceFloor\|meetsSubPriceFloor\|includedQuotaGuardHolds" --include=*.js orchestrator cli scripts server 2>/dev/null | grep -v "/test/" | cut -c1-180
```
Expected: the same production call sites listed in this plan (`index.js`, `stripe-webhook.js`, `trial-credit.js`, `wallet.js`, `cost-tracker.js`, `economics.js`, `cap-guard.js`, `daily-ceiling.js`, `reconcile.js`, `min-topup.js`). If a new production caller appears, add it to Task 9 before editing.

No commit for Task 0.

---

## Task 1: CostTracker accumulates micros

**Files:**
- Modify: `orchestrator/cost-tracker.js` (full rewrite below)
- Modify: `orchestrator/test/cost-tracker.test.js`

- [ ] **Step 1: Update the addRaw expectation (red)**

In `orchestrator/test/cost-tracker.test.js`, change the pre-abort test (around line 55-58) so the argument is micros:

Old:
```js
t.addRaw('_preabort', 5.75);
```
New:
```js
t.addRaw('_preabort', 5750000);
```
Keep the `toBeCloseTo(5.75)` assertions; `report()` still returns the USD view. Then add these tests at the end of the file, before the final `});` if the file uses a wrapping `describe`, otherwise at file end:

```js
test('add() returns integer micros and report exposes micro totals', () => {
  const { CostTracker: CT } = require('../cost-tracker');
  const t = new CT(5);
  const micros = t.addRaw('lane-a', 1234567) || null;
  expect(micros).toBeNull();
  expect(t.totalMicros()).toBe(1234567);
  const r = t.report();
  expect(r.total_micros).toBe(1234567);
  expect(r.cap_micros).toBe(5000000);
  expect(r.lanes_micros['lane-a']).toBe(1234567);
  expect(r.total_usd).toBeCloseTo(1.234567, 6);
});

test('overCap compares integer micros with >= at the exact boundary', () => {
  const { CostTracker: CT } = require('../cost-tracker');
  const at = new CT(0.001);
  at.addRaw('a', 1000);
  expect(at.overCap()).toBe(true);
  const below = new CT(0.001);
  below.addRaw('a', 999);
  expect(below.overCap()).toBe(false);
});

test('addRaw rejects non-integer or negative micros', () => {
  const { CostTracker: CT } = require('../cost-tracker');
  const t = new CT(5);
  expect(() => t.addRaw('a', 1.5)).toThrow();
  expect(() => t.addRaw('a', -1)).toThrow();
});
```
Note: the first test above contains a stray assertion on `addRaw` return; `addRaw` returns `undefined`, so `|| null` yields `null`. Keep it: it documents that `addRaw` returns nothing.

- [ ] **Step 2: Run and confirm red**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/cost-tracker.test.js 2>&1 | tail -n 30
```
Expected: FAIL on `totalMicros is not a function` and/or the `addRaw` float-rejection test.

- [ ] **Step 3: Rewrite cost-tracker.js**

Replace the whole file `orchestrator/cost-tracker.js` with:

```js
'use strict';

const { costUsd, pricingFor } = require('../config/pricing');
const { toMicros, fromMicros, isMicros } = require('./money-micros');

class CostTracker {
  constructor(capUsd) {
    this._capMicros = (capUsd != null) ? toMicros(capUsd) : Infinity;
    this._totalMicros = 0;
    this._lanes = {};
    this._cacheSavingsMicros = 0;
  }

  add(agentId, estimate) {
    const { provider, tokens_in = 0, tokens_out = 0, tokens_cache_write = 0, tokens_cache_read = 0, image_usd = 0 } = estimate || {};
    const usd = (provider && (tokens_in || tokens_out || tokens_cache_write || tokens_cache_read || image_usd))
      ? costUsd(provider, estimate)
      : 0;
    const micros = toMicros(usd);
    this._totalMicros += micros;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + micros;

    if (provider && tokens_cache_read) {
      const { perMIn, cacheReadMultiplier = 1 } = pricingFor(provider);
      const fullPriceUsd = (tokens_cache_read / 1_000_000) * perMIn;
      const actualUsd = fullPriceUsd * cacheReadMultiplier;
      this._cacheSavingsMicros += toMicros(fullPriceUsd) - toMicros(actualUsd);
    }

    return micros;
  }

  addRaw(agentId, micros) {
    const amount = micros || 0;
    if (!isMicros(amount)) {
      throw new Error('addRaw amount must be a non-negative safe integer (micros)');
    }
    this._totalMicros += amount;
    this._lanes[agentId] = (this._lanes[agentId] || 0) + amount;
  }

  totalMicros() { return this._totalMicros; }

  overCap() { return this._totalMicros >= this._capMicros; }

  report() {
    const lanesMicros = { ...this._lanes };
    const lanes = {};
    for (const k of Object.keys(lanesMicros)) lanes[k] = fromMicros(lanesMicros[k]);
    return {
      total_micros: this._totalMicros,
      cap_micros: this._capMicros,
      lanes_micros: lanesMicros,
      cacheSavingsMicros: this._cacheSavingsMicros,
      total_usd: fromMicros(this._totalMicros),
      cap_usd: Number.isFinite(this._capMicros) ? fromMicros(this._capMicros) : Infinity,
      lanes,
      cacheSavingsUsd: fromMicros(this._cacheSavingsMicros),
    };
  }
}

module.exports = { CostTracker };
```

Also in `cost-tracker.test.js`, the test at line ~44 `expect(usd).toBeCloseTo(0.003)` now receives micros from `add()`. Change it to `expect(usd).toBe(3000)` (0.003 USD = 3000 micros). Grep the file for every `usd` returned by `add(` and convert the expectation with `x * 1000000` rounded. Keep `report().total_usd` / `lanes[...]` USD assertions unchanged (they remain valid through the derived view).

- [ ] **Step 4: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/cost-tracker.test.js 2>&1 | tail -n 15
```
Expected: `Tests: N passed, N total`, zero failed.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/cost-tracker.js orchestrator/test/cost-tracker.test.js && git commit -m "feat(billing): CostTracker accumulates integer micros" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Economics guards in micros

**Files:**
- Modify: `orchestrator/economics.js` (full rewrite)
- Modify: `orchestrator/test/economics.test.js` (full rewrite)

- [ ] **Step 1: Write the new test file (red)**

Replace `orchestrator/test/economics.test.js` with:

```js
'use strict';

const {
  subPriceFloorMicros,
  meetsSubPriceFloor,
  includedQuotaGuardHolds,
} = require('../economics');

describe('subPriceFloorMicros', () => {
  test('exact boundary returns the integer micro floor', () => {
    expect(subPriceFloorMicros({ monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0.5 })).toBe(80000000);
  });

  test('rounds up to the next micro, never down', () => {
    expect(subPriceFloorMicros({ monthlyInfraTotalMicros: 1000000, activeUsers: 3, targetMargin: 1 })).toBe(333334);
  });

  test('throws on invalid inputs', () => {
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: 4000000000, activeUsers: 0, targetMargin: 0.5 })).toThrow();
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0 })).toThrow();
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: -1, activeUsers: 100, targetMargin: 0.5 })).toThrow();
    expect(() => subPriceFloorMicros({ monthlyInfraTotalMicros: 1.5, activeUsers: 100, targetMargin: 0.5 })).toThrow();
  });
});

describe('meetsSubPriceFloor', () => {
  const args = { monthlyInfraTotalMicros: 4000000000, activeUsers: 100, targetMargin: 0.5 };

  test('compares integer micros against the integer floor', () => {
    expect(meetsSubPriceFloor(80000000, args)).toBe(true);
    expect(meetsSubPriceFloor(80000001, args)).toBe(true);
    expect(meetsSubPriceFloor(79999999, args)).toBe(false);
  });

  test('rejects non-integer sub prices', () => {
    expect(() => meetsSubPriceFloor(80.5, args)).toThrow();
    expect(() => meetsSubPriceFloor(-1, args)).toThrow();
  });
});

describe('includedQuotaGuardHolds', () => {
  test('holds when residual is strictly positive', () => {
    expect(includedQuotaGuardHolds({
      subPriceMicros: 100000000, includedRuns: 10, maxRunCostMicros: 5000000, infraPerUserMicros: 20000000,
    })).toBe(true);
  });

  test('break-even (residual 0) does not hold', () => {
    expect(includedQuotaGuardHolds({
      subPriceMicros: 70000000, includedRuns: 10, maxRunCostMicros: 5000000, infraPerUserMicros: 20000000,
    })).toBe(false);
  });

  test('throws on non-integer or negative inputs', () => {
    expect(() => includedQuotaGuardHolds({ subPriceMicros: 1.5, includedRuns: 1, maxRunCostMicros: 1, infraPerUserMicros: 0 })).toThrow();
    expect(() => includedQuotaGuardHolds({ subPriceMicros: 1, includedRuns: -1, maxRunCostMicros: 1, infraPerUserMicros: 0 })).toThrow();
    expect(() => includedQuotaGuardHolds({ subPriceMicros: 1, includedRuns: 1, maxRunCostMicros: 1, infraPerUserMicros: -1 })).toThrow();
  });
});

describe('guard verdicts agree on micro integers', () => {
  test('strict residual > 0 equals subPrice >= infra + 1 micro for every integer grid point', () => {
    for (let F = 0; F <= 4; F++) {
      for (let P = Math.max(0, F - 1); P <= F + 2; P++) {
        const strict = includedQuotaGuardHolds({ subPriceMicros: P, includedRuns: 0, maxRunCostMicros: 0, infraPerUserMicros: F });
        const floor = meetsSubPriceFloor(P, { monthlyInfraTotalMicros: F + 1, activeUsers: 1, targetMargin: 1 });
        expect(floor).toBe(strict);
      }
    }
  });
});
```

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/economics.test.js 2>&1 | tail -n 12
```
Expected: FAIL (`subPriceFloorMicros is not a function`).

- [ ] **Step 2: Rewrite economics.js**

Replace `orchestrator/economics.js` with:

```js
'use strict';

// ADR-022 economic invariants in the integer micro-dollar domain. Pure functions
// over injected integers; no config, no clock. Money inputs are integer micros
// (orchestrator/money-micros.js). activeUsers is a count; targetMargin is a
// positive fraction.

const { isMicros } = require('./money-micros');

// Float noise in (infra / users) / margin must not push an exact boundary up a micro.
function ceilMicros(x) {
  return Math.ceil(Number(x.toFixed(6)));
}

function subPriceFloorMicros({ monthlyInfraTotalMicros, activeUsers, targetMargin } = {}) {
  if (!isMicros(monthlyInfraTotalMicros)) {
    throw new Error('monthlyInfraTotalMicros must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(activeUsers) || activeUsers <= 0) {
    throw new Error('activeUsers must be a positive safe integer');
  }
  if (typeof targetMargin !== 'number' || !Number.isFinite(targetMargin) || targetMargin <= 0) {
    throw new Error('targetMargin must be a finite number > 0');
  }
  return ceilMicros((monthlyInfraTotalMicros / activeUsers) / targetMargin);
}

function meetsSubPriceFloor(subPriceMicros, floorArgs) {
  if (!isMicros(subPriceMicros)) {
    throw new Error('subPriceMicros must be a non-negative safe integer');
  }
  return subPriceMicros >= subPriceFloorMicros(floorArgs);
}

// Worst case: every included run hits the max cap. Strict > 0: break-even is not a positive margin.
function includedQuotaGuardHolds({ subPriceMicros, includedRuns, maxRunCostMicros, infraPerUserMicros } = {}) {
  if (!isMicros(subPriceMicros)) throw new Error('subPriceMicros must be a non-negative safe integer');
  if (!Number.isSafeInteger(includedRuns) || includedRuns < 0) throw new Error('includedRuns must be a non-negative safe integer');
  if (!isMicros(maxRunCostMicros)) throw new Error('maxRunCostMicros must be a non-negative safe integer');
  if (!isMicros(infraPerUserMicros)) throw new Error('infraPerUserMicros must be a non-negative safe integer');
  const quota = includedRuns * maxRunCostMicros;
  if (!Number.isSafeInteger(quota)) throw new Error('included quota overflows safe integer micros');
  return subPriceMicros - quota - infraPerUserMicros > 0;
}

module.exports = { subPriceFloorMicros, meetsSubPriceFloor, includedQuotaGuardHolds };
```

- [ ] **Step 3: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/economics.test.js 2>&1 | tail -n 12
```
Expected: `Tests: 9 passed, 9 total` (3 + 2 + 3 + 1), zero failed.

- [ ] **Step 4: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/economics.js orchestrator/test/economics.test.js && git commit -m "feat(billing): economics guards take integer micros" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Ledger row readers (ledger-micros.js)

**Files:**
- Create: `orchestrator/ledger-micros.js`
- Create: `orchestrator/test/ledger-micros.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/ledger-micros.test.js`:

```js
'use strict';

const { amountMicrosOf, providerCostMicrosOf, markedUpMicrosOf } = require('../ledger-micros');

describe('ledger row readers', () => {
  test('prefer the micro field', () => {
    expect(amountMicrosOf({ kind: 'credit', amount_micros: 5000000, amount_usd: 9 })).toBe(5000000);
    expect(providerCostMicrosOf({ kind: 'debit', provider_cost_micros: 75000, provider_cost_usd: 1 })).toBe(75000);
    expect(markedUpMicrosOf({ kind: 'debit', marked_up_price_micros: 120000 })).toBe(120000);
  });

  test('fall back to legacy USD floats converted with toMicros', () => {
    expect(amountMicrosOf({ kind: 'credit', amount_usd: 5 })).toBe(5000000);
    expect(providerCostMicrosOf({ kind: 'debit', provider_cost_usd: 0.075 })).toBe(75000);
    expect(markedUpMicrosOf({ kind: 'debit', marked_up_price_usd: 0.1125 })).toBe(112500);
  });

  test('missing fields read as zero', () => {
    expect(markedUpMicrosOf({ kind: 'debit' })).toBe(0);
  });
});
```

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/ledger-micros.test.js 2>&1 | tail -n 8
```
Expected: FAIL (`Cannot find module '../ledger-micros'`).

- [ ] **Step 2: Create the module**

Create `orchestrator/ledger-micros.js`:

```js
'use strict';

// Read-side helpers for tenant ledger rows. Rows written before the micro-dollar
// migration carry *_usd floats; rows written after carry *_micros integers.

const { toMicros } = require('./money-micros');

function microsField(row, microsKey, usdKey) {
  if (row[microsKey] !== undefined) return row[microsKey];
  if (row[usdKey] !== undefined) return toMicros(Number(row[usdKey]) || 0);
  return 0;
}

const amountMicrosOf = row => microsField(row, 'amount_micros', 'amount_usd');
const providerCostMicrosOf = row => microsField(row, 'provider_cost_micros', 'provider_cost_usd');
const markedUpMicrosOf = row => microsField(row, 'marked_up_price_micros', 'marked_up_price_usd');

module.exports = { amountMicrosOf, providerCostMicrosOf, markedUpMicrosOf };
```

- [ ] **Step 3: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/ledger-micros.test.js 2>&1 | tail -n 8
```
Expected: `Tests: 3 passed, 3 total`.

- [ ] **Step 4: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/ledger-micros.js orchestrator/test/ledger-micros.test.js && git commit -m "feat(billing): ledger row readers with legacy USD fallback" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Wallet in micros (credit, telescoping debit, balance)

**Files:**
- Modify: `orchestrator/wallet.js` (full rewrite)
- Modify: `orchestrator/test/wallet.test.js`

- [ ] **Step 1: Update wallet.test.js (red)**

Open `orchestrator/test/wallet.test.js` and apply these mechanical rewrites everywhere in the file:

1. Credit calls: `amountUsd: X` becomes `amountMicros: toMicros(X)`. Add `const { toMicros, applyMargin } = require('../money-micros');` at the top.
2. Debit calls: `{ provider, model, tokensIn, tokensOut, providerCostUsd, runId }, m` becomes `{ provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros: 0, runId }, m`, with `providerCostMicros: toMicros(providerCostUsd)`.
3. Balance and ledger assertions: a USD expectation `toBeCloseTo(v)` becomes `toBe(toMicros(v))`. Ledger field names change: `amount_usd` becomes `amount_micros`, `provider_cost_usd` becomes `provider_cost_micros`, `marked_up_price_usd` becomes `marked_up_price_micros`, with integer values.
4. Expected debited amount for margin m on cost c: `applyMargin(toMicros(c), m)` (not `round2(c*m)`).
5. Validation tests: `amountUsd` throw cases become `amountMicros` cases with `1.5` (non-integer) and `0` (non-positive) expecting a throw.

Then append this block at the end of the file:

```js
describe('telescoping debit', () => {
  test('two debits with prior cumulative sum to applyMargin of the total', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-telescope-'));
    try {
      const tenant = createTenantContext('tenant-tel');
      const m = 1.37;
      debitWallet(dir, tenant, { provider: 'anthropic', model: 'x', tokensIn: 1, tokensOut: 1, providerCostMicros: 75000, priorCumulativeMicros: 0, runId: 'r' }, m);
      debitWallet(dir, tenant, { provider: 'anthropic', model: 'x', tokensIn: 1, tokensOut: 1, providerCostMicros: 3000, priorCumulativeMicros: 75000, runId: 'r' }, m);
      const debits = readTenantLedger(dir, tenant).filter(r => r.kind === 'debit');
      const sum = debits.reduce((a, r) => a + r.marked_up_price_micros, 0);
      expect(sum).toBe(applyMargin(78000, m));
      expect(debits[1].cumulative_cost_micros).toBe(78000);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('rejects non-integer providerCostMicros and margin below 1', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-guard-'));
    try {
      const tenant = createTenantContext('tenant-guard');
      expect(() => debitWallet(dir, tenant, { providerCostMicros: 1.5, priorCumulativeMicros: 0 }, 1.5)).toThrow();
      expect(() => debitWallet(dir, tenant, { providerCostMicros: 1, priorCumulativeMicros: 0 }, 0.9)).toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
```

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/wallet.test.js 2>&1 | tail -n 20
```
Expected: FAIL (`amountMicros must be...` or wrong ledger fields).

- [ ] **Step 2: Rewrite wallet.js**

Replace `orchestrator/wallet.js` with:

```js
'use strict';

// ADR-022 Metered Reseller Billing and Wallet Architecture.
// Per-tenant prepaid wallet backed by the unified append-only tenant ledger.
// Balance is DERIVED by folding credit/debit rows. Money is integer micro-dollars
// (orchestrator/money-micros.js). A debit is the margin delta over the run's
// cumulative provider cost, so summed debits telescope to applyMargin(total).

const { appendTenantLedgerEntry, readTenantLedger } = require('./tenant-ledger');
const { isMicros, applyMargin } = require('./money-micros');
const { amountMicrosOf, markedUpMicrosOf } = require('./ledger-micros');

function creditWallet(baseRunsDir, tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
  if (!isMicros(amountMicros) || amountMicros <= 0) {
    throw new Error('amountMicros must be a positive safe integer');
  }
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }

  // IDEMPOTENT: a credit with this idem_key already landed -- do not double credit (ADR-022).
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  if (rows.some(row => row && row.idem_key === idemKey)) {
    return balanceOf(baseRunsDir, tenantContext);
  }

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'credit',
    amount_micros: amountMicros,
    stripe_ref: stripeRef || null,
    idem_key: idemKey,
  });

  return balanceOf(baseRunsDir, tenantContext);
}

function debitWallet(
  baseRunsDir,
  tenantContext,
  { provider, model, tokensIn, tokensOut, providerCostMicros, priorCumulativeMicros, runId } = {},
  marginMultiplier
) {
  if (!isMicros(providerCostMicros)) {
    throw new Error('providerCostMicros must be a non-negative safe integer');
  }
  if (!isMicros(priorCumulativeMicros)) {
    throw new Error('priorCumulativeMicros must be a non-negative safe integer');
  }
  if (typeof marginMultiplier !== 'number' || !Number.isFinite(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
  }

  const cumulativeMicros = priorCumulativeMicros + providerCostMicros;
  const markedUpPriceMicros = applyMargin(cumulativeMicros, marginMultiplier)
    - applyMargin(priorCumulativeMicros, marginMultiplier);

  appendTenantLedgerEntry(baseRunsDir, tenantContext, {
    kind: 'debit',
    provider,
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    provider_cost_micros: providerCostMicros,
    cumulative_cost_micros: cumulativeMicros,
    marked_up_price_micros: markedUpPriceMicros,
    run_id: runId || null,
  });

  return balanceOf(baseRunsDir, tenantContext);
}

function balanceOf(baseRunsDir, tenantContext) {
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  let total = 0;
  for (const row of rows) {
    if (!row) continue;
    if (row.kind === 'credit') {
      total += amountMicrosOf(row);
    } else if (row.kind === 'debit') {
      total -= markedUpMicrosOf(row);
    }
  }
  return total;
}

function hasSufficientBalance(baseRunsDir, tenantContext, requiredMicros) {
  if (!isMicros(requiredMicros)) {
    throw new Error('requiredMicros must be a non-negative safe integer');
  }
  return balanceOf(baseRunsDir, tenantContext) >= requiredMicros;
}

module.exports = {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
};
```

- [ ] **Step 3: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/wallet.test.js 2>&1 | tail -n 20
```
Expected: all wallet tests pass, `0 failed`. Also run the ledger reader suite:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/tenant-ledger.test.js orchestrator/test/ledger-micros.test.js 2>&1 | tail -n 6
```
Expected: both suites pass. If `tenant-ledger.js` validates a closed field list, extend it to accept the `*_micros` fields (grep `amount_usd` in `orchestrator/tenant-ledger.js` first) and note the change in the commit.

- [ ] **Step 4: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/wallet.js orchestrator/test/wallet.test.js && git commit -m "feat(billing): wallet credits and debits in integer micros" -m "Debit is the margin delta over cumulative provider cost so summed debits telescope to applyMargin of the run total." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Cap guard and daily ceiling in micros

**Files:**
- Modify: `orchestrator/cap-guard.js` (full rewrite)
- Modify: `orchestrator/daily-ceiling.js` (full rewrite)
- Modify: `orchestrator/test/cap-guard.test.js`
- Modify: `orchestrator/test/daily-ceiling.test.js`

- [ ] **Step 1: Convert the two test files (red)**

In `orchestrator/test/cap-guard.test.js`, rename every USD argument and output: `capUsd` becomes `capMicros`, `spentSoFarUsd` becomes `spentSoFarMicros`, `nextPhaseEstimateUsd` becomes `nextPhaseEstimateMicros`, `fleetDefaultUsd` becomes `fleetDefaultMicros`, output `projectedUsd` / `remainingUsd` / `shortfallUsd` / `capUsd` become `projectedMicros` / `remainingMicros` / `shortfallMicros` / `capMicros`. Each numeric literal `x` in USD becomes `x * 1000000` as an integer literal (write the integer). Float-rounding assertions (`toBeCloseTo`) become `toBe`. Add one test:

```js
test('projected == cap proceeds, one micro over pauses', () => {
  expect(evaluateCapBoundary({ capMicros: 5000000, spentSoFarMicros: 4000000, nextPhaseEstimateMicros: 1000000 }).proceed).toBe(true);
  expect(evaluateCapBoundary({ capMicros: 5000000, spentSoFarMicros: 4000000, nextPhaseEstimateMicros: 1000001 }).proceed).toBe(false);
});

test('non-integer micro inputs throw', () => {
  expect(() => evaluateCapBoundary({ capMicros: 5000000.5, spentSoFarMicros: 0, nextPhaseEstimateMicros: 0 })).toThrow();
});
```

In `orchestrator/test/daily-ceiling.test.js`, apply the same renames: `dailyCeilingUsd` becomes `dailyCeilingMicros`, `spentTodayUsd` becomes `spentTodayMicros`, `prospectiveUsd` becomes `prospectiveMicros`, outputs `ceilingUsd` etc. become `*Micros`. For `spentToday` tests, ledger debit rows use `marked_up_price_micros`; add one legacy row `{ kind:'debit', timestamp:'<today>T00:00:00Z', marked_up_price_usd: 0.5 }` and expect it to count as `500000`.

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/cap-guard.test.js orchestrator/test/daily-ceiling.test.js 2>&1 | tail -n 15
```
Expected: FAIL (renamed exports or field names not yet implemented).

- [ ] **Step 2: Rewrite cap-guard.js**

Replace `orchestrator/cap-guard.js` with:

```js
'use strict';

// ADR-022 Cost-Cap Guard. Pure decision logic in integer micro-dollars. A run pauses
// at a phase boundary (never mid-phase) when spent + next phase estimate would exceed
// the cap. projected == cap proceeds.

const { isMicros } = require('./money-micros');

function phaseCostEstimate(samplesMicros, fleetDefaultMicros) {
  if (!isMicros(fleetDefaultMicros)) {
    throw new Error('fleetDefaultMicros must be a non-negative safe integer');
  }

  const valid = Array.isArray(samplesMicros) ? samplesMicros.filter(s => isMicros(s)) : [];
  if (valid.length === 0) return fleetDefaultMicros;

  let total = 0;
  for (const s of valid) total += s;
  return Math.round(total / valid.length);
}

function evaluateCapBoundary({ capMicros, spentSoFarMicros, nextPhaseEstimateMicros } = {}) {
  if (!isMicros(capMicros) || capMicros <= 0) {
    throw new Error('capMicros must be a positive safe integer');
  }
  if (!isMicros(spentSoFarMicros)) {
    throw new Error('spentSoFarMicros must be a non-negative safe integer');
  }
  if (!isMicros(nextPhaseEstimateMicros)) {
    throw new Error('nextPhaseEstimateMicros must be a non-negative safe integer');
  }

  const projected = spentSoFarMicros + nextPhaseEstimateMicros;
  const proceed = projected <= capMicros;

  return {
    proceed,
    projectedMicros: projected,
    capMicros,
    remainingMicros: capMicros - spentSoFarMicros,
    shortfallMicros: proceed ? 0 : projected - capMicros,
    reason: proceed ? 'within_cap' : 'cap_would_exceed',
  };
}

module.exports = { phaseCostEstimate, evaluateCapBoundary };
```

- [ ] **Step 3: Rewrite daily-ceiling.js**

Replace `orchestrator/daily-ceiling.js` with:

```js
'use strict';

// ADR-022/ADR-023 Per-Tenant Daily Spend Ceiling. The THIRD independent spend ceiling.
// spentToday() sums a tenant's marked-up debits for the current UTC day in integer
// micros; evaluateDailyCeiling() is a pure decision. Time is injected (nowIso).

const { readTenantLedger } = require('./tenant-ledger');
const { isMicros } = require('./money-micros');
const { markedUpMicrosOf } = require('./ledger-micros');

function utcDay(iso) {
  return iso.slice(0, 10);
}

function spentToday(baseRunsDir, tenantContext, nowIso) {
  if (typeof nowIso !== 'string' || nowIso.length === 0) {
    throw new Error('nowIso is required (non-empty ISO 8601 string)');
  }

  const today = utcDay(nowIso);
  const rows = readTenantLedger(baseRunsDir, tenantContext);

  let total = 0;
  for (const row of rows) {
    if (!row || row.kind !== 'debit') continue;
    if (typeof row.timestamp !== 'string') continue;
    if (utcDay(row.timestamp) !== today) continue;
    total += markedUpMicrosOf(row);
  }
  return total;
}

function evaluateDailyCeiling({ dailyCeilingMicros, spentTodayMicros, prospectiveMicros } = {}) {
  if (!isMicros(dailyCeilingMicros) || dailyCeilingMicros <= 0) {
    throw new Error('dailyCeilingMicros must be a positive safe integer');
  }
  if (!isMicros(spentTodayMicros)) {
    throw new Error('spentTodayMicros must be a non-negative safe integer');
  }
  if (!isMicros(prospectiveMicros)) {
    throw new Error('prospectiveMicros must be a non-negative safe integer');
  }

  const projected = spentTodayMicros + prospectiveMicros;
  const proceed = projected <= dailyCeilingMicros;

  return {
    proceed,
    projectedMicros: projected,
    ceilingMicros: dailyCeilingMicros,
    remainingMicros: dailyCeilingMicros - spentTodayMicros,
    shortfallMicros: proceed ? 0 : projected - dailyCeilingMicros,
  };
}

module.exports = { spentToday, evaluateDailyCeiling };
```

Note on `evaluateDailyCeiling`: the caller MUST pass `prospectiveMicros` already marked up with `applyMargin` (Task 9). Spent is marked-up; comparing a raw cost against it would under-count the projection.

- [ ] **Step 4: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/cap-guard.test.js orchestrator/test/daily-ceiling.test.js 2>&1 | tail -n 15
```
Expected: both suites pass, `0 failed`.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/cap-guard.js orchestrator/daily-ceiling.js orchestrator/test/cap-guard.test.js orchestrator/test/daily-ceiling.test.js && git commit -m "feat(billing): cap guard and daily ceiling in integer micros" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Reconcile and min top-up in micros

**Files:**
- Modify: `orchestrator/reconcile.js` (full rewrite)
- Modify: `orchestrator/min-topup.js` (full rewrite)
- Modify: `orchestrator/test/reconcile.test.js`
- Modify: `orchestrator/test/min-topup.test.js`
- Verify (edit only if red): `orchestrator/test/c10-criteria.test.js`

- [ ] **Step 1: Update tests (red)**

In `orchestrator/test/reconcile.test.js`: keep the invoice map in USD (owner input), keep `toleranceUsd` option, and change the asserted fields to add `ledgerMicros`, `invoiceMicros`, `deltaMicros`. Keep `reconciled` assertions. Add:

```js
test('ledger sum is exact integer micros across many debits', () => {
  const rows = Array.from({ length: 10 }, () => ({ kind: 'debit', provider: 'anthropic', provider_cost_micros: 100000 }));
  const [r] = reconcileByProvider(rows, { anthropic: 1 });
  expect(r.ledgerMicros).toBe(1000000);
  expect(r.deltaMicros).toBe(0);
  expect(r.reconciled).toBe(true);
});
```

In `orchestrator/test/min-topup.test.js`: inputs stay USD (Stripe-boundary owner value). Expected results gain `amountMicros`, e.g. `validateTopUp({ amountUsd: 5, minTopUpUsd: 10 })` returns `{ ok: false, reason: 'below minimum top-up of $10', amountMicros: 5000000 }`. Keep the existing `ok` and `reason` assertions.

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/reconcile.test.js orchestrator/test/min-topup.test.js 2>&1 | tail -n 15
```
Expected: FAIL (`ledgerMicros` undefined).

- [ ] **Step 2: Rewrite reconcile.js**

Replace `orchestrator/reconcile.js` with:

```js
'use strict';

// ADR-022 fleet-wide cost reconciliation (criterion C10-07). Sums each provider's
// metered provider cost (integer micros) and compares it to the provider invoice.
// Invoices are owner-entered USD at this boundary and are converted once here.

const { toMicros, fromMicros } = require('./money-micros');
const { providerCostMicrosOf } = require('./ledger-micros');

function reconcileByProvider(ledgerRows, providerInvoicesUsd = {}, { toleranceUsd = 0.01 } = {}) {
  if (!Array.isArray(ledgerRows)) {
    throw new Error('ledgerRows must be an array');
  }

  const ledgerByProvider = new Map();
  for (const row of ledgerRows) {
    if (!row || row.kind !== 'debit' || typeof row.provider !== 'string') continue;
    const prev = ledgerByProvider.get(row.provider) || 0;
    ledgerByProvider.set(row.provider, prev + providerCostMicrosOf(row));
  }

  const providers = new Set([
    ...ledgerByProvider.keys(),
    ...Object.keys(providerInvoicesUsd),
  ]);

  const toleranceMicros = toMicros(toleranceUsd);
  const out = [];
  for (const provider of providers) {
    const ledgerMicros = ledgerByProvider.get(provider) || 0;
    const invoiceMicros = toMicros(Number(providerInvoicesUsd[provider]) || 0);
    const deltaMicros = ledgerMicros - invoiceMicros;
    out.push({
      provider,
      ledgerMicros,
      invoiceMicros,
      deltaMicros,
      ledgerTotal: fromMicros(ledgerMicros),
      invoiceTotal: fromMicros(invoiceMicros),
      delta: fromMicros(deltaMicros),
      reconciled: Math.abs(deltaMicros) <= toleranceMicros,
    });
  }
  return out;
}

module.exports = { reconcileByProvider };
```

- [ ] **Step 3: Rewrite min-topup.js**

Replace `orchestrator/min-topup.js` with:

```js
'use strict';

// ADR-022/Q14 minimum top-up gate. Pure validator applied BEFORE the Stripe
// createTopUp call. Inputs are owner/customer USD at this boundary; the comparison
// and the returned amount are integer micros.

const { isFiniteNumber } = require('./money-math');
const { toMicros } = require('./money-micros');

function validateTopUp({ amountUsd, minTopUpUsd } = {}) {
  if (!isFiniteNumber(amountUsd) || amountUsd <= 0) {
    throw new Error('amountUsd must be a finite number > 0');
  }
  if (!isFiniteNumber(minTopUpUsd) || minTopUpUsd <= 0) {
    throw new Error('minTopUpUsd must be a finite number > 0');
  }
  const amountMicros = toMicros(amountUsd);
  const minMicros = toMicros(minTopUpUsd);
  if (amountMicros < minMicros) {
    return { ok: false, reason: 'below minimum top-up of $' + minTopUpUsd, amountMicros };
  }
  return { ok: true, amountMicros };
}

module.exports = { validateTopUp };
```

- [ ] **Step 4: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/reconcile.test.js orchestrator/test/min-topup.test.js orchestrator/test/c10-criteria.test.js 2>&1 | tail -n 20
```
Expected: all three suites pass. If `c10-criteria.test.js` fails, the only permitted change is renaming the call-site argument names used in that file (`capUsd` to `capMicros` etc. for `evaluateCapBoundary` and `evaluateDailyCeiling`, `reconcileByProvider` invoice map stays USD). Re-run until green.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/reconcile.js orchestrator/min-topup.js orchestrator/test/reconcile.test.js orchestrator/test/min-topup.test.js orchestrator/test/c10-criteria.test.js && git commit -m "feat(billing): reconcile and top-up gate compare integer micros" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```
(If `c10-criteria.test.js` is unchanged, `git add` on it is a no-op and harmless.)

---

## Task 7: Credit call sites convert at the boundary

**Files:**
- Modify: `orchestrator/stripe-webhook.js` (around lines 41-52)
- Modify: `orchestrator/trial-credit.js` (around lines 28-38)
- Verify: `orchestrator/test/stripe-webhook.test.js`, `orchestrator/test/trial-credit.test.js` if present (grep `amountUsd` in `orchestrator/test` to find any)

- [ ] **Step 1: Find assertions on the old field**

Run:
```bash
cd E:/repos/AALS && grep -rn "amountUsd\|amountMicros" orchestrator/test orchestrator/stripe-webhook.js orchestrator/trial-credit.js | cut -c1-200
```
Expected: lines in `stripe-webhook.js` (amountUsd at 44, 47, 52) and `trial-credit.js` (35). Any test assertion on `amountUsd` passed to a mocked `creditWallet` is updated to `amountMicros` with the integer value.

- [ ] **Step 2: Edit stripe-webhook.js**

Change the block at lines 43-52 from:

```js
    const cents = pi.amount_received != null ? pi.amount_received : pi.amount;
    const amountUsd = cents / 100;

    wallet.creditWallet(baseRunsDir, tenant, {
      amountUsd,
      stripeRef: pi.id,
      idemKey: event.id,
    });

    return { action: 'credited', tenantId: tenant.tenantId, amountUsd };
```
to:

```js
    const cents = pi.amount_received != null ? pi.amount_received : pi.amount;
    const amountMicros = cents * 10000;

    wallet.creditWallet(baseRunsDir, tenant, {
      amountMicros,
      stripeRef: pi.id,
      idemKey: event.id,
    });

    return { action: 'credited', tenantId: tenant.tenantId, amountMicros };
```
Cents to micros is exact (1 cent = 10,000 micros), so no rounding is involved. Also update the comment on line 41: replace `amountUsd is NaN` with `amountMicros is NaN`. If `cents` is not a safe integer the `creditWallet` guard rejects it (fail closed).

- [ ] **Step 3: Edit trial-credit.js**

In `grantTrialCredit`, change `amountUsd: trialUsd,` to `amountMicros: toMicros(trialUsd),` and add `const { toMicros } = require('./money-micros');` next to the existing `require('./wallet')`. Keep the `trialUsd` validation (owner config is USD). Update the comment on line 30 from `'amountUsd'` to `'amountMicros'`.

- [ ] **Step 4: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook.test.js orchestrator/test/stripe-webhook-endpoint.test.js orchestrator/test/wallet.test.js 2>&1 | tail -n 15
```
Expected: all pass. Any assertion of `{ amountUsd: X }` in `stripe-webhook.test.js` becomes `{ amountMicros: X * 10000 }` (integer).

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/stripe-webhook.js orchestrator/trial-credit.js orchestrator/test/ && git commit -m "feat(billing): credit call sites pass integer micros" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Wire index.js (cost, cap, daily ceiling, debit)

**Files:**
- Modify: `orchestrator/index.js` (about lines 1-15, 45-46, 113-124, 141-147, 222-232, 244-259)

- [ ] **Step 1: Add the import**

Near the other requires at the top of `orchestrator/index.js` (after `const { CostTracker }  = require('./cost-tracker');`), add:

```js
const { toMicros, fromMicros, applyMargin } = require('./money-micros');
```
Keep `applyMargin` only if used in Step 3 (it is). Do not import `money-math` here.

- [ ] **Step 2: Convert the resume pre-abort spend (around line 46)**

Old:
```js
  if (resumeFrom && resumeFrom.totalCostUsd > 0) cost.addRaw('_preabort', resumeFrom.totalCostUsd);
```
New:
```js
  if (resumeFrom && resumeFrom.totalCostUsd > 0) cost.addRaw('_preabort', toMicros(resumeFrom.totalCostUsd));
```
Pre-abort spend is in the cumulative total, so the telescoping debit baseline (Step 4) starts after it and it is never re-charged.

- [ ] **Step 3: Convert the predictive cap and daily ceiling (around lines 113-147)**

Replace the `evaluateCapBoundary` call (lines 113-117) with:
```js
        const decision = evaluateCapBoundary({
          capMicros: toMicros(capUsd),
          spentSoFarMicros: cost.totalMicros(),
          nextPhaseEstimateMicros: toMicros(phaseEstimateUsd)
        });
```
In the notify message on the line that reads `(projected $${decision.projectedUsd} > cap $${decision.capUsd})`, replace with `(projected $${fromMicros(decision.projectedMicros)} > cap $${fromMicros(decision.capMicros)})`.

Replace the `evaluateDailyCeiling` call (lines 141-145) with:
```js
        const marginForCeiling = (walletConfig.marginMultiplier >= 1) ? walletConfig.marginMultiplier : 1;
        const daily = evaluateDailyCeiling({
          dailyCeilingMicros: toMicros(walletConfig.dailyCeilingUsd),
          spentTodayMicros: spentToday(baseRunsDir, tenantContext, now()),
          prospectiveMicros: applyMargin(toMicros(phaseEstimateUsd), marginForCeiling)
        });
```
The prospective spend is marked up with the same `applyMargin` the debit uses, because the ceiling compares against marked-up spent. Without it the projection under-counts by the margin.

- [ ] **Step 4: Convert the per-phase cost and debit (around lines 222-259)**

Immediately before `const agentCostUsd = cost.add(agentId, result.costEstimate);` (line 222), capture the prior cumulative total and rename the result:

```js
      const priorCostMicros = cost.totalMicros();
      const agentCostMicros = cost.add(agentId, result.costEstimate);
```
In the agent telemetry object at line ~230, change `cost_usd:   agentCostUsd,` to `cost_usd:   fromMicros(agentCostMicros),`.

Replace the debit block (lines 244-259) body with:
```js
      if (tenantContext && walletConfig && Number.isFinite(walletConfig.marginMultiplier) && walletConfig.marginMultiplier >= 1) {
        const ce = result.costEstimate || {};
        debitWallet(
          baseRunsDir,
          tenantContext,
          {
            provider: ce.provider || 'unknown',
            model: ce.model || null,
            tokensIn: ce.tokens_in || 0,
            tokensOut: ce.tokens_out || 0,
            providerCostMicros: agentCostMicros,
            priorCumulativeMicros: priorCostMicros,
            runId
          },
          walletConfig.marginMultiplier
        );
      }
```
Keep the existing KNOWN FOLLOW-UP comment block above it unchanged.

- [ ] **Step 5: Confirm no stale USD references remain in the cost path**

Run:
```bash
cd E:/repos/AALS && grep -n "agentCostUsd\|totalCostUsd\|capUsd\|dailyCeilingUsd\|phaseEstimateUsd\|projectedUsd\|cost\.report()\.total_usd" orchestrator/index.js | cut -c1-200
```
Expected: only the intentional USD boundary uses remain (`capUsd` and `phaseEstimateUsd` on the input side of `toMicros`, `resumeFrom.totalCostUsd` on the input side, `walletConfig.dailyCeilingUsd`, and `report.total_usd` in the saveFailure and ledger rows). No `agentCostUsd` left.

- [ ] **Step 6: Run the orchestrator suite**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/integration.test.js orchestrator/test/owner-uat-resume.test.js orchestrator/test/runs-estimator.test.js orchestrator/test/abort-ledger.test.js orchestrator/test/snapshot.test.js 2>&1 | tail -n 20
```
Expected: all pass. If `runs-estimator.test.js` imports a removed economics name, update it to the micro name (`subPriceFloorMicros`, etc.) using the Task 2 mapping.

- [ ] **Step 7: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/index.js && git commit -m "feat(billing): run loop debits telescoping margin in micros" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Cost -> margin -> debit consistency tests

**Files:**
- Create: `orchestrator/test/margin-debit-consistency.test.js`

- [ ] **Step 1: Create the test file**

Create `orchestrator/test/margin-debit-consistency.test.js`. Build the tenant and temp dir exactly as `orchestrator/test/wallet.test.js` does (`fs.mkdtempSync(path.join(os.tmpdir(), ...))`, `createTenantContext(...)`, cleanup in `finally`). Full content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { CostTracker } = require('../cost-tracker');
const { toMicros, applyMargin } = require('../money-micros');
const { debitWallet, balanceOf } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');
const { createTenantContext } = require('../tenant-scope');
const { subPriceFloorMicros, meetsSubPriceFloor, includedQuotaGuardHolds } = require('../economics');

const PHASES = [
  { agent: 'input-ai', usd: 0.075 },
  { agent: 'build-ai', usd: 0.003 },
  { agent: 'qa-ai', usd: 0.0123457 },
];

function withTenant(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-debit-'));
  try {
    return fn(dir, createTenantContext('tenant-margin'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Mirrors orchestrator/index.js: capture prior total, accrue the phase, debit the delta.
function runPhases(cost, dir, tenant, phases, margin) {
  for (const p of phases) {
    const priorCostMicros = cost.totalMicros();
    cost.addRaw(p.agent, toMicros(p.usd));
    const agentCostMicros = cost.totalMicros() - priorCostMicros;
    debitWallet(dir, tenant, {
      provider: 'anthropic', model: 'm', tokensIn: 1, tokensOut: 1,
      providerCostMicros: agentCostMicros, priorCumulativeMicros: priorCostMicros, runId: 'run-1',
    }, margin);
  }
}

describe('cost -> margin -> debit consistency', () => {
  test('summed debits equal applyMargin of the CostTracker run total', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      const margin = 1.37;
      runPhases(cost, dir, tenant, PHASES, margin);
      const report = cost.report();
      const debits = readTenantLedger(dir, tenant).filter(r => r.kind === 'debit');
      const debitSum = debits.reduce((a, r) => a + r.marked_up_price_micros, 0);
      expect(report.total_micros).toBe(toMicros(0.075) + toMicros(0.003) + toMicros(0.0123457));
      expect(debitSum).toBe(applyMargin(report.total_micros, margin));
      expect(balanceOf(dir, tenant)).toBe(-debitSum);
    });
  });

  test('ledger provider cost and lanes both sum to the report total', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      runPhases(cost, dir, tenant, PHASES, 1.5);
      const report = cost.report();
      const debits = readTenantLedger(dir, tenant).filter(r => r.kind === 'debit');
      expect(debits.reduce((a, r) => a + r.provider_cost_micros, 0)).toBe(report.total_micros);
      const laneSum = Object.values(report.lanes_micros).reduce((a, b) => a + b, 0);
      expect(laneSum).toBe(report.total_micros);
    });
  });

  test('pre-abort spend is accrued but never re-debited on resume', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      cost.addRaw('_preabort', toMicros(2));
      const preabortMicros = cost.totalMicros();
      runPhases(cost, dir, tenant, [{ agent: 'build-ai', usd: 0.5 }], 1.5);
      const debits = readTenantLedger(dir, tenant).filter(r => r.kind === 'debit');
      expect(debits[0].marked_up_price_micros).toBe(applyMargin(preabortMicros + 500000, 1.5) - applyMargin(preabortMicros, 1.5));
      expect(debits[0].marked_up_price_micros).toBe(750000);
    });
  });

  test('economics guards read the same micro total the tracker reports', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      runPhases(cost, dir, tenant, PHASES, 1.5);
      const total = cost.report().total_micros;
      const infra = 1000000;
      expect(includedQuotaGuardHolds({ subPriceMicros: total + infra + 1, includedRuns: 1, maxRunCostMicros: total, infraPerUserMicros: infra })).toBe(true);
      expect(includedQuotaGuardHolds({ subPriceMicros: total + infra, includedRuns: 1, maxRunCostMicros: total, infraPerUserMicros: infra })).toBe(false);
      expect(subPriceFloorMicros({ monthlyInfraTotalMicros: total * 100, activeUsers: 100, targetMargin: 1 })).toBe(total);
      expect(meetsSubPriceFloor(total, { monthlyInfraTotalMicros: total * 100, activeUsers: 100, targetMargin: 1 })).toBe(true);
      expect(meetsSubPriceFloor(total - 1, { monthlyInfraTotalMicros: total * 100, activeUsers: 100, targetMargin: 1 })).toBe(false);
    });
  });

  test('cap boundary: overCap is true exactly at the cap in micros', () => {
    const cost = new CostTracker(0.3);
    for (let i = 0; i < 3; i++) cost.addRaw('a', toMicros(0.1));
    expect(cost.totalMicros()).toBe(300000);
    expect(cost.overCap()).toBe(true);
  });

  test('no float drift across ten small phases', () => {
    withTenant((dir, tenant) => {
      const cost = new CostTracker(5);
      const phases = Array.from({ length: 10 }, () => ({ agent: 'qa-ai', usd: 0.1 }));
      runPhases(cost, dir, tenant, phases, 1.5);
      expect(cost.report().total_micros).toBe(1000000);
      const debits = readTenantLedger(dir, tenant).filter(r => r.kind === 'debit');
      expect(debits.reduce((a, r) => a + r.marked_up_price_micros, 0)).toBe(1500000);
    });
  });
});

describe('guard verdicts agree on micro integers', () => {
  test('strict quota residual equals the floor check one micro above infra', () => {
    for (let F = 0; F <= 4; F++) {
      for (let P = Math.max(0, F - 1); P <= F + 2; P++) {
        const strict = includedQuotaGuardHolds({ subPriceMicros: P, includedRuns: 0, maxRunCostMicros: 0, infraPerUserMicros: F });
        const floor = meetsSubPriceFloor(P, { monthlyInfraTotalMicros: F + 1, activeUsers: 1, targetMargin: 1 });
        expect(floor).toBe(strict);
      }
    }
  });
});
```

Note: `withTenant` returns the callback value, but the tests call it without `return`, so Jest sees synchronous code; that is fine because every body is synchronous. Do not add `async`.

- [ ] **Step 2: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/margin-debit-consistency.test.js 2>&1 | tail -n 25
```
Expected: `Tests: 7 passed, 7 total` (6 tests in the first describe block, 1 in the second). Zero failed. If `createTenantContext` has a different signature than `(id)`, copy the exact call from `orchestrator/test/wallet.test.js`.

- [ ] **Step 3: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/test/margin-debit-consistency.test.js && git commit -m "test(billing): cost -> margin -> debit micro consistency" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 10: Full verification

**Files:** none modified unless a check fails.

- [ ] **Step 1: Full Jest suite**

Run:
```bash
cd E:/repos/AALS && npm test 2>&1 | tail -n 25
```
Expected: `Test Suites: N passed, N total` and `Tests: M passed, M total` with zero failed. Verify the output lines, not only the exit code.

- [ ] **Step 2: ASCII-only check on every touched file**

Run:
```bash
cd E:/repos/AALS && grep -nP '[^\x00-\x7F]' orchestrator/cost-tracker.js orchestrator/economics.js orchestrator/wallet.js orchestrator/ledger-micros.js orchestrator/cap-guard.js orchestrator/daily-ceiling.js orchestrator/reconcile.js orchestrator/min-topup.js orchestrator/index.js orchestrator/stripe-webhook.js orchestrator/trial-credit.js orchestrator/test/margin-debit-consistency.test.js orchestrator/test/ledger-micros.test.js orchestrator/test/economics.test.js orchestrator/test/wallet.test.js orchestrator/test/cost-tracker.test.js orchestrator/test/cap-guard.test.js orchestrator/test/daily-ceiling.test.js orchestrator/test/reconcile.test.js orchestrator/test/min-topup.test.js || echo ASCII-OK
```
Expected: `ASCII-OK`. Any hit: replace the character with ASCII and amend the relevant task commit (new commit preferred).

- [ ] **Step 3: No remaining float money in the migrated domain**

Run:
```bash
cd E:/repos/AALS && grep -n "round2\|_usd\b" orchestrator/wallet.js orchestrator/economics.js orchestrator/cap-guard.js orchestrator/daily-ceiling.js orchestrator/reconcile.js | cut -c1-160
```
Expected: no `round2` in these files. `_usd` appears only in `ledger-micros.js` (legacy fallback) and `reconcile.js` / `min-topup.js` boundary names. Any other hit is a missed conversion; fix it.

- [ ] **Step 4: Checkpoint**

Write a short checkpoint `.claude/state/margin-debit-consistency-progress.md` (gitignored) listing completed tasks 0-10 and the final Jest counts. Do not commit it.

---

## Expected Outputs Summary

- `CostTracker.report()` returns `total_micros`, `cap_micros`, `lanes_micros`, `cacheSavingsMicros` plus USD views.
- `economics` guards take and return integer micros; the strict-vs-floor equivalence holds on the integer grid.
- `debitWallet` writes `provider_cost_micros`, `cumulative_cost_micros`, `marked_up_price_micros`; summed debits equal `applyMargin(run total) - applyMargin(pre-abort total)`.
- `index.js` computes the cap, daily ceiling and debit on the same integers; the daily ceiling projection is marked up with `applyMargin`.

## Open Decisions Recorded

1. Telescoping debit (`applyMargin(cum) - applyMargin(prior)`) chosen over per-phase `applyMargin(delta)` so debits sum exactly to the margin on the run total. Trade-off: each debit depends on the prior cumulative, which the run loop must track (done in Task 8).
2. Daily ceiling prospective spend is marked up (previously compared raw cost against marked-up spent).
3. Top-up input remains USD (owner/customer value at the Stripe boundary); the comparison is in micros.
4. `app/` display code is left as-is; boundary conversion belongs to the server routes in the s3 billing child plans.

## Commit Summary

Seven or eight commits on the current feature branch (`feat/ouroboros-console` or a branch created from it per the global rule: never commit to `main`):
1. `feat(billing): CostTracker accumulates integer micros`
2. `feat(billing): economics guards take integer micros`
3. `feat(billing): ledger row readers with legacy USD fallback`
4. `feat(billing): wallet credits and debits in integer micros`
5. `feat(billing): cap guard and daily ceiling in integer micros`
6. `feat(billing): reconcile and top-up gate compare integer micros`
7. `feat(billing): credit call sites pass integer micros`
8. `feat(billing): run loop debits telescoping margin in micros`
9. `test(billing): cost -> margin -> debit micro consistency`
