# Webhook, API Router, and Trial Credit Rewire to the Storage Factory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Plan path:** `docs/superpowers/plans/ras-launch/s3-neon-data-billing/server-wiring-data-migration/storage-factory-consumers/webhook-and-api-rewire.md`
**ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 3, Data and billing; section 2, top-up validation and idempotency)
**Section:** s3-neon-data-billing / server-wiring-data-migration / storage-factory-consumers (leaf)

**Goal:** Every hosted money and tenant code path reads and writes through ONE store instance created by `createStore` from `orchestrator/storage`, passed to `orchestrator/server.js` buildDeps, the Stripe webhook handler, the Stripe HTTP edge, the api-router services and trial credit. Stripe credits are keyed on the Stripe event id. A replayed webhook event leaves the balance unchanged. The top-up idempotency key only dedupes the PaymentIntent request and never keys a credit. The NaN amount check stays fail-closed.

**Architecture:** The current code calls synchronous USD functions in `orchestrator/wallet.js` (`creditWallet(baseRunsDir, tenant, { amountUsd, stripeRef, idemKey })`, `balanceOf(baseRunsDir, tenant)`) and a flat-file `createTenantStore(filePath)` object (`resolveTenant`, `setTier`, `customerIdFor`). The storage contract (plan `storage-interface-file-backend.md`) is async and integer-micro based: `store.ledger.creditWallet(ctx, { amountMicros, stripeRef, idemKey })`, `store.ledger.balanceOf(ctx)`, `store.ledger.readLedger(ctx)`, `store.tenants.resolveTenantByStripeCustomer(customerId)`, `store.tenants.setTier(ctx, { status, subscription })`, `store.tenants.customerIdFor(ctx)`. This plan converts every consumer from the USD sync functions to that contract. Amounts cross the HTTP edge as USD and are converted to micros exactly once, at the point of credit (cents * 10000 for Stripe, `usdToMicros` for trial and top-up validation). Run snapshots (`listRuns`, `getRun`) stay file-based because they are run state, not ledger or tenant state.

**Tech Stack:** Node.js (CommonJS, `'use strict'`), built-in `http` (no express), Jest 29.7.0 (`npx jest`), Stripe SDK (already a dependency), ASCII only.

---

## Seam contracts

### Inputs this plan needs (must exist before Task 1; Task 0 verifies each one and stops if missing)

1. **`orchestrator/storage/index.js` exports `createStore(options)`** returning `Promise<store>`, where `store` is `{ kind, ledger, tenants }` and passes `assertStoreShape` from `orchestrator/storage/interface.js`. `options` is `{ runsDir, tenantStorePath, databaseUrl }`. `databaseUrl` set selects the Postgres backend (Neon); otherwise the file backend is used with `runsDir` and `tenantStorePath`. Owner-named in the intake (`createStore`). Provided by the storage-contract-and-factory plan (not yet in tree).
   - **Naming conflict to resolve before execution:** `s3-neon-data-billing/server-wiring-data-migration/flat-file-migration-script.md` line 43 names the same factory `createStorage({ databaseUrl })`. Resolution used here: the factory exports `createStore` (owner decision) AND `createStorage` as an alias of the same function, so the migration plan keeps working. The migration plan's options object must also accept `runsDir` and `tenantStorePath`; that is recorded as an open item in the Outputs section below.
2. **`orchestrator/money-micros.js`** (money-pricing-audit plan) exports `usdToMicros(usd)` (`Math.round(usd * 1000000)`, throws on non-finite), `microsToUsd(micros)` (`micros / 1000000`), `isMicros(value)`.
3. **Storage contract methods** (storage-interface-file-backend plan, Task 1 `interface.js`):
   - `ledger.creditWallet(ctx, { amountMicros, stripeRef, idemKey })` -> `{ balanceMicros }`; a repeated `idemKey` for the same tenant is a no-op.
   - `ledger.balanceOf(ctx)` -> integer micros.
   - `ledger.readLedger(ctx)` -> rows for this tenant only, each row keeps the `idem_key` field.
   - `tenants.resolveTenantByStripeCustomer(customerId)` -> ctx or `null`.
   - `tenants.setTier(ctx, { status, subscription })`.
   - `tenants.upsertStripeCustomer(ctx, customerId)` (used by tests only).
   - **`tenants.customerIdFor(ctx)` -> string or `null`.** NOT in the current contract summary. The storage-interface plan must add it to `TENANT_METHODS`. The flat-file `tenant-store.js` already has `customerIdFor(tenantId)`, so the file backend wraps it. Task 0 gates on this: if `customerIdFor` is absent from `interface.js`, STOP and send the gap back to the storage-interface plan.
4. **`orchestrator/tenant-scope.js`** exports `createTenantContext(tenantId)` (throws `TenantScopeError` on unsafe slugs). Already on the branch.
5. **Canonical `orchestrator/server.js`** (server-consolidation plan, section 1). It may land first. If it has, rebase: keep its JWKS, static, and health changes and touch only the `buildDeps`, `createServer`, and `start` pieces owned here. If the file still contains `createTenantStore` and `stubAdapters`, apply Task 7 directly.

### Outputs this plan provides

- `buildDeps(env)` in `orchestrator/server.js` is ASYNC and returns `{ apiRouter, webhookHandler, store }`. Exactly one `createStore` call per process. `start(env)` is async.
- `handleStripeEvent(event, { store })` in `orchestrator/stripe-webhook.js` is async. Credits use `event.id` as `idemKey`. Returns `{ action: 'credited', tenantId, amountUsd, balanceMicros }`, `{ action: 'tier_updated', tenantId, status }`, or `{ action: 'ignored', ... }`.
- `createStripeWebhookHandler({ adapter, store })` in `orchestrator/stripe-webhook-endpoint.js`. Signature check unchanged (400 on bad signature, no store access).
- `createServices({ runsDir, config, adapters, stripeAdapter, store, runExecutor, runResumer, idGen })`. `getWallet`, `createTopUp` are async. `listRuns`, `getRun`, `startRun`, `resumeRun` keep their current behavior.
- `createTopUp(ctx, { amountUsd, requestId? })`. `requestId` is an optional client idempotency token. It only builds the PaymentIntent idempotency key.
- `grantTrialCredit(store, ctx, { trialUsd })` and `evaluateTrialEligibility(store, ctx, flags)` in `orchestrator/trial-credit.js`, both async.
- `orchestrator/runs-estimator.js` gains pure helpers `avgRunCostFromRows(rows, fleetDefaultRunCost)` and `runsRemainingFrom(balanceUsd, avgRunCostUsd)`. Its existing `avgRunCost` and `runsRemaining` exports keep their signatures so `runs-estimator.test.js` stays green.
- `orchestrator/api-router.js` is NOT changed in production code. It already awaits services. Task 6 adds a regression test only.

### Explicit non-goals

