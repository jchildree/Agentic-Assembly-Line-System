# Storage Interface and File Backend Implementation Plan

> SEAM OVERRIDE (stitch, wave 0 -> 1): the money module is `orchestrator/money-math.js` (shipped by M1), NOT `orchestrator/money-micros.js`. Name map: `usdToMicros` = `toMicros`; `microsToUsd(m)` = `Number(fromMicros(m))` (`fromMicros` returns a decimal string); `isMicros(x)` = `Number.isSafeInteger(x)`. Do NOT create `orchestrator/money-micros.js`. Replace every require/path/name in the plan and tests accordingly and keep the contract amounts as integer micro-dollars. Step 2 'verify the money-micros seam' must check `orchestrator/money-math.js` exports instead.

> **For agentic workers:** Execute task by task. Steps use checkbox (`- [ ]`) syntax. Every task is TDD: write the failing test, run it and see it fail, implement, run it and see it pass, commit. Run all commands from `E:\repos\AALS` (Git Bash or pwsh; commands are written for Git Bash). ASCII only in every file you write: no em-dashes, no en-dashes, no smart quotes, no emoji. Use `--` only inside code and CLI flags, never as prose punctuation in files that a pre-commit hook scans.

**Goal:** Define one async storage contract for the money ledger and tenant state (`LedgerStore`, `TenantStore`), implement it over the existing flat files by delegating to `ledger.js`, `tenant-ledger.js`, `wallet.js`, `tenant-store.js` and the `tenant-scope.js` gate, switch new money writes to integer micro-dollars with a dual-read path for legacy USD rows, and provide a reusable contract-suite factory that the Postgres (Neon) backend will later run unchanged.

**Architecture:** Three new modules and one edited module. `orchestrator/storage/interface.js` is the contract document plus a runtime shape check (`assertStoreShape`). `orchestrator/storage/file-backend.js` implements the contract by calling the existing modules; every method is `async`, validates the tenant context through `tenant-scope.js` (fail closed) and runs mutations under a per-tenant lock file (O_EXCL create, stale-lock reclaim, timeout). `orchestrator/wallet.js` gains micro-native functions (`creditWalletMicros`, `debitWalletMicros`, `balanceOfMicros`, `hasSufficientBalanceMicros`); the existing USD functions keep their exact signatures and results so `wallet.test.js` stays green. `orchestrator/test/storage/store-contract.js` exports `defineStoreContract(label, makeBackend)`, a parameterised Jest suite that runs the same cases against any backend. Only the file backend is wired in this plan.

**Tech Stack:** Node 20 (CommonJS, `'use strict'`), built-in `fs`, `path`, `Atomics`, `SharedArrayBuffer`; Jest 29 (`npx jest <path>`). No new npm dependencies.

**Branch:** `feat/ouroboros-console` or a child branch of it. Never commit to `main`.

---

## Seam contracts

### Inputs this plan needs (from other plans; must exist before Task 2)

- **From the money-pricing-audit plan** (`docs/superpowers/plans/ras-launch/s3-neon-data-billing/` sibling; it owns `orchestrator/money-micros.js`). This plan imports, and does not create, the module `orchestrator/money-micros.js` with exactly these exports:
  - `usdToMicros(usd: number) -> integer` (`Math.round(usd * 1000000)`; throws on non-finite input).
  - `microsToUsd(micros: integer) -> number` (returns `micros / 1000000`, unrounded).
  - `isMicros(value) -> boolean` (`Number.isSafeInteger(value)`).
  - Task 0 verifies these exports and their values. If Task 0 fails, stop: the money-pricing-audit plan must be executed first. Do not re-implement the helpers here.
- **From the existing code** (already on the branch, not changed by this plan except `wallet.js` as stated below): `orchestrator/ledger.js` (`appendLedgerEntry`, `readLedger`), `orchestrator/tenant-ledger.js` (`appendTenantLedgerEntry`, `readTenantLedger`, `scopedRunsDir`), `orchestrator/wallet.js` (`creditWallet`, `debitWallet`, `balanceOf`, `hasSufficientBalance`), `orchestrator/tenant-store.js` (`createTenantStore(filePath)` with `linkCustomer`, `resolveTenant`, `setTier`, `tierOf`, `customerIdFor`), `orchestrator/tenant-scope.js` (`createTenantContext`, `TenantScopeError`).
- **From the Auth0/security plan (S2)**: nothing. This plan does not touch auth.

### Outputs this plan provides (consumed by the Postgres plan and the wiring plan)

- `orchestrator/storage/interface.js` exports `LEDGER_METHODS`, `TENANT_METHODS`, `assertStoreShape(backend)`. A Postgres backend must return `{ kind, ledger, tenants }` that passes `assertStoreShape`.
- `orchestrator/storage/file-backend.js` exports `createFileBackend({ runsDir, tenantStorePath, lockTimeoutMs?, lockStaleMs? })` returning `{ kind: 'file', ledger, tenants }`.
- `orchestrator/test/storage/store-contract.js` exports `defineStoreContract(label, makeBackend)`. `makeBackend` is `async () => ({ backend, cleanup })`, where `backend` is the object above and `cleanup` is `async () => void`. The Postgres plan adds one line `defineStoreContract('postgres', makePostgresBackend)` in its own test file and reuses every case.
- Contract amounts are integer micro-dollars. Callers in the wiring plan convert at the HTTP edge only (`usdToMicros` on input, `microsToUsd` on output).
- Legacy USD rows (`amount_usd`, `marked_up_price_usd`) written by the old `wallet.js` functions remain readable; `balanceOfMicros` folds them.

### Contract summary (full JSDoc lives in `interface.js`, Task 1)

| Method | Args | Returns | Notes |
|---|---|---|---|
| `ledger.creditWallet` | `(ctx, { amountMicros, stripeRef, idemKey })` | `{ balanceMicros }` | `amountMicros` safe integer > 0; repeated `idemKey` is a no-op |
| `ledger.debitWallet` | `(ctx, { provider, model, tokensIn, tokensOut, providerCostMicros, marginMultiplier, runId })` | `{ balanceMicros }` | charged = `Math.round(cost * margin)`; no balance check (same as today) |
| `ledger.balanceOf` | `(ctx)` | integer micros | 0 when no rows |
| `ledger.hasSufficientBalance` | `(ctx, requiredMicros)` | boolean | inclusive |
| `ledger.appendLedger` | `(ctx, entry)` | undefined | `tenant_id` forced from ctx |
| `ledger.readLedger` | `(ctx)` | rows | this tenant only |
| `ledger.recordRun` | `(ctx, { runId, status })` | `{ runId, status }` | stored as a ledger row with `kind: 'run'` |
| `ledger.listRuns` | `(ctx)` | `[{ runId, status, timestamp }]` | append order |
| `tenants.resolveTenantByStripeCustomer` | `(customerId)` | ctx or `null` | no tenant context (webhook entry point) |
| `tenants.upsertStripeCustomer` | `(ctx, customerId)` | `{ customerId, tenantId }` | idempotent for same tenant |
| `tenants.setTier` | `(ctx, { status, subscription })` | `{ status, priceId, updatedAt }` | |
| `tenants.tierOf` | `(ctx)` | `{ status, priceId, updatedAt }` or `null` | |

Every method except `resolveTenantByStripeCustomer` rejects with `TenantScopeError` when the context is `undefined`, `null`, a raw string, `{}`, `{ tenantId: '' }` or `{ tenantId: '../evil' }`.

---

## File Structure

Create:

- `orchestrator/storage/interface.js` - contract JSDoc, `LEDGER_METHODS`, `TENANT_METHODS`, `assertStoreShape`.
- `orchestrator/storage/file-backend.js` - `createFileBackend`, `gate`, `withLock`.
- `orchestrator/test/storage/interface.test.js` - shape check tests.
- `orchestrator/test/storage/store-contract.js` - `defineStoreContract` factory (the reusable suite).
- `orchestrator/test/storage/file-backend.test.js` - runs the contract against the file backend.
- `orchestrator/test/storage/file-backend-specifics.test.js` - legacy-row folding, lock timeout, stale lock, lock release.
- `orchestrator/test/wallet-micros.test.js` - micro-native wallet functions and mixed legacy/micro balances.

Modify:

- `orchestrator/wallet.js` - add micro functions and a micro fold; USD exports keep their names, signatures and results.

Read only (seam input, created by the money-pricing-audit plan):

- `orchestrator/money-micros.js`

Do NOT touch: `orchestrator/ledger.js`, `orchestrator/tenant-ledger.js`, `orchestrator/tenant-store.js`, `orchestrator/tenant-scope.js`, `orchestrator/test/ledger.test.js`, `orchestrator/test/tenant-ledger.test.js`, `orchestrator/test/wallet.test.js`, `orchestrator/test/tenant-scope.test.js`, any caller in `orchestrator/index.js`, `orchestrator/api-router.js`, `orchestrator/server.js`, `server/`.

---

## Task 0: Preflight

- [ ] **Step 1: Confirm branch and clean state for the touched files**

Run:

```bash
cd /e/repos/AALS && git rev-parse --abbrev-ref HEAD && git status --short orchestrator/wallet.js orchestrator/storage orchestrator/test/storage orchestrator/test/wallet-micros.test.js
```

Expected: the branch name is not `main`. The status output is empty (the `storage` directories do not exist yet). If `orchestrator/wallet.js` shows as modified, stop and ask the owner what it contains.

- [ ] **Step 2: Verify the money-micros seam**

Run:

```bash
cd /e/repos/AALS && node -e "const m=require('./orchestrator/money-micros'); console.log(typeof m.usdToMicros, typeof m.microsToUsd, typeof m.isMicros, m.usdToMicros(12.5), m.microsToUsd(12500000), m.isMicros(12500000), m.isMicros(1.5))"
```

Expected output exactly: `function function function 12500000 12.5 true false`

If the module is missing or prints anything else, stop. Report that the money-pricing-audit plan must run first.

- [ ] **Step 3: Confirm Jest discovers the new test folder and record the baseline**

Run:

```bash
cd /e/repos/AALS && npx jest --showConfig | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const c=JSON.parse(s).configs[0];console.log('rootDir',c.rootDir);console.log('testMatch',JSON.stringify(c.testMatch));console.log('testPathIgnore',JSON.stringify(c.testPathIgnorePatterns));})"
```

Expected: `testMatch` contains `**/?(*.)+(spec|test).[jt]s?(x)` (Jest default). `store-contract.js` does not match this pattern, so it is never run as a test file. If the config differs, adjust the file names in Tasks 1 to 5 to match and note it in the commit message.

Then record the baseline for the existing money tests:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/ledger.test.js orchestrator/test/tenant-ledger.test.js orchestrator/test/wallet.test.js orchestrator/test/tenant-scope.test.js 2>&1 | tail -n 15
```

Expected: `Tests:` line with 0 failed. Write the pass count into your checkpoint notes; the count must not drop in Task 6.

- [ ] **Step 4: Create the directories**

Run:

```bash
cd /e/repos/AALS && mkdir -p orchestrator/storage orchestrator/test/storage && ls -d orchestrator/storage orchestrator/test/storage
```

Expected output: both paths printed.

---

## Task 1: Contract module and shape check

**Files:**
- Create: `orchestrator/test/storage/interface.test.js`
- Create: `orchestrator/storage/interface.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/storage/interface.test.js` with exactly this content:

```js
'use strict';

const {
  LEDGER_METHODS,
  TENANT_METHODS,
  assertStoreShape,
} = require('../../storage/interface');

function fullBackend() {
  const ledger = {};
  const tenants = {};
  for (const name of LEDGER_METHODS) ledger[name] = () => {};
  for (const name of TENANT_METHODS) tenants[name] = () => {};
  return { kind: 'fake', ledger, tenants };
}