- No Postgres code here. The store is consumed through the contract only.
- `server/index.js` and its `TENANT_MAP` are out of scope and are NOT edited (owner decision). Task 0 and Task 7 assert that `orchestrator/server.js` has no `TENANT_MAP` reference.
- `orchestrator/wallet.js` and `orchestrator/tenant-store.js` are not edited. They remain the file backend's internals.
- No change to auth (`jwt-verify.js`), CORS, or rate limits. Those belong to sections 1 and 2.

### Files touched (exact)

Modify:
- `orchestrator/server.js`
- `orchestrator/stripe-webhook.js`
- `orchestrator/stripe-webhook-endpoint.js`
- `orchestrator/services.js`
- `orchestrator/trial-credit.js`
- `orchestrator/runs-estimator.js` (discovered: `runsRemaining` calls the sync `wallet.balanceOf`, which services must not use)
- `orchestrator/test/stripe-webhook.test.js`
- `orchestrator/test/stripe-webhook-endpoint.test.js`
- `orchestrator/test/services.test.js`
- `orchestrator/test/trial-credit.test.js`
- `orchestrator/test/api-router.test.js` (regression test only; `api-router.js` itself is unchanged)
- `orchestrator/test/webhook-credit-integration.test.js` (discovered: drives the old flat-file wallet and `createTenantStore`; must move to the store or it breaks)
- `orchestrator/test/runs-estimator.test.js` (add pure-helper tests only)

Create:
- `orchestrator/test/server-wiring.test.js`

Not touched: `orchestrator/api-router.js`, `orchestrator/wallet.js`, `orchestrator/tenant-store.js`, `orchestrator/storage/*`, `server/index.js`.

---

## Task 0: Preflight

**Files:** none modified.

- [ ] **Step 1: Confirm the storage factory and money helpers exist**

Run:
```bash
cd E:/repos/AALS && node -e "const s=require('./orchestrator/storage'); if(typeof s.createStore!=='function'){console.error('MISSING createStore');process.exit(1);} const m=require('./orchestrator/money-micros'); for (const k of ['usdToMicros','microsToUsd','isMicros']) { if(typeof m[k]!=='function'){console.error('MISSING '+k);process.exit(1);} } console.log('preflight ok');"
```
Expected output: `preflight ok`. If the process exits with `MISSING ...` or `Cannot find module`, STOP. The storage-factory and money-pricing-audit plans must be executed first. Do not create these modules here.

- [ ] **Step 2: Confirm `customerIdFor` is in the storage contract**

Run:
```bash
cd E:/repos/AALS && grep -n "customerIdFor" orchestrator/storage/interface.js
```
Expected: at least one match inside `TENANT_METHODS`. If there is no match, STOP and report the gap to the storage-interface plan.

- [ ] **Step 3: Confirm the micro debit field name**

Run:
```bash
cd E:/repos/AALS && grep -n "marked_up_price" orchestrator/storage/*.js orchestrator/wallet.js orchestrator/tenant-ledger.js 2>/dev/null
```
Record which field the micro-native debit row uses (expected `marked_up_price_micros`). Task 4 uses that exact name. If the name differs, substitute it in Task 4 Step 3 and in the Task 4 test before running.

- [ ] **Step 4: Confirm no TENANT_MAP in the canonical server**

Run:
```bash
cd E:/repos/AALS && grep -n "TENANT_MAP" orchestrator/server.js; echo "exit=$?"
```
Expected: no matching lines, `exit=1`. Note that `TENANT_MAP` lives only in `server/index.js`, which is out of scope.

- [ ] **Step 5: Record the baseline test state**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook.test.js orchestrator/test/stripe-webhook-endpoint.test.js orchestrator/test/services.test.js orchestrator/test/trial-credit.test.js orchestrator/test/api-router.test.js orchestrator/test/webhook-credit-integration.test.js orchestrator/test/runs-estimator.test.js 2>&1 | tail -n 15
```
Expected: `Tests: ... passed`, zero failures. Record the total count. If anything is red before any edit, STOP and report it; do not fix unrelated failures inside this plan.

- [ ] **Step 6: List the test names to port**

Run:
```bash
cd E:/repos/AALS && grep -n "^test(\|^describe(\|^  test(" orchestrator/test/services.test.js orchestrator/test/webhook-credit-integration.test.js orchestrator/test/trial-credit.test.js orchestrator/test/stripe-webhook.test.js
```
Every test name in this output must still exist after the rewrite, either verbatim or as an equivalent async version. Do not drop cases silently. The `services.test.js` names known at authoring time are: `getWallet derives balance and runs-remaining`, `createTopUp rejects below the minimum top-up`, `createTopUp calls the Stripe adapter for the mapped customer`, `listRuns and getRun read tenant-scoped snapshots`, `getRun/listRuns fall back to cost-report finalState`, `startRun fires the injected executor`.

---

## Task 1: Stripe webhook core on the store (TDD)

**Files:**
- Modify: `orchestrator/stripe-webhook.js`
- Modify: `orchestrator/test/stripe-webhook.test.js`

- [ ] **Step 1: Write the failing tests**

Replace the full contents of `orchestrator/test/stripe-webhook.test.js` with:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { handleStripeEvent } = require('../stripe-webhook');
const { createStore } = require('../storage');
const { createTenantContext } = require('../tenant-scope');

const tenant = createTenantContext('tenant-a');

async function makeStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-webhook-'));
  const store = await createStore({
    runsDir: dir,
    tenantStorePath: path.join(dir, 'tenant-store.json'),
  });
  await store.tenants.upsertStripeCustomer(tenant, 'cus_a');
  return store;
}

function topupEvent(id, customer, cents) {
  return {
    id,
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: 'pi_' + id,
        customer,
        amount_received: cents,
        metadata: { kind: 'topup' },
      },
    },
  };
}

describe('handleStripeEvent (store-backed)', () => {
  test('a topup credits the tenant keyed on the event id, in micro-dollars', async () => {
    const store = await makeStore();
    const out = await handleStripeEvent(topupEvent('evt_1', 'cus_a', 2500), { store });
    expect(out).toMatchObject({ action: 'credited', tenantId: 'tenant-a', amountUsd: 25 });
    expect(await store.ledger.balanceOf(tenant)).toBe(25000000);
    const rows = await store.ledger.readLedger(tenant);
    expect(rows.some(r => r.idem_key === 'evt_1')).toBe(true);
  });

  test('a replayed event id leaves the balance unchanged', async () => {
    const store = await makeStore();
    await handleStripeEvent(topupEvent('evt_r', 'cus_a', 1000), { store });
    const before = await store.ledger.balanceOf(tenant);
    await handleStripeEvent(topupEvent('evt_r', 'cus_a', 1000), { store });
    expect(await store.ledger.balanceOf(tenant)).toBe(before);
    expect(before).toBe(10000000);
  });

  test('a distinct event id credits again', async () => {
    const store = await makeStore();
    await handleStripeEvent(topupEvent('evt_a', 'cus_a', 1000), { store });
    await handleStripeEvent(topupEvent('evt_b', 'cus_a', 1000), { store });
    expect(await store.ledger.balanceOf(tenant)).toBe(20000000);
  });

  test('amount_received falls back to amount when absent', async () => {
    const store = await makeStore();
    const evt = topupEvent('evt_f', 'cus_a', undefined);
    evt.data.object.amount = 700;
    await handleStripeEvent(evt, { store });
    expect(await store.ledger.balanceOf(tenant)).toBe(7000000);
  });

  test('fails closed on a missing or NaN amount and credits nothing', async () => {
    const store = await makeStore();
    const evt = topupEvent('evt_nan', 'cus_a', undefined);
    await expect(handleStripeEvent(evt, { store })).rejects.toThrow(/cents/);
    evt.data.object.amount_received = NaN;
    await expect(handleStripeEvent(evt, { store })).rejects.toThrow(/cents/);
    expect(await store.ledger.balanceOf(tenant)).toBe(0);
  });

  test('an unmapped customer throws (fail closed) and credits nothing', async () => {
    const store = await makeStore();
    await expect(handleStripeEvent(topupEvent('evt_x', 'cus_unknown', 500), { store }))
      .rejects.toThrow(/no tenant resolved/);
    expect(await store.ledger.balanceOf(tenant)).toBe(0);
  });

  test('a non-topup payment_intent is ignored', async () => {
    const store = await makeStore();
    const evt = topupEvent('evt_n', 'cus_a', 500);
    evt.data.object.metadata = { kind: 'other' };
    const out = await handleStripeEvent(evt, { store });
    expect(out.action).toBe('ignored');
    expect(await store.ledger.balanceOf(tenant)).toBe(0);
  });

  test('customer.subscription events set the tier through the store', async () => {
    const store = await makeStore();
    const out = await handleStripeEvent(
      { id: 'evt_s', type: 'customer.subscription.updated', data: { object: { customer: 'cus_a', status: 'active' } } },
      { store }
    );
    expect(out).toMatchObject({ action: 'tier_updated', tenantId: 'tenant-a', status: 'active' });
    expect((await store.tenants.tierOf(tenant)).status).toBe('active');
  });

  test('requires a store with ledger and tenants', async () => {
    await expect(handleStripeEvent(topupEvent('e', 'cus_a', 1), {})).rejects.toThrow(/store/);
  });

  test('rejects an event without a string id or type', async () => {
    const store = await makeStore();
    await expect(handleStripeEvent({ type: 'x' }, { store })).rejects.toThrow(/id/);
    await expect(handleStripeEvent({ id: 'e' }, { store })).rejects.toThrow(/type/);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook.test.js 2>&1 | tail -n 25
```
Expected: FAIL. The old `handleStripeEvent` is synchronous and reads `deps.wallet`, so the store-backed cases fail with `store with ledger and tenants is required` or `TypeError`.