describe('storage interface', () => {
  test('the method lists match the documented contract', () => {
    expect(LEDGER_METHODS).toEqual([
      'creditWallet',
      'debitWallet',
      'balanceOf',
      'hasSufficientBalance',
      'appendLedger',
      'readLedger',
      'recordRun',
      'listRuns',
    ]);
    expect(TENANT_METHODS).toEqual([
      'resolveTenantByStripeCustomer',
      'upsertStripeCustomer',
      'setTier',
      'tierOf',
    ]);
  });

  test('assertStoreShape accepts a backend that implements every method', () => {
    const backend = fullBackend();
    expect(assertStoreShape(backend)).toBe(backend);
  });

  test('assertStoreShape names every missing method', () => {
    expect(() => assertStoreShape({ ledger: {}, tenants: {} })).toThrow(/ledger\.creditWallet/);
    expect(() => assertStoreShape({ ledger: {}, tenants: {} })).toThrow(/tenants\.tierOf/);
  });

  test('assertStoreShape rejects a non-object backend', () => {
    expect(() => assertStoreShape(null)).toThrow(/must be an object/);
    expect(() => assertStoreShape('file')).toThrow(/must be an object/);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage/interface.test.js 2>&1 | tail -n 8
```

Expected: FAIL with `Cannot find module '../../storage/interface'`.

- [ ] **Step 3: Implement the contract module**

Create `orchestrator/storage/interface.js` with exactly this content:

```js
'use strict';

// Storage contract for ledger and tenant state (ADR-0002 section 3).
//
// Every method is async so the file backend and the Postgres (Neon) backend
// satisfy the same contract. Every method that takes a tenant context validates
// it through tenant-scope.js and rejects with TenantScopeError when it is
// missing or malformed (fail closed). A raw tenant-id string is never accepted.
//
// Money is integer micro-dollars (1 USD = 1000000 micros), helpers in
// orchestrator/money-micros.js. Floats never cross this boundary.
//
// LedgerStore (tenantCtx is the first argument of every method):
//   creditWallet(tenantCtx, { amountMicros, stripeRef, idemKey })
//     -> { balanceMicros }. amountMicros: safe integer > 0. idemKey: non-empty
//        string. A repeated idemKey for the same tenant is a no-op that returns
//        the current balance (Stripe webhook retries).
//   debitWallet(tenantCtx, { provider, model, tokensIn, tokensOut,
//                            providerCostMicros, marginMultiplier, runId })
//     -> { balanceMicros }. providerCostMicros: safe integer >= 0.
//        marginMultiplier: finite number >= 1. Charge = Math.round(cost * margin).
//        No balance check (same as the legacy wallet).
//   balanceOf(tenantCtx) -> integer micros. 0 when the tenant has no rows.
//   hasSufficientBalance(tenantCtx, requiredMicros) -> boolean (inclusive).
//   appendLedger(tenantCtx, entry) -> undefined. tenant_id is forced from ctx.
//   readLedger(tenantCtx) -> rows for this tenant only.
//   recordRun(tenantCtx, { runId, status }) -> { runId, status }.
//   listRuns(tenantCtx) -> [{ runId, status, timestamp }] in append order.
//
// TenantStore:
//   resolveTenantByStripeCustomer(customerId) -> tenantCtx | null.
//     Takes no tenant context: it is the Stripe webhook entry point. Unknown
//     customers return null (the caller decides to fail the webhook).
//   upsertStripeCustomer(tenantCtx, customerId) -> { customerId, tenantId }.
//   setTier(tenantCtx, { status, subscription }) -> { status, priceId, updatedAt }.
//   tierOf(tenantCtx) -> { status, priceId, updatedAt } | null.

const LEDGER_METHODS = Object.freeze([
  'creditWallet',
  'debitWallet',
  'balanceOf',
  'hasSufficientBalance',
  'appendLedger',
  'readLedger',
  'recordRun',
  'listRuns',
]);

const TENANT_METHODS = Object.freeze([
  'resolveTenantByStripeCustomer',
  'upsertStripeCustomer',
  'setTier',
  'tierOf',
]);

function assertStoreShape(backend) {
  if (backend == null || typeof backend !== 'object') {
    throw new Error('storage backend must be an object');
  }
  const missing = [];
  const parts = [
    ['ledger', LEDGER_METHODS],
    ['tenants', TENANT_METHODS],
  ];
  for (const [part, methods] of parts) {
    const target = backend[part];
    for (const name of methods) {
      if (target == null || typeof target[name] !== 'function') {
        missing.push(part + '.' + name);
      }
    }
  }
  if (missing.length > 0) {
    throw new Error('storage backend is missing: ' + missing.join(', '));
  }
  return backend;
}

module.exports = { LEDGER_METHODS, TENANT_METHODS, assertStoreShape };
```

- [ ] **Step 4: Run and see it pass**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage/interface.test.js 2>&1 | tail -n 8
```

Expected: `Tests:   4 passed, 4 total`.

- [ ] **Step 5: ASCII check and commit**

Run:

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/storage/interface.js orchestrator/test/storage/interface.test.js; echo "exit=$?"
```

Expected: no matching lines, `exit=1`.

```bash
cd /e/repos/AALS && git add orchestrator/storage/interface.js orchestrator/test/storage/interface.test.js && git commit -m "$(cat <<'EOF'
feat(storage): add LedgerStore/TenantStore contract module

Documents the async storage contract for ledger and tenant state and adds
assertStoreShape for backend validation.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 2: Micro-native wallet functions in wallet.js

**Files:**
- Create: `orchestrator/test/wallet-micros.test.js`
- Modify: `orchestrator/wallet.js`

Rules for this task: the existing exports `creditWallet`, `debitWallet`, `balanceOf`, `hasSufficientBalance` keep their names, signatures and results. `orchestrator/test/wallet.test.js` must stay green unchanged.

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/wallet-micros.test.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const legacy = require('../wallet');
const {
  creditWalletMicros,
  debitWalletMicros,
  balanceOfMicros,
  hasSufficientBalanceMicros,
} = require('../wallet');
const { createTenantContext } = require('../tenant-scope');
const { readTenantLedger } = require('../tenant-ledger');

let runsDir;
const acme = createTenantContext('acme');

beforeEach(() => {
  runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wallet-micros-'));
});

afterEach(() => {
  fs.rmSync(runsDir, { recursive: true, force: true });
});

describe('creditWalletMicros', () => {
  test('credits integer micros and returns the micro balance', () => {
    const bal = creditWalletMicros(runsDir, acme, { amountMicros: 5000000, stripeRef: 'pi_m1', idemKey: 'm1' });
    expect(bal).toBe(5000000);
    expect(balanceOfMicros(runsDir, acme)).toBe(5000000);
  });

  test('writes amount_micros, not amount_usd', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 250000, idemKey: 'm2' });
    const row = readTenantLedger(runsDir, acme).find(r => r.idem_key === 'm2');
    expect(row.amount_micros).toBe(250000);
    expect(row.amount_usd).toBeUndefined();
  });

  test('a repeated idemKey credits once', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 1000000, idemKey: 'dup' });
    const bal = creditWalletMicros(runsDir, acme, { amountMicros: 1000000, idemKey: 'dup' });
    expect(bal).toBe(1000000);
  });

  test('rejects non-integer, zero, negative and non-number amounts', () => {
    for (const bad of [0, -1, 1.5, '5', NaN, Infinity]) {
      expect(() => creditWalletMicros(runsDir, acme, { amountMicros: bad, idemKey: 'k' + String(bad) })).toThrow(/amountMicros/);
    }
  });

  test('requires a non-empty idemKey', () => {
    expect(() => creditWalletMicros(runsDir, acme, { amountMicros: 1 })).toThrow(/idemKey/);
  });
});

describe('debitWalletMicros', () => {
  test('charges round(cost * margin) micros', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 5000000, idemKey: 'd0' });
    const bal = debitWalletMicros(runsDir, acme, { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostMicros: 1000000, runId: 'r1' }, 1.5);
    expect(bal).toBe(3500000);
    const row = readTenantLedger(runsDir, acme).find(r => r.kind === 'debit');
    expect(row.provider_cost_micros).toBe(1000000);
    expect(row.marked_up_micros).toBe(1500000);
  });

  test('rounds the marked-up charge to a whole micro', () => {
    debitWalletMicros(runsDir, acme, { providerCostMicros: 333333, provider: 'p', model: 'm', tokensIn: 0, tokensOut: 0 }, 1.5);
    const row = readTenantLedger(runsDir, acme).find(r => r.kind === 'debit');
    expect(row.marked_up_micros).toBe(Math.round(333333 * 1.5));
    expect(Number.isInteger(row.marked_up_micros)).toBe(true);
  });

  test('rejects a margin below 1 and a negative or fractional cost', () => {
    expect(() => debitWalletMicros(runsDir, acme, { providerCostMicros: 1 }, 0.9)).toThrow(/marginMultiplier/);
    expect(() => debitWalletMicros(runsDir, acme, { providerCostMicros: -1 }, 1)).toThrow(/providerCostMicros/);
    expect(() => debitWalletMicros(runsDir, acme, { providerCostMicros: 1.5 }, 1)).toThrow(/providerCostMicros/);
  });
});

describe('balances mixing legacy USD rows and micro rows', () => {
  test('balanceOfMicros folds legacy amount_usd and marked_up_price_usd rows', () => {
    legacy.creditWallet(runsDir, acme, { amountUsd: 12.5, stripeRef: 'pi_l', idemKey: 'legacy-1' });
    legacy.debitWallet(runsDir, acme, { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 1, runId: 'r0' }, 1.5);
    creditWalletMicros(runsDir, acme, { amountMicros: 500000, idemKey: 'micro-1' });
    expect(balanceOfMicros(runsDir, acme)).toBe(11500000);
    expect(legacy.balanceOf(runsDir, acme)).toBe(11.5);
  });

  test('hasSufficientBalanceMicros is inclusive at the boundary', () => {
    creditWalletMicros(runsDir, acme, { amountMicros: 2000000, idemKey: 'b1' });
    expect(hasSufficientBalanceMicros(runsDir, acme, 2000000)).toBe(true);
    expect(hasSufficientBalanceMicros(runsDir, acme, 2000001)).toBe(false);
  });

  test('hasSufficientBalanceMicros rejects a non-integer requirement', () => {
    expect(() => hasSufficientBalanceMicros(runsDir, acme, 1.5)).toThrow(/requiredMicros/);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet-micros.test.js 2>&1 | tail -n 12
```

Expected: FAIL, `creditWalletMicros is not a function` (or equivalent) for each micro test. The legacy `wallet.test.js` is not run yet.

- [ ] **Step 3: Implement the micro functions in wallet.js**

Edit `orchestrator/wallet.js` with these exact changes.

(a) Replace the require block at the top. Current:

```js
const { appendTenantLedgerEntry, readTenantLedger } = require('./tenant-ledger');
const { round2, isFiniteNumber } = require('./money-math');
```

New:

```js
const { appendTenantLedgerEntry, readTenantLedger } = require('./tenant-ledger');
const { round2, isFiniteNumber } = require('./money-math');
const { usdToMicros, microsToUsd, isMicros } = require('./money-micros');
```

(b) Replace the existing `balanceOf` function. Current:

```js
function balanceOf(baseRunsDir, tenantContext) {
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  let total = 0;
  for (const row of rows) {
    if (!row) continue;
    if (row.kind === 'credit') {
      total += Number(row.amount_usd) || 0;
    } else if (row.kind === 'debit') {
      total -= Number(row.marked_up_price_usd) || 0;
    }
    // Ignore rows whose kind is neither credit nor debit.
  }
  return round2(total);
}
```

New:

```js
function creditMicrosOf(row) {
  return isMicros(row.amount_micros) ? row.amount_micros : usdToMicros(Number(row.amount_usd) || 0);
}

function debitMicrosOf(row) {
  return isMicros(row.marked_up_micros)
    ? row.marked_up_micros
    : usdToMicros(Number(row.marked_up_price_usd) || 0);
}

function balanceOfMicros(baseRunsDir, tenantContext) {
  let total = 0;
  for (const row of readTenantLedger(baseRunsDir, tenantContext)) {
    if (!row) continue;
    if (row.kind === 'credit') {
      total += creditMicrosOf(row);
    } else if (row.kind === 'debit') {
      total -= debitMicrosOf(row);
    }
  }
  return total;
}

function balanceOf(baseRunsDir, tenantContext) {
  return round2(microsToUsd(balanceOfMicros(baseRunsDir, tenantContext)));
}
```

(c) Insert these new functions immediately before the final `module.exports` line:

```js
function creditWalletMicros(baseRunsDir, tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
  if (!isMicros(amountMicros) || amountMicros <= 0) {
    throw new Error('amountMicros must be a positive safe integer');
  }
  if (typeof idemKey !== 'string' || idemKey.length === 0) {
    throw new Error('idemKey is required (non-empty string)');
  }
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  if (!rows.some(row => row && row.idem_key === idemKey)) {
    appendTenantLedgerEntry(baseRunsDir, tenantContext, {
      kind: 'credit',
      amount_micros: amountMicros,
      stripe_ref: stripeRef || null,
      idem_key: idemKey,
    });
  }
  return balanceOfMicros(baseRunsDir, tenantContext);
}

function debitWalletMicros(
  baseRunsDir,
  tenantContext,
  { provider, model, tokensIn, tokensOut, providerCostMicros, runId } = {},
  marginMultiplier
) {
  if (!isMicros(providerCostMicros) || providerCostMicros < 0) {
    throw new Error('providerCostMicros must be a non-negative safe integer');
  }
  if (!isFiniteNumber(marginMultiplier) || marginMultiplier < 1) {
    throw new Error('marginMultiplier must be a finite number >= 1');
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
  });
  return balanceOfMicros(baseRunsDir, tenantContext);
}

function hasSufficientBalanceMicros(baseRunsDir, tenantContext, requiredMicros) {
  if (!isMicros(requiredMicros)) {
    throw new Error('requiredMicros must be a safe integer');
  }
  return balanceOfMicros(baseRunsDir, tenantContext) >= requiredMicros;
}
```

(d) Extend the `module.exports` object. Current:

```js
module.exports = {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
};
```

New:

```js
module.exports = {
  creditWallet,
  debitWallet,
  balanceOf,
  hasSufficientBalance,
  creditWalletMicros,
  debitWalletMicros,
  balanceOfMicros,
  hasSufficientBalanceMicros,
};
```

Do not change `creditWallet`, `debitWallet` or `hasSufficientBalance` bodies.

- [ ] **Step 4: Run the new tests and the legacy wallet tests**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/wallet-micros.test.js orchestrator/test/wallet.test.js 2>&1 | tail -n 12
```

Expected: both files PASS, `Tests:` line shows 0 failed. If `wallet.test.js` fails, the cause is the `balanceOf` rounding change; fix the fold so that `round2(microsToUsd(...))` matches the old `round2(sum)` result for the cases in that file. Do not edit `wallet.test.js`.

- [ ] **Step 5: ASCII check and commit**

Run:

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/wallet.js orchestrator/test/wallet-micros.test.js; echo "exit=$?"
```

Expected: `exit=1`.

```bash
cd /e/repos/AALS && git add orchestrator/wallet.js orchestrator/test/wallet-micros.test.js && git commit -m "$(cat <<'EOF'
feat(wallet): add integer micro-dollar wallet functions

Adds creditWalletMicros, debitWalletMicros, balanceOfMicros and
hasSufficientBalanceMicros. Balances fold both new amount_micros rows and
legacy amount_usd rows. USD exports are unchanged.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 3: Reusable contract suite and the file-backend runner (red)

**Files:**
- Create: `orchestrator/test/storage/store-contract.js`
- Create: `orchestrator/test/storage/file-backend.test.js`

The factory is the artifact the Postgres plan reuses. It must not import any backend module itself; the backend arrives through `makeBackend`.

- [ ] **Step 1: Write the contract factory**

Create `orchestrator/test/storage/store-contract.js` with exactly this content:

```js
'use strict';

const { TenantScopeError, createTenantContext } = require('../../tenant-scope');
const { assertStoreShape } = require('../../storage/interface');

// defineStoreContract(label, makeBackend)
//   label:       string used in the describe block (for example 'file', 'postgres').
//   makeBackend: async () => ({ backend, cleanup }). Called before every test so
//                each case starts from an empty store. cleanup is awaited after
//                every test.
// Every case here must pass against every backend. Backend-specific cases live
// in that backend's own test file.
function defineStoreContract(label, makeBackend) {
  describe('storage contract: ' + label, () => {
    const acme = createTenantContext('acme');
    const globex = createTenantContext('globex');
    let backend;
    let cleanup;

    beforeEach(async () => {
      const made = await makeBackend();
      backend = assertStoreShape(made.backend);
      cleanup = made.cleanup;
    });

    afterEach(async () => {
      await cleanup();
    });

    describe('ledger', () => {
      test('balanceOf is 0 for a tenant with no rows', async () => {
        expect(await backend.ledger.balanceOf(acme)).toBe(0);
      });

      test('creditWallet adds amountMicros and returns the new balance', async () => {
        const result = await backend.ledger.creditWallet(acme, {
          amountMicros: 10000000,
          stripeRef: 'pi_1',
          idemKey: 'evt_1',
        });
        expect(result).toEqual({ balanceMicros: 10000000 });
        expect(await backend.ledger.balanceOf(acme)).toBe(10000000);
      });

      test('creditWallet with a repeated idemKey credits once', async () => {
        const first = await backend.ledger.creditWallet(acme, { amountMicros: 1000000, idemKey: 'dup' });
        const second = await backend.ledger.creditWallet(acme, { amountMicros: 1000000, idemKey: 'dup' });
        expect(first).toEqual({ balanceMicros: 1000000 });
        expect(second).toEqual({ balanceMicros: 1000000 });
        expect(await backend.ledger.balanceOf(acme)).toBe(1000000);
      });

      test('creditWallet rejects non-integer, zero, negative and non-number amounts', async () => {
        for (const bad of [0, -1, 1.5, '5', NaN, Infinity]) {
          await expect(
            backend.ledger.creditWallet(acme, { amountMicros: bad, idemKey: 'bad-' + String(bad) })
          ).rejects.toThrow();
        }
        expect(await backend.ledger.balanceOf(acme)).toBe(0);
      });

      test('creditWallet requires a non-empty idemKey', async () => {
        await expect(backend.ledger.creditWallet(acme, { amountMicros: 1 })).rejects.toThrow(/idemKey/);
      });

      test('debitWallet records the marked-up charge and lowers the balance', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 5000000, idemKey: 'd0' });
        const result = await backend.ledger.debitWallet(acme, {
          provider: 'claude',
          model: 'm',
          tokensIn: 10,
          tokensOut: 5,
          providerCostMicros: 1000000,
          marginMultiplier: 1.5,
          runId: 'run-1',
        });
        expect(result).toEqual({ balanceMicros: 3500000 });
        expect(await backend.ledger.balanceOf(acme)).toBe(3500000);
      });

      test('debitWallet rejects a margin below 1 and a negative cost', async () => {
        await expect(
          backend.ledger.debitWallet(acme, { providerCostMicros: 1, marginMultiplier: 0.9 })
        ).rejects.toThrow();
        await expect(
          backend.ledger.debitWallet(acme, { providerCostMicros: -1, marginMultiplier: 1 })
        ).rejects.toThrow();
      });

      test('hasSufficientBalance is inclusive at the boundary', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 2000000, idemKey: 'h1' });
        expect(await backend.ledger.hasSufficientBalance(acme, 2000000)).toBe(true);
        expect(await backend.ledger.hasSufficientBalance(acme, 2000001)).toBe(false);
      });

      test('appendLedger and readLedger round-trip and force tenant_id from the context', async () => {
        await backend.ledger.appendLedger(acme, { kind: 'note', detail: 'x', tenant_id: 'globex' });
        const rows = await backend.ledger.readLedger(acme);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ kind: 'note', detail: 'x', tenant_id: 'acme' });
        expect(await backend.ledger.readLedger(globex)).toEqual([]);
      });

      test('credits and debits never leak across tenants', async () => {
        await backend.ledger.creditWallet(acme, { amountMicros: 3000000, idemKey: 'i1' });
        await backend.ledger.creditWallet(globex, { amountMicros: 1000000, idemKey: 'i2' });
        await backend.ledger.debitWallet(acme, {
          provider: 'claude',
          model: 'm',
          providerCostMicros: 1000000,
          marginMultiplier: 2,
        });
        expect(await backend.ledger.balanceOf(acme)).toBe(1000000);
        expect(await backend.ledger.balanceOf(globex)).toBe(1000000);
      });

      test('recordRun and listRuns are tenant scoped and keep append order', async () => {
        await backend.ledger.recordRun(acme, { runId: 'r1', status: 'done' });
        await backend.ledger.recordRun(acme, { runId: 'r2', status: 'running' });
        await backend.ledger.recordRun(globex, { runId: 'r9', status: 'done' });
        const acmeRuns = await backend.ledger.listRuns(acme);
        expect(acmeRuns.map(r => [r.runId, r.status])).toEqual([
          ['r1', 'done'],
          ['r2', 'running'],
        ]);
        expect(await backend.ledger.listRuns(globex)).toHaveLength(1);
      });

      test('recordRun requires a non-empty runId', async () => {
        await expect(backend.ledger.recordRun(acme, { status: 'done' })).rejects.toThrow(/runId/);
      });
    });

    describe('tenants', () => {
      test('resolveTenantByStripeCustomer returns null for an unknown customer', async () => {
        expect(await backend.tenants.resolveTenantByStripeCustomer('cus_unknown')).toBeNull();
      });

      test('upsertStripeCustomer links a customer and resolve returns the tenant context', async () => {
        const link = await backend.tenants.upsertStripeCustomer(acme, 'cus_1');
        expect(link).toEqual({ customerId: 'cus_1', tenantId: 'acme' });
        const resolved = await backend.tenants.resolveTenantByStripeCustomer('cus_1');
        expect(resolved.tenantId).toBe('acme');
      });

      test('upsertStripeCustomer is idempotent for the same tenant', async () => {
        await backend.tenants.upsertStripeCustomer(acme, 'cus_2');
        await backend.tenants.upsertStripeCustomer(acme, 'cus_2');
        const resolved = await backend.tenants.resolveTenantByStripeCustomer('cus_2');
        expect(resolved.tenantId).toBe('acme');
      });

      test('upsertStripeCustomer rejects an empty customer id', async () => {
        await expect(backend.tenants.upsertStripeCustomer(acme, '')).rejects.toThrow();
      });

      test('setTier and tierOf round-trip the status and price id', async () => {
        await backend.tenants.setTier(acme, {
          status: 'active',
          subscription: { items: { data: [{ price: { id: 'price_1' } }] } },
        });
        expect(await backend.tenants.tierOf(acme)).toMatchObject({ status: 'active', priceId: 'price_1' });
        expect(await backend.tenants.tierOf(globex)).toBeNull();
      });
    });

    test('every ledger and tenant method fails closed on a missing or malformed context', async () => {
      const badContexts = [undefined, null, 'acme', {}, { tenantId: '' }, { tenantId: '../evil' }];
      const calls = [
        c => backend.ledger.balanceOf(c),
        c => backend.ledger.creditWallet(c, { amountMicros: 1, idemKey: 'x' }),
        c => backend.ledger.debitWallet(c, { providerCostMicros: 1, marginMultiplier: 1 }),
        c => backend.ledger.hasSufficientBalance(c, 1),
        c => backend.ledger.appendLedger(c, { kind: 'x' }),
        c => backend.ledger.readLedger(c),
        c => backend.ledger.recordRun(c, { runId: 'r' }),
        c => backend.ledger.listRuns(c),
        c => backend.tenants.upsertStripeCustomer(c, 'cus_bad'),
        c => backend.tenants.setTier(c, { status: 'active' }),
        c => backend.tenants.tierOf(c),
      ];
      for (const call of calls) {
        for (const bad of badContexts) {
          await expect(call(bad)).rejects.toBeInstanceOf(TenantScopeError);
        }
      }
    });
  });
}

module.exports = { defineStoreContract };
```

- [ ] **Step 2: Write the file-backend runner**

Create `orchestrator/test/storage/file-backend.test.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { defineStoreContract } = require('./store-contract');
const { createFileBackend } = require('../../storage/file-backend');

defineStoreContract('file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-contract-file-'));
  const backend = createFileBackend({
    runsDir: path.join(dir, 'runs'),
    tenantStorePath: path.join(dir, 'tenant-store.json'),
  });
  return {
    backend,
    cleanup: async () => fs.rmSync(dir, { recursive: true, force: true }),
  };
});
```

- [ ] **Step 3: Run it and see it fail**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage/file-backend.test.js 2>&1 | tail -n 8
```

Expected: FAIL with `Cannot find module '../../storage/file-backend'`. The failure must be this missing module and nothing else.

- [ ] **Step 4: ASCII check and commit the red tests**

Run:

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/test/storage/store-contract.js orchestrator/test/storage/file-backend.test.js; echo "exit=$?"
```

Expected: `exit=1`.

```bash
cd /e/repos/AALS && git add orchestrator/test/storage/store-contract.js orchestrator/test/storage/file-backend.test.js && git commit -m "$(cat <<'EOF'
test(storage): add reusable storage contract suite (red for file backend)

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 4: File backend implementation (green for the contract)

**Files:**
- Create: `orchestrator/storage/file-backend.js`

Locking design (specified here, implemented in this task): every mutating method runs inside `withLock(dir, opts, fn)`. The lock is a file `.write.lock` created with `fs.openSync(path, 'wx')` (O_EXCL, atomic on NTFS and POSIX). Tenant mutations lock `runsDir/<tenantId>/`. Tenant-store mutations (`upsertStripeCustomer`, `setTier`) lock the directory that holds the tenant store JSON, because they rewrite one shared file. Reads take no lock: a line being appended may be partial, and `ledger.readLedger` already skips unparseable lines. Acquire retries every 5 ms until `lockTimeoutMs` (default 5000) and throws `storage lock timeout`. A lock older than `lockStaleMs` (default 30000, longer than any single wallet operation, which is milliseconds) is reclaimed. The lock is released in `finally`. Within one Node process the file backend is also serialised, because each mutation body is synchronous. The lock exists for multi-process writers (for example a CLI `uat-pass` plus the server).

- [ ] **Step 1: Implement the backend**

Create `orchestrator/storage/file-backend.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const path = require('path');

const tenantLedger = require('../tenant-ledger');
const wallet = require('../wallet');
const { createTenantStore } = require('../tenant-store');
const { createTenantContext, TenantScopeError } = require('../tenant-scope');
const { assertStoreShape } = require('./interface');

const LOCK_NAME = '.write.lock';
const DEFAULT_LOCK_TIMEOUT_MS = 5000;
const DEFAULT_LOCK_STALE_MS = 30000;
const SLEEP_CELL = new Int32Array(new SharedArrayBuffer(4));

function gate(tenantContext) {
  if (
    tenantContext == null ||
    typeof tenantContext !== 'object' ||
    typeof tenantContext.tenantId !== 'string'
  ) {
    throw new TenantScopeError('tenant context is required (fail closed)');
  }
  return createTenantContext(tenantContext.tenantId);
}

function withLock(lockDir, opts, fn) {
  fs.mkdirSync(lockDir, { recursive: true });
  const lockFile = path.join(lockDir, LOCK_NAME);
  const deadline = Date.now() + opts.lockTimeoutMs;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lockFile, 'wx'));
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let ageMs;
      try {
        ageMs = Date.now() - fs.statSync(lockFile).mtimeMs;
      } catch (statErr) {
        if (statErr.code === 'ENOENT') continue;
        throw statErr;
      }
      if (ageMs > opts.lockStaleMs) {
        fs.rmSync(lockFile, { force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error('storage lock timeout: ' + lockFile);
      }
      Atomics.wait(SLEEP_CELL, 0, 0, 5);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lockFile, { force: true });
  }
}

function createFileBackend({
  runsDir,
  tenantStorePath,
  lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
  lockStaleMs = DEFAULT_LOCK_STALE_MS,
} = {}) {
  if (typeof runsDir !== 'string' || runsDir.length === 0) {
    throw new Error('runsDir is required');
  }
  if (typeof tenantStorePath !== 'string' || tenantStorePath.length === 0) {
    throw new Error('tenantStorePath is required');
  }

  const opts = { lockTimeoutMs, lockStaleMs };
  const store = createTenantStore(tenantStorePath);
  const storeLockDir = path.dirname(tenantStorePath);
  const tenantLockDir = ctx => path.join(runsDir, ctx.tenantId);

  const ledger = {
    async creditWallet(tenantContext, { amountMicros, stripeRef, idemKey } = {}) {
      const ctx = gate(tenantContext);
      const balanceMicros = withLock(tenantLockDir(ctx), opts, () =>
        wallet.creditWalletMicros(runsDir, ctx, { amountMicros, stripeRef, idemKey })
      );
      return { balanceMicros };
    },

    async debitWallet(tenantContext, args = {}) {
      const ctx = gate(tenantContext);
      const { marginMultiplier, ...cost } = args;
      const balanceMicros = withLock(tenantLockDir(ctx), opts, () =>
        wallet.debitWalletMicros(runsDir, ctx, cost, marginMultiplier)
      );
      return { balanceMicros };
    },

    async balanceOf(tenantContext) {
      return wallet.balanceOfMicros(runsDir, gate(tenantContext));
    },

    async hasSufficientBalance(tenantContext, requiredMicros) {
      return wallet.hasSufficientBalanceMicros(runsDir, gate(tenantContext), requiredMicros);
    },

    async appendLedger(tenantContext, entry) {
      const ctx = gate(tenantContext);
      withLock(tenantLockDir(ctx), opts, () =>
        tenantLedger.appendTenantLedgerEntry(runsDir, ctx, entry)
      );
    },

    async readLedger(tenantContext) {
      return tenantLedger.readTenantLedger(runsDir, gate(tenantContext));
    },

    async recordRun(tenantContext, { runId, status } = {}) {
      const ctx = gate(tenantContext);
      if (typeof runId !== 'string' || runId.length === 0) {
        throw new Error('runId is required (non-empty string)');
      }
      const runStatus = status || null;
      withLock(tenantLockDir(ctx), opts, () =>
        tenantLedger.appendTenantLedgerEntry(runsDir, ctx, {
          kind: 'run',
          run_id: runId,
          status: runStatus,
        })
      );
      return { runId, status: runStatus };
    },

    async listRuns(tenantContext) {
      return tenantLedger
        .readTenantLedger(runsDir, gate(tenantContext))
        .filter(row => row && row.kind === 'run')
        .map(row => ({ runId: row.run_id, status: row.status, timestamp: row.timestamp }));
    },
  };

  const tenants = {
    async resolveTenantByStripeCustomer(customerId) {
      return store.resolveTenant(customerId);
    },

    async upsertStripeCustomer(tenantContext, customerId) {
      const ctx = gate(tenantContext);
      return withLock(storeLockDir, opts, () => store.linkCustomer(customerId, ctx.tenantId));
    },

    async setTier(tenantContext, args = {}) {
      const ctx = gate(tenantContext);
      return withLock(storeLockDir, opts, () => store.setTier(ctx, args));
    },

    async tierOf(tenantContext) {
      return store.tierOf(gate(tenantContext).tenantId);
    },
  };

  return assertStoreShape({ kind: 'file', ledger, tenants });
}

module.exports = { createFileBackend };
```

Notes for the implementer:
- `createTenantStore` in `tenant-store.js` uses `tenantContext.tenantId` in `setTier`, so passing the freshly built `ctx` is correct.
- `recordRun` writes `kind: 'run'` after the spread-free literal, so a caller cannot override the kind.
- `tenant-ledger.js` already forces `tenant_id` from the context, and `readTenantLedger` drops foreign rows.

- [ ] **Step 2: Run the contract suite and see it pass**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage/file-backend.test.js 2>&1 | tail -n 40
```

Expected: all contract cases PASS (about 24 tests across `ledger`, `tenants` and the fail-closed case), `Tests: 24 passed, 24 total` or a count with zero failures. If a case fails, fix the backend, not the case, unless the case contradicts the contract table in this plan. Typical failure to expect: `creditWallet rejects ... '5'` must throw, which `creditWalletMicros` already does through `isMicros`.

- [ ] **Step 3: ASCII check and commit**

Run:

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/storage/file-backend.js; echo "exit=$?"
```

Expected: `exit=1`.

```bash
cd /e/repos/AALS && git add orchestrator/storage/file-backend.js && git commit -m "$(cat <<'EOF'
feat(storage): file backend over ledger, wallet and tenant store

Delegates to tenant-ledger, wallet (micro functions) and tenant-store behind
the tenant-scope gate. Mutations run under a per-tenant (or per-store) lock
file with stale reclaim and timeout.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 5: File backend specifics (legacy rows, lock behaviour)

**Files:**
- Create: `orchestrator/test/storage/file-backend-specifics.test.js`

- [ ] **Step 1: Write the tests**

Create `orchestrator/test/storage/file-backend-specifics.test.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const legacy = require('../../wallet');
const { createFileBackend } = require('../../storage/file-backend');
const { createTenantContext } = require('../../tenant-scope');

const acme = createTenantContext('acme');
let dir;
let runsDir;
let storePath;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-backend-specifics-'));
  runsDir = path.join(dir, 'runs');
  storePath = path.join(dir, 'tenant-store.json');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('file backend: legacy USD rows and micro rows', () => {
  test('balanceOf folds legacy USD rows written by wallet.js with new micro rows', async () => {
    legacy.creditWallet(runsDir, acme, { amountUsd: 12.5, stripeRef: 'pi_legacy', idemKey: 'legacy-1' });
    legacy.debitWallet(
      runsDir,
      acme,
      { provider: 'claude', model: 'm', tokensIn: 1, tokensOut: 1, providerCostUsd: 1, runId: 'r0' },
      1.5
    );
    const backend = createFileBackend({ runsDir, tenantStorePath: storePath });
    await backend.ledger.creditWallet(acme, { amountMicros: 500000, idemKey: 'micro-1' });
    expect(await backend.ledger.balanceOf(acme)).toBe(11500000);
    expect(await backend.ledger.hasSufficientBalance(acme, 11500000)).toBe(true);
  });

  test('new credits are stored as integer amount_micros', async () => {
    const backend = createFileBackend({ runsDir, tenantStorePath: storePath });
    await backend.ledger.creditWallet(acme, { amountMicros: 250000, idemKey: 'int-1' });
    const row = (await backend.ledger.readLedger(acme)).find(r => r.idem_key === 'int-1');
    expect(row.amount_micros).toBe(250000);
    expect(Number.isSafeInteger(row.amount_micros)).toBe(true);
  });
});

describe('file backend: locking', () => {
  test('a fresh foreign lock blocks writes until the timeout', async () => {
    const backend = createFileBackend({
      runsDir,
      tenantStorePath: storePath,
      lockTimeoutMs: 50,
      lockStaleMs: 60000,
    });
    const lockFile = path.join(runsDir, 'acme', '.write.lock');
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, '');
    await expect(
      backend.ledger.creditWallet(acme, { amountMicros: 1, idemKey: 'blocked' })
    ).rejects.toThrow(/lock timeout/);
    expect(fs.existsSync(lockFile)).toBe(true);
    fs.rmSync(lockFile, { force: true });
  });

  test('a stale lock is reclaimed and the write succeeds', async () => {
    const backend = createFileBackend({
      runsDir,
      tenantStorePath: storePath,
      lockTimeoutMs: 2000,
      lockStaleMs: 1000,
    });
    const lockFile = path.join(runsDir, 'acme', '.write.lock');
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, '');
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lockFile, old, old);
    const result = await backend.ledger.creditWallet(acme, { amountMicros: 1, idemKey: 'stale' });
    expect(result).toEqual({ balanceMicros: 1 });
    expect(fs.existsSync(lockFile)).toBe(false);
  });

  test('the lock is released after a successful write and after a rejected one', async () => {
    const backend = createFileBackend({ runsDir, tenantStorePath: storePath });
    const lockFile = path.join(runsDir, 'acme', '.write.lock');
    await backend.ledger.creditWallet(acme, { amountMicros: 1000000, idemKey: 'ok' });
    expect(fs.existsSync(lockFile)).toBe(false);
    await expect(
      backend.ledger.creditWallet(acme, { amountMicros: -5, idemKey: 'neg' })
    ).rejects.toThrow();
    expect(fs.existsSync(lockFile)).toBe(false);
  });

  test('tenant-store writes use the store directory lock, not the tenant lock', async () => {
    const backend = createFileBackend({
      runsDir,
      tenantStorePath: storePath,
      lockTimeoutMs: 50,
      lockStaleMs: 60000,
    });
    const storeLock = path.join(dir, '.write.lock');
    fs.writeFileSync(storeLock, '');
    await expect(backend.tenants.upsertStripeCustomer(acme, 'cus_locked')).rejects.toThrow(/lock timeout/);
    fs.rmSync(storeLock, { force: true });
    await backend.tenants.upsertStripeCustomer(acme, 'cus_locked');
    expect((await backend.tenants.resolveTenantByStripeCustomer('cus_locked')).tenantId).toBe('acme');
  });
});

describe('file backend: construction', () => {
  test('requires runsDir and tenantStorePath', () => {
    expect(() => createFileBackend({ tenantStorePath: storePath })).toThrow(/runsDir/);
    expect(() => createFileBackend({ runsDir })).toThrow(/tenantStorePath/);
  });
});
```

- [ ] **Step 2: Run and see it pass**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage/file-backend-specifics.test.js 2>&1 | tail -n 30
```

Expected: `Tests: 9 passed, 9 total`. If the stale-lock test hangs or the timeout test is slow, check `lockTimeoutMs` is passed through `createFileBackend` (Task 4 `opts`).

- [ ] **Step 3: ASCII check and commit**

Run:

```bash
cd /e/repos/AALS && LC_ALL=C grep -nP '[^\x00-\x7F]' orchestrator/test/storage/file-backend-specifics.test.js; echo "exit=$?"
```

Expected: `exit=1`.

```bash
cd /e/repos/AALS && git add orchestrator/test/storage/file-backend-specifics.test.js && git commit -m "$(cat <<'EOF'
test(storage): cover file backend legacy-row folding and lock behaviour

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
EOF
)"
```

---

## Task 6: Full verification

**Files:** none changed.

- [ ] **Step 1: Run the new storage and wallet tests together**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/storage orchestrator/test/wallet-micros.test.js 2>&1 | tail -n 15
```