- [ ] **Step 3: Replace `orchestrator/stripe-webhook.js` with the store-backed version**

Overwrite the file with exactly this content:

```js
'use strict';

// Billing-integrity core. Receives an ALREADY-VERIFIED Stripe event (signature
// verification happens at the HTTP edge) and acts on it:
//   - credits the tenant wallet on a successful top-up payment_intent;
//   - records the subscription tier on customer.subscription.* events.
// The credit is keyed on the Stripe EVENT id (idemKey = event.id), so a replayed
// delivery leaves the balance unchanged. Fail closed: an unmapped customer throws
// so the endpoint returns 500 and Stripe retries. Stripe amounts are integer
// cents; 1 cent is exactly 10000 micro-dollars, so no float math happens here.

const { microsToUsd } = require('./money-micros');

function centsToMicros(cents) {
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error('stripe amount must be a positive integer number of cents (fail closed)');
  }
  return cents * 10000;
}

async function handleStripeEvent(event, { store } = {}) {
  if (!event || typeof event.id !== 'string' || event.id.length === 0) {
    throw new Error('stripe event is missing a string id');
  }
  if (typeof event.type !== 'string' || event.type.length === 0) {
    throw new Error('stripe event is missing a string type');
  }
  if (!store || !store.ledger || !store.tenants) {
    throw new Error('store with ledger and tenants is required');
  }

  const object = (event.data && event.data.object) || {};

  if (event.type === 'payment_intent.succeeded') {
    if (!object.metadata || object.metadata.kind !== 'topup') {
      return { action: 'ignored', reason: 'non-topup payment_intent' };
    }

    const tenant = await store.tenants.resolveTenantByStripeCustomer(object.customer);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for topup payment_intent customer (fail closed): ' +
          JSON.stringify(object.customer)
      );
    }

    const cents = object.amount_received != null ? object.amount_received : object.amount;
    const amountMicros = centsToMicros(cents);

    const { balanceMicros } = await store.ledger.creditWallet(tenant, {
      amountMicros,
      stripeRef: object.id,
      idemKey: event.id,
    });

    return {
      action: 'credited',
      tenantId: tenant.tenantId,
      amountUsd: microsToUsd(amountMicros),
      balanceMicros,
    };
  }

  if (event.type.indexOf('customer.subscription.') === 0) {
    const tenant = await store.tenants.resolveTenantByStripeCustomer(object.customer);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for subscription event customer (fail closed): ' +
          JSON.stringify(object.customer)
      );
    }

    await store.tenants.setTier(tenant, { status: object.status, subscription: object });

    return { action: 'tier_updated', tenantId: tenant.tenantId, status: object.status };
  }

  return { action: 'ignored', reason: 'unhandled type', type: event.type };
}

module.exports = { handleStripeEvent, centsToMicros };
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook.test.js 2>&1 | tail -n 25
```
Expected: `Tests: 10 passed, 10 total`. Verify the actual output lines; do not accept exit 0 alone.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/stripe-webhook.js orchestrator/test/stripe-webhook.test.js && git commit -m "feat(billing): credit Stripe topups through the store keyed on event id" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Stripe HTTP edge on the store (TDD)

**Files:**
- Modify: `orchestrator/stripe-webhook-endpoint.js`
- Modify: `orchestrator/test/stripe-webhook-endpoint.test.js`

- [ ] **Step 1: Write the failing tests**

Replace the full contents of `orchestrator/test/stripe-webhook-endpoint.test.js` with:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');
const { createStore } = require('../storage');
const { createTenantContext } = require('../tenant-scope');

const tenant = createTenantContext('tenant-a');

async function makeStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-endpoint-'));
  const store = await createStore({ runsDir: dir, tenantStorePath: path.join(dir, 'tenant-store.json') });
  await store.tenants.upsertStripeCustomer(tenant, 'cus_a');
  return store;
}

function adapterFor(event) {
  return {
    verifyWebhook: jest.fn((raw, sig) => {
      if (sig !== 'good') throw new Error('No signatures found matching the expected signature');
      return event;
    }),
  };
}

function topup(id, cents, customer = 'cus_a') {
  return {
    id,
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_' + id, customer, amount_received: cents, metadata: { kind: 'topup' } } },
  };
}

test('validates required deps', async () => {
  const store = await makeStore();
  expect(() => createStripeWebhookHandler({ store })).toThrow(/verifyWebhook/);
  expect(() => createStripeWebhookHandler({ adapter: { verifyWebhook() {} } })).toThrow(/store/);
});

test('a valid signature + topup event credits the wallet and returns 200', async () => {
  const store = await makeStore();
  const handler = createStripeWebhookHandler({ adapter: adapterFor(topup('evt_ok', 2000)), store });
  const out = await handler('{}', 'good');
  expect(out.status).toBe(200);
  expect(out.body).toMatchObject({ action: 'credited', tenantId: 'tenant-a' });
  expect(await store.ledger.balanceOf(tenant)).toBe(20000000);
});

test('a bad signature returns 400 and never touches the store', async () => {
  const store = await makeStore();
  const spy = jest.spyOn(store.ledger, 'creditWallet');
  const handler = createStripeWebhookHandler({ adapter: adapterFor(topup('evt_bad', 2000)), store });
  const out = await handler('{}', 'forged');
  expect(out.status).toBe(400);
  expect(spy).not.toHaveBeenCalled();
  expect(await store.ledger.balanceOf(tenant)).toBe(0);
});

test('a verified event whose tenant cannot be resolved returns 500 (Stripe retries)', async () => {
  const store = await makeStore();
  const handler = createStripeWebhookHandler({ adapter: adapterFor(topup('evt_u', 2000, 'cus_nope')), store });
  const out = await handler('{}', 'good');
  expect(out.status).toBe(500);
  expect(await store.ledger.balanceOf(tenant)).toBe(0);
});