Expected: 4 suites from the storage folder plus `wallet-micros.test.js` all PASS. Tests total about 24 (contract) + 4 (interface) + 9 (specifics) + 12 (wallet-micros) = 49, with zero failures. Use the actual output count; the requirement is zero failures and every listed suite present.

- [ ] **Step 2: Run the four protected legacy suites unchanged**

Run:

```bash
cd /e/repos/AALS && npx jest orchestrator/test/ledger.test.js orchestrator/test/tenant-ledger.test.js orchestrator/test/wallet.test.js orchestrator/test/tenant-scope.test.js 2>&1 | tail -n 10
```

Expected: `Test Suites: 4 passed, 4 total`, zero failures. The pass count must equal the Task 0 baseline.

- [ ] **Step 3: Run the full Jest suite**

Run:

```bash
cd /e/repos/AALS && npm test 2>&1 | tail -n 25
```

Expected: no new failing suite compared with the baseline taken in Task 0. Pre-existing failures (if any) must be identical in name to the baseline; record them but do not fix them in this plan. Verify the real output, not only the exit code.

- [ ] **Step 4: Confirm no caller changed behaviour**

Run:

```bash
cd /e/repos/AALS && git diff --stat HEAD~4 -- orchestrator/index.js orchestrator/api-router.js orchestrator/server.js orchestrator/ledger.js orchestrator/tenant-ledger.js orchestrator/tenant-store.js orchestrator/tenant-scope.js
```