test('a replayed delivery credits only once (idempotent on event id)', async () => {
  const store = await makeStore();
  const handler = createStripeWebhookHandler({ adapter: adapterFor(topup('evt_rep', 1500)), store });
  await handler('{}', 'good');
  const after1 = await store.ledger.balanceOf(tenant);
  const second = await handler('{}', 'good');
  expect(second.status).toBe(200);
  expect(await store.ledger.balanceOf(tenant)).toBe(after1);
  expect(after1).toBe(15000000);
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook-endpoint.test.js 2>&1 | tail -n 25
```
Expected: FAIL on `validates required deps` (the old code does not throw on a missing store) and the credit cases (the old code requires `wallet`).

- [ ] **Step 3: Replace `orchestrator/stripe-webhook-endpoint.js`**

Overwrite the file with exactly this content:

```js
'use strict';

// Stripe webhook HTTP edge. Verifies the Stripe signature over the RAW request
// body via the injected adapter, then dispatches the VERIFIED event to
// handleStripeEvent with the single process-wide store. Framework-agnostic: the
// caller MUST pass the raw, unparsed body (a re-serialized body fails verification).
//
// Returns { status, body }:
//   400 -> bad or invalid signature; the event is not trusted, do NOT retry.
//   500 -> verified but processing failed (e.g. unresolved tenant); Stripe retries.
//          The retry is safe because the credit is idempotent on the event id.
//   200 -> handled.

const { handleStripeEvent } = require('./stripe-webhook');

function createStripeWebhookHandler({ adapter, store } = {}) {
  if (!adapter || typeof adapter.verifyWebhook !== 'function') {
    throw new Error('adapter with verifyWebhook is required');
  }
  if (!store || !store.ledger || !store.tenants) {
    throw new Error('store with ledger and tenants is required');
  }

  return async function handleWebhookRequest(rawBody, signatureHeader) {
    let event;
    try {
      event = adapter.verifyWebhook(rawBody, signatureHeader);
    } catch (err) {
      return { status: 400, body: { error: 'invalid signature', detail: err.message } };
    }
    try {
      const result = await handleStripeEvent(event, { store });
      return { status: 200, body: result };
    } catch (err) {
      return { status: 500, body: { error: 'processing failed', detail: err.message } };
    }
  };
}

module.exports = { createStripeWebhookHandler };
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook-endpoint.test.js orchestrator/test/stripe-webhook.test.js 2>&1 | tail -n 25
```
Expected: `Tests: 15 passed, 15 total` (5 endpoint plus 10 core). Check the printed count.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/stripe-webhook-endpoint.js orchestrator/test/stripe-webhook-endpoint.test.js && git commit -m "feat(billing): route verified Stripe events through the store-backed handler" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Trial credit on the store with a deterministic idem key (TDD)

**Files:**
- Modify: `orchestrator/trial-credit.js`
- Modify: `orchestrator/test/trial-credit.test.js`

- [ ] **Step 1: Write the failing tests**

Replace the full contents of `orchestrator/test/trial-credit.test.js` with:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { evaluateTrialEligibility, grantTrialCredit } = require('../trial-credit');
const { createStore } = require('../storage');
const { createTenantContext } = require('../tenant-scope');

const acme = createTenantContext('tenant-a');
const OK = { googleVerified: true, cardValidated: true };

async function makeStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trial-'));
  return createStore({ runsDir: dir, tenantStorePath: path.join(dir, 'tenant-store.json') });
}

test('eligible only when google-verified AND card-validated AND no prior trial', async () => {
  const store = await makeStore();
  expect(await evaluateTrialEligibility(store, acme, OK)).toEqual({ eligible: true, reason: 'eligible' });
  expect(await evaluateTrialEligibility(store, acme, { googleVerified: false, cardValidated: true }))
    .toEqual({ eligible: false, reason: 'google_unverified' });
  expect(await evaluateTrialEligibility(store, acme, { googleVerified: true, cardValidated: false }))
    .toEqual({ eligible: false, reason: 'card_unvalidated' });
});

test('a Sybil cannot farm trial credit: a second grant credits nothing', async () => {
  const store = await makeStore();
  await grantTrialCredit(store, acme, { trialUsd: 5 });
  await grantTrialCredit(store, acme, { trialUsd: 5 });
  expect(await store.ledger.balanceOf(acme)).toBe(5000000);
});

test('the trial grant uses the deterministic per-tenant idem key', async () => {
  const store = await makeStore();
  await grantTrialCredit(store, acme, { trialUsd: 5 });
  const rows = await store.ledger.readLedger(acme);
  expect(rows.some(r => r.idem_key === 'trial:tenant-a')).toBe(true);
});

test('after a grant, eligibility reports trial_already_granted directly', async () => {
  const store = await makeStore();
  await grantTrialCredit(store, acme, { trialUsd: 5 });
  expect(await evaluateTrialEligibility(store, acme, OK))
    .toEqual({ eligible: false, reason: 'trial_already_granted' });
});

test('grantTrialCredit throws when trialUsd is missing or non-positive', async () => {
  const store = await makeStore();
  await expect(grantTrialCredit(store, acme, {})).rejects.toThrow(/trialUsd/);
  await expect(grantTrialCredit(store, acme, { trialUsd: 0 })).rejects.toThrow(/trialUsd/);
  await expect(grantTrialCredit(store, acme, { trialUsd: -1 })).rejects.toThrow(/trialUsd/);
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/trial-credit.test.js 2>&1 | tail -n 25
```
Expected: FAIL. The old functions take `baseRunsDir` as the first argument, so the store-first calls fail.

- [ ] **Step 3: Replace `orchestrator/trial-credit.js`**

Overwrite the file with exactly this content:

```js
'use strict';

// Trial credit. Anti-Sybil by construction: the grant credits the wallet with a
// deterministic per-tenant idem key, so a replay (re-running the signup flow)
// credits zero. Eligibility is fail-closed. Every read and write goes through the
// single store instance; the amount is converted to integer micro-dollars once here.

const { usdToMicros } = require('./money-micros');

function trialIdemKey(tenantId) {
  return 'trial:' + tenantId;
}

async function hasPriorTrial(store, tenantContext) {
  const rows = await store.ledger.readLedger(tenantContext);
  return rows.some(row => row && row.idem_key === trialIdemKey(tenantContext.tenantId));
}

async function evaluateTrialEligibility(store, tenantContext, { googleVerified, cardValidated } = {}) {
  if (googleVerified !== true) return { eligible: false, reason: 'google_unverified' };
  if (cardValidated !== true) return { eligible: false, reason: 'card_unvalidated' };
  if (await hasPriorTrial(store, tenantContext)) return { eligible: false, reason: 'trial_already_granted' };
  return { eligible: true, reason: 'eligible' };
}

// Idempotent grant: the ledger no-ops a repeated idem key, so a second call adds nothing.
async function grantTrialCredit(store, tenantContext, { trialUsd } = {}) {
  if (typeof trialUsd !== 'number' || !Number.isFinite(trialUsd) || trialUsd <= 0) {
    throw new Error('trialUsd must be a finite number > 0');
  }
  return store.ledger.creditWallet(tenantContext, {
    amountMicros: usdToMicros(trialUsd),
    stripeRef: null,
    idemKey: trialIdemKey(tenantContext.tenantId),
  });
}

module.exports = { evaluateTrialEligibility, grantTrialCredit };
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/trial-credit.test.js 2>&1 | tail -n 15
```
Expected: `Tests: 5 passed, 5 total`. If the `idem_key` row assertion fails, the file backend is not preserving the field; STOP and report to the storage-interface plan rather than changing the test.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/trial-credit.js orchestrator/test/trial-credit.test.js && git commit -m "feat(billing): grant trial credit through the store with deterministic idem key" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Pure runs-estimator helpers so services stop using sync wallet reads (TDD)

**Files:**
- Modify: `orchestrator/runs-estimator.js`
- Modify: `orchestrator/test/runs-estimator.test.js`

- [ ] **Step 1: Write the failing tests**

Append these tests to the end of `orchestrator/test/runs-estimator.test.js` (keep the existing tests unchanged; add the require line at the top of the file only if the helpers are not already imported):

```js
const { avgRunCostFromRows, runsRemainingFrom } = require('../runs-estimator');

describe('pure estimator helpers (store-fed)', () => {
  test('avgRunCostFromRows falls back to the fleet default with no attributable runs', () => {
    expect(avgRunCostFromRows([], 0.5)).toBe(0.5);
    expect(avgRunCostFromRows([{ kind: 'credit', amount_usd: 10 }], 0.5)).toBe(0.5);
  });

  test('avgRunCostFromRows averages per-run debit totals', () => {
    const rows = [
      { kind: 'debit', run_id: 'r1', marked_up_price_usd: 1 },
      { kind: 'debit', run_id: 'r1', marked_up_price_usd: 1 },
      { kind: 'debit', run_id: 'r2', marked_up_price_usd: 4 },
    ];
    expect(avgRunCostFromRows(rows, 0.5)).toBe(3);
  });

  test('avgRunCostFromRows reads micro-native debit rows', () => {
    const rows = [{ kind: 'debit', run_id: 'm1', marked_up_price_micros: 2000000 }];
    expect(avgRunCostFromRows(rows, 0.5)).toBe(2);
  });

  test('runsRemainingFrom floors balance over average and guards zero', () => {
    expect(runsRemainingFrom(10, 3)).toBe(3);
    expect(runsRemainingFrom(10, 0)).toBe(0);
    expect(runsRemainingFrom(0, 3)).toBe(0);
    expect(runsRemainingFrom(-1, 3)).toBe(0);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/runs-estimator.test.js 2>&1 | tail -n 20
```
Expected: FAIL with `avgRunCostFromRows is not a function` or equivalent for the new cases. The existing cases remain as before.

- [ ] **Step 3: Edit `orchestrator/runs-estimator.js`**

Replace the file contents with:

```js
'use strict';

// ADR-022 Metered Reseller Billing -- Phase 10 Task 3b.
// "Runs remaining" is NOT a stored counter; it is a DERIVED estimate:
// floor(wallet_balance / avg_run_cost). The pure helpers take rows and a balance
// from the store; the legacy wrappers keep the flat-file call shape for callers
// that still pass baseRunsDir.

const { balanceOf } = require('./wallet');
const { readTenantLedger } = require('./tenant-ledger');
const { round2, isFiniteNumber } = require('./money-math');

function debitCostUsd(row) {
  if (Number.isSafeInteger(row.marked_up_price_micros)) return row.marked_up_price_micros / 1000000;
  return Number(row.marked_up_price_usd) || 0;
}

function avgRunCostFromRows(rows, fleetDefaultRunCost) {
  if (!isFiniteNumber(fleetDefaultRunCost) || fleetDefaultRunCost < 0) {
    throw new Error('fleetDefaultRunCost must be a finite number >= 0');
  }

  const perRunCost = new Map();
  for (const row of rows) {
    if (!row || row.kind !== 'debit') continue;
    const runId = row.run_id;
    if (typeof runId !== 'string' || runId.length === 0) continue;
    perRunCost.set(runId, (perRunCost.get(runId) || 0) + debitCostUsd(row));
  }

  if (perRunCost.size === 0) {
    return round2(fleetDefaultRunCost);
  }

  let total = 0;
  for (const cost of perRunCost.values()) {
    total += cost;
  }
  return round2(total / perRunCost.size);
}

function runsRemainingFrom(balanceUsd, avgRunCostUsd) {
  if (avgRunCostUsd <= 0) return 0;
  if (balanceUsd <= 0) return 0;
  return Math.floor(balanceUsd / avgRunCostUsd);
}

function avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost) {
  return avgRunCostFromRows(readTenantLedger(baseRunsDir, tenantContext), fleetDefaultRunCost);
}

function runsRemaining(baseRunsDir, tenantContext, fleetDefaultRunCost) {
  return runsRemainingFrom(
    balanceOf(baseRunsDir, tenantContext),
    avgRunCost(baseRunsDir, tenantContext, fleetDefaultRunCost)
  );
}

module.exports = {
  avgRunCost,
  runsRemaining,
  avgRunCostFromRows,
  runsRemainingFrom,
};
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/runs-estimator.test.js 2>&1 | tail -n 15
```
Expected: all tests pass, including the original ones. Confirm the count matches the pre-edit count plus 4.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/runs-estimator.js orchestrator/test/runs-estimator.test.js && git commit -m "refactor(billing): derive runs-remaining from store-fed pure helpers" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Services on the store, top-up idem key reconciled (TDD)

**Files:**
- Modify: `orchestrator/services.js`
- Modify: `orchestrator/test/services.test.js`

- [ ] **Step 1: Write the failing tests**

Replace the full contents of `orchestrator/test/services.test.js` with the following. It ports all six cases from Task 0 Step 6. The run-snapshot cases keep their original bodies from the existing file: copy them verbatim, replacing only the `createServices` call shape shown in the helper below.

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createServices } = require('../services');
const { createStore } = require('../storage');
const { createTenantContext } = require('../tenant-scope');
const { usdToMicros } = require('../money-micros');
const { writeSnapshot } = require('../snapshot');

const tenant = createTenantContext('tenant-a');

async function setup(overrides = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-svc-'));
  const store = await createStore({ runsDir, tenantStorePath: path.join(runsDir, 'tenant-store.json') });
  await store.tenants.upsertStripeCustomer(tenant, 'cus_a');
  const stripeAdapter = {
    createTopUp: jest.fn(async args => ({ paymentIntentId: 'pi_x', ...args })),
  };
  const services = createServices({
    runsDir,
    config: { minTopUpUsd: 5, defaultCapUsd: 5, fleetDefaultRunCost: 0.5, stripeTestPaymentMethod: 'pm_card_visa' },
    adapters: {},
    stripeAdapter,
    store,
    runExecutor: jest.fn(async () => {}),
    runResumer: jest.fn(async () => {}),
    idGen: () => 'gen-1',
    ...overrides,
  });
  return { services, store, runsDir, stripeAdapter };
}

test('getWallet derives balance and runs-remaining from the store', async () => {
  const { services, store } = await setup();
  await store.ledger.creditWallet(tenant, { amountMicros: usdToMicros(20), idemKey: 'seed-1' });
  const wallet = await services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(20);
  expect(wallet.avgRunCostUsd).toBe(0.5);
  expect(wallet.runsRemaining).toBe(40);
});

test('createTopUp rejects below the minimum top-up', async () => {
  const { services } = await setup();
  await expect(services.createTopUp(tenant, { amountUsd: 1 })).rejects.toThrow(/minimum/);
});

test('createTopUp calls the Stripe adapter for the mapped customer and never credits the wallet', async () => {
  const { services, store, stripeAdapter } = await setup();
  await services.createTopUp(tenant, { amountUsd: 10, requestId: 'req-1' });
  expect(stripeAdapter.createTopUp).toHaveBeenCalledWith(expect.objectContaining({
    customerId: 'cus_a',
    amountUsd: 10,
    idemKey: 'topup:tenant-a:10:req-1',
  }));
  expect(await store.ledger.balanceOf(tenant)).toBe(0);
});

test('createTopUp without requestId uses a generated idem key for the PaymentIntent only', async () => {
  const { services, stripeAdapter } = await setup();
  await services.createTopUp(tenant, { amountUsd: 10 });
  expect(stripeAdapter.createTopUp.mock.calls[0][0].idemKey).toBe('topup:tenant-a:10:gen-1');
});

test('createTopUp rejects an unsafe requestId', async () => {
  const { services, stripeAdapter } = await setup();
  await expect(services.createTopUp(tenant, { amountUsd: 10, requestId: '../x' })).rejects.toThrow(/requestId/);
  expect(stripeAdapter.createTopUp).not.toHaveBeenCalled();
});

test('createTopUp fails when no customer is mapped', async () => {
  const { services, store } = await setup();
  const other = createTenantContext('tenant-b');
  await expect(services.createTopUp(other, { amountUsd: 10 })).rejects.toThrow(/no Stripe customer/);
});

test('listRuns and getRun read tenant-scoped snapshots', async () => {
  const { services, runsDir } = await setup();
  writeSnapshot(path.join(runsDir, 'tenant-a'), 'run-1', { runId: 'run-1', state: 'QA_RUNNING', reason: null });
  expect(services.listRuns(tenant).runs.map(r => r.runId)).toContain('run-1');
  expect(services.getRun(tenant, 'run-1')).toMatchObject({ runId: 'run-1', state: 'QA_RUNNING', found: true });
});

test('startRun fires the injected executor with the base runsDir + tenantContext and returns a runId', async () => {
  const { services, runsDir } = await setup();
  const out = services.startRun(tenant, { prompt: 'hi' });
  expect(out.runId).toBe('gen-1');
  expect(out.state).toBe('INPUT_RUNNING');
});
```

Note on the snapshot test: `writeSnapshot` signature is `(dir, runId, snapshot)` per `orchestrator/snapshot.js`. Before running, Step 2 confirms it. If the existing `services.test.js` snapshot and cost-report-fallback bodies differ from the above, keep their original assertions and only change the `createServices` setup.

- [ ] **Step 2: Confirm the snapshot helper signature**

Run:
```bash
cd E:/repos/AALS && grep -n "function writeSnapshot" orchestrator/snapshot.js
```
Expected: `function writeSnapshot(...)` with the dir and runId first. If the parameter order differs, adjust the test call to match. Do not change `snapshot.js`.

- [ ] **Step 3: Run the tests and confirm they fail**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/services.test.js 2>&1 | tail -n 30
```
Expected: FAIL. `getWallet` is still sync and reads the flat-file wallet, and `createTopUp` uses the old tenant-store and does not accept `requestId`.

- [ ] **Step 4: Edit `orchestrator/services.js`**

Make these exact changes. Keep `readRunState`, `listRuns`, `getRun`, `startRun`, and `resumeRun` unchanged except where noted.

1. Replace the top `require` block (the three lines `const { balanceOf } = require('./wallet');`, `const { runsRemaining, avgRunCost } = require('./runs-estimator');`, and the snapshot require stays) with:

```js
const { round2 } = require('./money-math');
const { microsToUsd } = require('./money-micros');
const { avgRunCostFromRows, runsRemainingFrom } = require('./runs-estimator');
const { readSnapshot } = require('./snapshot');
```

2. Change the `createServices` parameter list: replace `tenantStore = null,` with `store = null,`.

3. Replace the `getWallet` function with:

```js
  async function getWallet(tenantContext) {
    const [balanceMicros, rows] = await Promise.all([
      store.ledger.balanceOf(tenantContext),
      store.ledger.readLedger(tenantContext),
    ]);
    const balanceUsd = round2(microsToUsd(balanceMicros));
    const avgRunCostUsd = avgRunCostFromRows(rows, fleetDefaultRunCost);
    return {
      balanceUsd,
      avgRunCostUsd,
      runsRemaining: runsRemainingFrom(balanceUsd, avgRunCostUsd),
    };
  }
```

4. Replace the `createTopUp` function with:

```js
  const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

  // Credits happen ONLY in the verified Stripe webhook (keyed on event.id). The
  // idem key built here dedupes the PaymentIntent request itself and never keys a
  // wallet credit. requestId is the client's retry token; absent it, a fresh key
  // is generated and no retry dedupe is promised.
  async function createTopUp(tenantContext, { amountUsd, requestId } = {}) {
    if (!Number.isFinite(amountUsd) || amountUsd < minTopUpUsd) {
      throw new Error('amountUsd must be a number >= the minimum top-up ($' + minTopUpUsd + ')');
    }
    if (!stripeAdapter || !store) {
      throw new Error('top-up requires a Stripe adapter and store at composition');
    }
    const customerId = await store.tenants.customerIdFor(tenantContext);
    if (!customerId) {
      throw new Error('no Stripe customer mapped for tenant (link the customer first)');
    }
    const key = requestId === undefined ? idGen() : requestId;
    if (typeof key !== 'string' || !REQUEST_ID.test(key)) {
      throw new Error('requestId must be 1-128 characters of [A-Za-z0-9_-]');
    }
    return stripeAdapter.createTopUp({
      customerId,
      amountUsd,
      paymentMethodId: stripeTestPaymentMethod,
      idemKey: 'topup:' + tenantContext.tenantId + ':' + amountUsd + ':' + key,
    });
  }
```

5. In the returned object, keep `{ getWallet, createTopUp, listRuns, getRun, startRun, resumeRun }`. No other changes.

- [ ] **Step 5: Run the tests and confirm they pass**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/services.test.js 2>&1 | tail -n 25
```
Expected: all services tests pass, `Tests: 8 passed` if the original snapshot and fallback cases were ported unchanged (6 listed plus the 2 ported fallback cases). Verify the printed count against Task 0 Step 6.

- [ ] **Step 6: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/services.js orchestrator/test/services.test.js && git commit -m "feat(billing): serve wallet and top-up from the store; top-up key dedupes PaymentIntent only" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: api-router regression test (no production change)

**Files:**
- Modify: `orchestrator/test/api-router.test.js`

- [ ] **Step 1: Add the regression test**

Append to `orchestrator/test/api-router.test.js`:

```js
test('an async service rejection maps to 500 and never escapes as an unhandled rejection', async () => {
  const { createApiRouter } = require('../api-router');
  const ok = async () => ({});
  const handle = createApiRouter({
    authenticate: () => ({ tenantContext: { tenantId: 'tenant-a' } }),
    services: {
      getWallet: async () => { throw new Error('store down'); },
      startRun: ok,
      getRun: ok,
      resumeRun: ok,
      listRuns: ok,
      createTopUp: ok,
    },
  });
  const out = await handle({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer t' } });
  expect(out.status).toBe(500);
  expect(out.body.detail).toBe('store down');
});
```

- [ ] **Step 2: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/api-router.test.js 2>&1 | tail -n 12
```
Expected: all tests pass including the new one. This test is green on first run by design: it pins existing behavior that the async rewire depends on.

- [ ] **Step 3: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/test/api-router.test.js && git commit -m "test(api): pin 500 mapping for async service rejections" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Compose one store in orchestrator/server.js (TDD)

**Files:**
- Modify: `orchestrator/server.js`
- Create: `orchestrator/test/server-wiring.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/server-wiring.test.js` with:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('../storage', () => {
  const real = jest.requireActual('../storage');
  return { ...real, createStore: jest.fn(real.createStore) };
});

const storage = require('../storage');
const { buildDeps } = require('../server');

test('buildDeps creates exactly one store and returns that same instance', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-wiring-'));
  const deps = await buildDeps({ AAL_RUNS_DIR: dir, JWT_SECRET: 'test-secret' });
  expect(storage.createStore).toHaveBeenCalledTimes(1);
  expect(deps.store).toBeDefined();
  expect(deps.store.kind).toBe('file');
  expect(typeof deps.apiRouter).toBe('function');
  expect(typeof deps.webhookHandler).toBe('function');
});

test('server.js has no TENANT_MAP path and no direct wallet or tenant-store wiring', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  expect(src).not.toMatch(/TENANT_MAP/);
  expect(src).not.toMatch(/createTenantStore/);
  expect(src).not.toMatch(/require\('\.\/wallet'\)/);
});
```

- [ ] **Step 2: Run and confirm failure**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/server-wiring.test.js 2>&1 | tail -n 25
```
Expected: FAIL. `buildDeps` is synchronous and returns no `store`, `createStore` is never called, and `server.js` still requires `createTenantStore` and `./wallet`.

- [ ] **Step 3: Edit `orchestrator/server.js`**

1. Replace these three requires at the top of the file:
   - remove `const { createTenantStore } = require('./tenant-store');`
   - remove `const wallet = require('./wallet');`
   - add `const { createStore } = require('./storage');` directly after `const { createServices } = require('./services');`

2. Replace the whole `buildDeps` function with:

```js
async function buildDeps(env = process.env) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const store = await createStore({
    runsDir,
    tenantStorePath: env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json'),
    databaseUrl: env.DATABASE_URL || null,
  });

  const authenticate = createJwtAuthenticator({
    secretOrPublicKey: env.JWT_SECRET || 'dev-insecure-secret',
    algorithms: [env.JWT_ALG || 'HS256'],
  }).authenticate;

  let stripeAdapter = null;
  if (env.STRIPE_SECRET_KEY) {
    const Stripe = require('stripe');
    stripeAdapter = createStripeAdapter(new Stripe(env.STRIPE_SECRET_KEY), {
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    });
  }

  const config = {
    fleetDefaultRunCost: Number(env.AAL_FLEET_DEFAULT_RUN_COST) || 0.5,
    minTopUpUsd: Number(env.AAL_MIN_TOPUP_USD) || 5,
    defaultCapUsd: Number(env.AAL_DEFAULT_CAP_USD) || 5,
    marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.5,
    walletConfig: {
      marginMultiplier: Number(env.AAL_MARGIN_MULTIPLIER) || 1.5,
      dailyCeilingUsd: Number(env.AAL_DAILY_CEILING_USD) || 0,
    },
    stripeTestPaymentMethod: env.STRIPE_TEST_PM || 'pm_card_visa',
  };

  const services = createServices({
    runsDir,
    config,
    adapters: stubAdapters(),
    stripeAdapter,
    store,
    runExecutor: executeRun,
    runResumer: resumeRun,
  });

  const apiRouter = createApiRouter({ authenticate, services });

  const webhookHandler = stripeAdapter
    ? createStripeWebhookHandler({ adapter: stripeAdapter, store })
    : async () => ({ status: 503, body: { error: 'stripe not configured (set STRIPE_SECRET_KEY)' } });

  return { apiRouter, webhookHandler, store };
}
```

3. Replace `start` and the entry guard with:

```js
async function start(env = process.env) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(await buildDeps(env));
  server.listen(port, () => console.log('[AAL] api listening on :' + port));
  return server;
}

if (require.main === module) {
  start().catch(err => {
    console.error('[AAL] startup failed: ' + err.message);
    process.exit(1);
  });
}

module.exports = { dispatch, buildDeps, createServer, start };
```

4. Leave `createServer`, `dispatch`, `CORS`, and `stubAdapters` unchanged.

- [ ] **Step 4: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/server-wiring.test.js 2>&1 | tail -n 15
```
Expected: `Tests: 2 passed, 2 total`. The `createStore` mock count must be exactly 1. If the count is 2 in the first test, a second `createStore` call exists somewhere in the module graph; find it with `grep -rn "createStore(" orchestrator --include=*.js` and remove the extra call.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/server.js orchestrator/test/server-wiring.test.js && git commit -m "feat(server): compose one storage-factory store for webhook, router and services" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Move the end-to-end webhook integration test to the store

**Files:**
- Modify: `orchestrator/test/webhook-credit-integration.test.js`

- [ ] **Step 1: Read the file and port it**

Read `orchestrator/test/webhook-credit-integration.test.js`. It currently builds `createTenantStore(path.join(runsDir, 'tenant-store.json'))` and checks balances with the flat-file wallet. Make exactly these changes and keep all three existing test names and their assertions:

- Replace the `createTenantStore` import with `const { createStore } = require('../storage');`.
- Build the fixture with `const store = await createStore({ runsDir, tenantStorePath: path.join(runsDir, 'tenant-store.json') });` inside each test (make the test callbacks `async`).
- Replace `store.linkCustomer(customerId, tenantId)` with `await store.tenants.upsertStripeCustomer(createTenantContext(tenantId), customerId)`.
- Replace `createStripeWebhookHandler({ adapter, baseRunsDir, resolveTenant: store.resolveTenant, wallet, setTier: store.setTier })` with `createStripeWebhookHandler({ adapter, store })`.
- Replace every `wallet.balanceOf(runsDir, ctx)` or flat-file balance read with `await store.ledger.balanceOf(ctx)` and convert every expected USD figure `N` to micros `N * 1000000`.
- Await the handler call wherever the handler is invoked.

Expected: no remaining reference to `createTenantStore`, `wallet`, or `baseRunsDir` in the file. Confirm with:
```bash
cd E:/repos/AALS && grep -n "createTenantStore\|baseRunsDir\|require('../wallet')" orchestrator/test/webhook-credit-integration.test.js; echo "exit=$?"
```
Expected: no matches, `exit=1`.

- [ ] **Step 2: Run and confirm green**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/webhook-credit-integration.test.js 2>&1 | tail -n 15
```
Expected: `Tests: 3 passed, 3 total`.

- [ ] **Step 3: Commit**

```bash
cd E:/repos/AALS && git add orchestrator/test/webhook-credit-integration.test.js && git commit -m "test(billing): run webhook integration against the store" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Full verification

**Files:** none modified.

- [ ] **Step 1: Run the affected suites**

Run:
```bash
cd E:/repos/AALS && npx jest orchestrator/test/stripe-webhook.test.js orchestrator/test/stripe-webhook-endpoint.test.js orchestrator/test/services.test.js orchestrator/test/trial-credit.test.js orchestrator/test/api-router.test.js orchestrator/test/webhook-credit-integration.test.js orchestrator/test/runs-estimator.test.js orchestrator/test/server-wiring.test.js 2>&1 | tail -n 30
```
Expected: `Test Suites: 8 passed, 8 total` and zero failed tests. Compare the test count to the Task 0 Step 5 baseline plus the new tests (10 core, 5 endpoint, 8 services, 5 trial, 1 api-router, 4 runs-estimator, 2 server-wiring, webhook integration unchanged count). Report any shortfall.

- [ ] **Step 2: Run the full suite**

Run:
```bash
cd E:/repos/AALS && npm test 2>&1 | tail -n 30
```
Expected: zero failing suites. If a suite outside this plan fails because it imported the old `handleStripeEvent`, `createStripeWebhookHandler` deps, `createTenantStore` in the server, or sync `getWallet`, fix that test to the store API in the same commit. Do not revert Tasks 1 to 8.

- [ ] **Step 3: Grep for leftover USD credit calls on the hosted path**

Run:
```bash
cd E:/repos/AALS && grep -n "creditWallet(\|balanceOf(\|createTenantStore\|resolveTenant\b" orchestrator/server.js orchestrator/stripe-webhook.js orchestrator/stripe-webhook-endpoint.js orchestrator/services.js orchestrator/trial-credit.js
```
Expected: matches only of the form `store.ledger.creditWallet(`, `store.ledger.balanceOf(`, and `runs-estimator`-free code. No match for `createTenantStore`, bare `resolveTenant`, or a `wallet.creditWallet(` call. Any other match is a defect.

- [ ] **Step 4: Confirm the scope boundaries**

Run:
```bash
cd E:/repos/AALS && git status --short server/ orchestrator/api-router.js orchestrator/wallet.js orchestrator/tenant-store.js; echo "---"; git diff --stat HEAD~8 -- orchestrator/server.js orchestrator/stripe-webhook.js orchestrator/stripe-webhook-endpoint.js orchestrator/services.js orchestrator/trial-credit.js orchestrator/runs-estimator.js
```
Expected: no status lines for `server/`, `api-router.js`, `wallet.js`, or `tenant-store.js` (out of scope and untouched). The diff stat lists only the six modified production files.

- [ ] **Step 5: Replay evidence**

The replay guarantee is covered by `orchestrator/test/stripe-webhook.test.js` ("a replayed event id leaves the balance unchanged") and `orchestrator/test/stripe-webhook-endpoint.test.js` ("a replayed delivery credits only once"). Record both test names and the passing run output from Step 1 in the execution report. Do not claim the guarantee holds for Postgres until the Postgres contract suite (`defineStoreContract('postgres', ...)`) runs green on the same `creditWallet` cases.

---

## Rollback

Each task is one commit. To roll back a single task: `git revert <sha>` for that task only. Do not reset the branch. The file-backend default keeps the hosted path working if `DATABASE_URL` is unset.

## Open items recorded for the owner

1. Factory naming: this plan uses `createStore` (owner decision). `flat-file-migration-script.md` line 43 names `createStorage({ databaseUrl })`. Export both names from `orchestrator/storage/index.js` and align that plan's options to `{ runsDir, tenantStorePath, databaseUrl }`.
2. `tenants.customerIdFor(ctx)` must be added to the storage contract (Task 0 Step 2 gates on it).
3. The `requestId` field on `POST /wallet/topup` is new and optional. The web client (section 5) can start sending it; until then a generated key is used and retries are not deduplicated at the PaymentIntent level.
4. `createTopUp` validation failures still surface as HTTP 500 through the api-router, as before. Mapping them to 400 belongs to section 2 (generic error bodies and top-up validation).