Expected: empty output (no lines), because this plan does not touch those files.

---

## Acceptance criteria

- `orchestrator/storage/interface.js` documents all 12 methods in the contract table and `assertStoreShape` rejects a backend that lacks any of them.
- `orchestrator/storage/file-backend.js` passes every case in `store-contract.js`.
- `defineStoreContract` contains no backend import and can be called from a Postgres test file with no edits to the cases.
- Amounts written by new code are integer micros (`amount_micros`, `marked_up_micros`, `provider_cost_micros`). Legacy `amount_usd` and `marked_up_price_usd` rows still fold into balances.
- `ledger.test.js`, `tenant-ledger.test.js`, `wallet.test.js` and `tenant-scope.test.js` pass unchanged.
- Locking: tenant mutations lock `runsDir/<tenantId>/.write.lock`; tenant-store mutations lock the tenant-store directory; timeout 5000 ms, stale reclaim after 30000 ms; lock released in `finally`.
- No file outside the "Create" and "Modify" lists in File Structure is changed.

## Out of scope (owned by other plans)

- Postgres/Neon schema and the Postgres backend (storage-schema sibling plan). It must pass `defineStoreContract` with its own `makeBackend`.
- Switching `server.js`, `index.js`, `api-router.js`, `stripe-webhook-endpoint.js`, `services.js`, `daily-ceiling.js`, `trial-credit.js`, `runs-estimator.js` and `scripts/mint-dev-jwt.js` to the storage interface (the wiring plan). Until then they keep calling the USD wallet functions, which write legacy rows; `balanceOf` remains correct for them.
- Converting HTTP top-up amounts from USD to micros at the edge (S2 `POST /wallet/topup` changes plus the wiring plan).
- Migration of existing flat-file ledgers into Postgres (storage migration plan). This plan does not rewrite legacy rows.
- Balance enforcement on debit (no overdraft check is added; current behaviour is kept and noted for the wiring plan).
