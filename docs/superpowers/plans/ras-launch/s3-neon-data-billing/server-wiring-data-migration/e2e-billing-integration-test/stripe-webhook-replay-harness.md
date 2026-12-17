# Stripe Webhook Replay Harness and Case 1 Top-up Idempotency Implementation Plan

> For agentic workers: execute task by task. Steps use checkbox (`- [ ]`) syntax. Run every command from `E:\repos\AALS` (PowerShell 7 shown). ASCII only in every file you write. Do not start until Task 0 passes; if an input is missing, STOP and report which upstream contract is absent. Do not edit any file outside the "Files touched" list.

**Goal:** Build an in-process billing harness that drives `orchestrator/server.js` through `dispatch()` with real Stripe-signed webhook bodies, and use it to prove case 1: a replayed top-up webhook (same event id, `metadata.kind=topup`) credits the tenant wallet exactly once, with the ledger row's `idem_key` equal to `event.id`. The harness also exposes a health-contract hook (`healthContract`) that the launch gate can call.

**Architecture:** Three new files under `orchestrator/test/`. `helpers/stripe-signing.js` produces `Stripe-Signature` headers with the Stripe Node SDK test-header helper (`stripe.webhooks.generateTestHeaderString`), which the repo already uses in `scripts/dev-webhook.js`; no new crypto is written locally. `helpers/billing-harness.js` calls `buildDeps(env)` from `orchestrator/server.js` with an explicit env object (so `process.env` is never mutated), points `AAL_RUNS_DIR` at a per-test temp directory, seeds a Stripe customer to tenant mapping through `deps.tenantStore.linkCustomer`, and exposes `postWebhook`, `balanceUsd`, `creditRows`, `healthContract`, `cleanup`. `billing-e2e.test.js` holds the file-backend case-1 suite (always runs) and a `describe.skip`-style Postgres block that runs only when `AAL_E2E_DISPOSABLE_NEON=1` and `DATABASE_URL` are both set. No production code changes in this plan.

**Tech stack:** Node 20, Jest 29.7 (`testEnvironment` default), `stripe` ^22.2.2 (already a dependency), existing modules `orchestrator/server.js`, `orchestrator/wallet.js`, `orchestrator/tenant-store.js`, `orchestrator/tenant-ledger.js`, `orchestrator/tenant-scope.js`, `orchestrator/stripe-webhook.js`.

**Branch:** `feat/s3-billing-e2e-harness` (create from the integration branch after the S1 `run-wiring-verification` plan and the S3 `storage-interface-file-backend` plan are merged; never work on `main`).

**Commit attribution:** every commit message ends with the line `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.

---

## Scope and non-goals

In scope:
- The signing helper, the harness module, and the case-1 suite.
- The file backend path (always green in CI, no network).
- The Postgres path, gated and skipped by default.
- The `healthContract` hook: a function that dispatches `GET /health` through the same `dispatch()` and returns `{ status, body }` for the gate to assert on. It asserts no body shape itself; the health plan owns the shape.

Out of scope:
- Any change to `orchestrator/stripe-webhook.js`, `orchestrator/wallet.js`, `orchestrator/tenant-store.js`, or `orchestrator/server.js`. If the harness exposes a bug in those files, record it in the "Risks and open items" section of this plan and stop; do not patch production code here.
- Case 2 and later (subscription tier flips, debit races, replay of `checkout.session.completed`). Other children import this harness; they do not belong in this plan.
- Deploy, Neon branch provisioning, Stripe CLI listening. The Neon branch is provisioned by the S3 Postgres plans; this plan only consumes it.

## Seam contracts

### Inputs (must exist before Task 0 passes)

| From | Contract this plan relies on | Verified in |
|------|------------------------------|-------------|
| S1 server consolidation (`run-wiring-verification`, `adapter-factory`) | `orchestrator/server.js` exports `{ dispatch, buildDeps, createServer, start }`. `buildDeps(env)` returns `{ apiRouter, webhookHandler, tenantStore }`. `dispatch({method,path,headers,rawBody}, deps)` routes `POST /stripe/webhook` to `webhookHandler(rawBody, signatureHeader)`. `GET /health` is routed by `dispatch` (ported from `server/index.js` by the S1 edge-port plan). `server/index.js` is deleted. | Task 0 Step 2 |
| S2 security hardening | `/stripe/webhook` stays outside the JWT gate. The harness passes `JWT_SECRET` explicitly because S2 makes it fail-closed in production. | Task 0 Step 3 |
| S3 storage (`storage-interface-file-backend`) | File-backend `tenantStore` and wallet keep the current signatures: `wallet.creditWallet(baseRunsDir, tenantContext, {amountUsd, stripeRef, idemKey})`, `wallet.balanceOf(baseRunsDir, tenantContext)`, `readTenantLedger(baseRunsDir, tenantContext)`. | Task 0 Step 4 |
| S3 Postgres wallet (`pg-pool-wallet-ledger`) | Only for the gated Postgres block. Exposes `orchestrator/storage/pg-pool.js` `createPool(env)` and `orchestrator/storage/pg-wallet.js` with `creditWallet(pool, tenantId, {...})`, `balanceOf(pool, tenantId)`. These take a plain `tenantId` string, not a tenant context, so the harness adapts the call (see Task 3). | Task 0 Step 5 |
| S3 tenant store (existing, `orchestrator/tenant-store.js`) | `createTenantStore(filePath)` returns `{ linkCustomer, resolveTenant, setTier, tierOf, customerIdFor }`. `linkCustomer(customerId, tenantId)` persists the mapping; `resolveTenant(customerId)` returns a tenant context or null. The Postgres tenant store (if S3 ships one) must keep this exact surface. | Task 0 Step 4 |

If any row above fails verification, STOP and report the missing contract. Do not add workarounds that reimplement upstream behavior.

### Outputs (other children import these)

| File | Export | Contract |
|------|--------|----------|
| `orchestrator/test/helpers/stripe-signing.js` | `signStripePayload(rawBody, secret, timestampSec?)` | Returns the `Stripe-Signature` header string for the exact `rawBody` string. Deterministic when `timestampSec` is passed. |
| `orchestrator/test/helpers/billing-harness.js` | `createBillingHarness(extraEnv?)` | Returns `{ env, runsDir, deps, backend, linkCustomer(customerId, tenantId), balanceUsd(tenantId), creditRows(tenantId), healthContract(), cleanup() }`. Creates a fresh temp dir and env on every call. `cleanup()` removes the temp dir and closes any pool it opened. |
| `orchestrator/test/helpers/billing-harness.js` | `postWebhook(harness, event, opts?)` | Serialises `event` once with `JSON.stringify`, signs that exact string (unless `opts.signature` is given), and sends it through `dispatch` as `POST /stripe/webhook`. Returns `{ status, body }`. |
| `orchestrator/test/helpers/billing-harness.js` | `topupPaymentIntentEvent(overrides?)` | Returns a `payment_intent.succeeded` event with `metadata.kind = 'topup'`, `id` default `evt_harness_topup_1`, customer default `cus_harness_1`, `amount_received` default `2500` cents. |
| `orchestrator/test/helpers/billing-harness.js` | `WEBHOOK_SECRET` | The fixed `whsec_` test secret the harness uses for both `STRIPE_WEBHOOK_SECRET` and signing. |

Downstream children import `createBillingHarness`, `postWebhook`, `topupPaymentIntentEvent`, and `signStripePayload`. Do not rename these.

## Files touched (exhaustive)

| Path | Action |
|------|--------|
| `orchestrator/test/helpers/stripe-signing.js` | Create |
| `orchestrator/test/helpers/billing-harness.js` | Create |
| `orchestrator/test/billing-e2e.test.js` | Create |

No other file is modified. `package.json` is not changed (the `stripe` and `jest` dependencies already exist).

## Facts verified while writing this plan

These were read from the repo at plan time. Task 0 re-checks each one so a drift stops the run.

- `orchestrator/stripe-webhook.js` `handleStripeEvent` handles `payment_intent.succeeded` (credits when `metadata.kind === 'topup'`, using `amount_received` or `amount` divided by 100, and `idemKey: event.id`) and `customer.subscription.*` (tier). It does NOT handle `checkout.session.completed`; that type falls through to the non-credit path. Therefore case 1 credits through `payment_intent.succeeded`. A replay of `checkout.session.completed` must produce zero credits; case 1 asserts that as a negative control (see Task 4).
- `orchestrator/stripe-webhook-endpoint.js` `createStripeWebhookHandler` calls `adapter.verifyWebhook(rawBody, sig)`; a throw yields HTTP 400 `invalid signature`; a `handleStripeEvent` throw yields 500. A replayed event returns 200 on both deliveries because the wallet dedupes internally, not at the HTTP layer.
- `orchestrator/wallet.js` `creditWallet` returns early when a row with the same `idem_key` already exists (`rows.some(row => row.idem_key === idemKey)`). `balanceOf` sums credit rows minus debits via `readTenantLedger(baseRunsDir, tenantContext)`.
- `orchestrator/tenant-store.js` `linkCustomer` validates the tenant id with `createTenantContext` (slug rules in `orchestrator/tenant-scope.js`) and writes `data.byCustomer[customerId]`. `resolveTenant` returns `createTenantContext(tenantId)` or null.
- `orchestrator/server.js` `buildDeps(env = process.env)`: `AAL_RUNS_DIR` (default `runs`), tenant store at `AAL_TENANT_STORE` or `<runsDir>/tenant-store.json`, `JWT_SECRET` default `dev-insecure-secret`, and a Stripe adapter only when `STRIPE_SECRET_KEY` is set (`new Stripe(key)` with `webhookSecret: env.STRIPE_WEBHOOK_SECRET`). Without a Stripe key the webhook handler is a 503 stub, so the harness must always set `STRIPE_SECRET_KEY`.
- `scripts/dev-webhook.js` already calls `stripe.webhooks.generateTestHeaderString({ payload, secret })`, so the SDK helper is in use and is the signer. No signer exists in `adapters/stripe.js`, which only verifies (`client.webhooks.constructEvent`).
- Jest runs the default `testMatch`; files named `*.test.js` under `orchestrator/test/` are suites. `helpers/*.js` files are not suites.

---

## Task 0: Verify seam preconditions

**Files:** none modified.

- [ ] **Step 1: Confirm a clean starting point on the integration branch**

Run (PowerShell):

```powershell
git -C E:\repos\AALS status --short
git -C E:\repos\AALS branch --show-current
```

Expected: the branch is not `main` or `master`. Untracked planning files under `docs/superpowers/` are acceptable. No modified tracked files under `orchestrator/` or `adapters/`. If the branch is `main`, run `git -C E:\repos\AALS checkout -b feat/s3-billing-e2e-harness` first.

- [ ] **Step 2: Confirm the S1 server surface**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\server.js -Pattern "module.exports","/health","/stripe/webhook","buildDeps\(env"
Test-Path E:\repos\AALS\server\index.js
```

Expected: `module.exports = { dispatch, buildDeps, createServer, start }` present; `/health` appears in `server.js`; `/stripe/webhook` present; `buildDeps(env` present. `Test-Path` returns `False` (S1 deleted `server/index.js`). If `/health` is not routed by `dispatch`, STOP: the `healthContract` hook depends on it and the S1 edge-port plan has not landed.

- [ ] **Step 3: Confirm the S2 JWT posture and the signer**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\server.js -Pattern "JWT_SECRET"
Select-String -Path E:\repos\AALS\scripts\dev-webhook.js -Pattern "generateTestHeaderString"
node -e "const S=require('stripe'); const s=new S('sk_test_x'); console.log(typeof s.webhooks.generateTestHeaderString)"
```

Expected: the last command prints `function`. If it prints `undefined`, the installed `stripe` major differs from the SDK assumed here; STOP and report the installed version (`node -p "require('stripe/package.json').version"`).

- [ ] **Step 4: Confirm the file-backend storage and tenant surface**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\wallet.js -Pattern "function creditWallet","function balanceOf","module.exports"
Select-String -Path E:\repos\AALS\orchestrator\tenant-ledger.js -Pattern "module.exports"
Select-String -Path E:\repos\AALS\orchestrator\tenant-store.js -Pattern "linkCustomer","resolveTenant","module.exports"
Select-String -Path E:\repos\AALS\orchestrator\tenant-scope.js -Pattern "module.exports"
```

Expected: `creditWallet`, `balanceOf` exported from `wallet.js`; `readTenantLedger` exported from `tenant-ledger.js`; `linkCustomer`, `resolveTenant` in `tenant-store.js`; `createTenantContext` exported from `tenant-scope.js`. Any missing name is a STOP.

- [ ] **Step 5: Confirm the Postgres contract (only if S3 Postgres has landed)**

```powershell
Test-Path E:\repos\AALS\orchestrator\storage\pg-pool.js
Test-Path E:\repos\AALS\orchestrator\storage\pg-wallet.js
```

If both return `True`, run:

```powershell
Select-String -Path E:\repos\AALS\orchestrator\storage\pg-wallet.js -Pattern "module.exports"
Select-String -Path E:\repos\AALS\orchestrator\storage\pg-pool.js -Pattern "module.exports"
```

Expected: `creditWallet`, `balanceOf` and `createPool` exported. If both `Test-Path` return `False`, the Postgres block in Task 4 stays `describe.skip` for this run and the harness's `backend` stays `'file'`; record that in the commit message. If exactly one is `True`, STOP.

- [ ] **Step 6: Record the baseline suite**

```powershell
npx jest --silent 2>&1 | Select-Object -Last 15
```

Expected: the suite that was green before this plan is still green. Record the `Tests:` summary line. Any new failure is a STOP.

---

## Task 1: Signing helper (TDD)

**Files:**
- Create: `orchestrator/test/helpers/stripe-signing.js`
- Create: `orchestrator/test/helpers/stripe-signing.js`. Proven with a one-off command in Step 2; no suite of its own. Its behavior is exercised by the Task 3 suite.

- [ ] **Step 1: Write the signer**

Create `orchestrator/test/helpers/stripe-signing.js` with exactly this content:

```js
'use strict';

const Stripe = require('stripe');

const HARNESS_API_KEY = 'sk_test_billing_harness_no_network';

function signStripePayload(rawBody, secret, timestampSec) {
  if (typeof rawBody !== 'string') throw new Error('rawBody must be the exact string sent on the wire');
  if (typeof secret !== 'string' || secret.length === 0) throw new Error('secret is required');
  const stripe = new Stripe(HARNESS_API_KEY);
  const opts = { payload: rawBody, secret };
  if (timestampSec !== undefined) opts.timestamp = timestampSec;
  return stripe.webhooks.generateTestHeaderString(opts);
}

module.exports = { signStripePayload };
```

- [ ] **Step 2: Prove the signature verifies against the adapter**

Run (PowerShell):

```powershell
node -e "const {signStripePayload}=require('./orchestrator/test/helpers/stripe-signing.js'); const S=require('stripe'); const s=new S('sk_test_x'); const body=JSON.stringify({id:'evt_1',type:'x'}); const h=signStripePayload(body,'whsec_t',1700000000); const ev=s.webhooks.constructEvent(body,h,'whsec_t',300,undefined); console.log(ev.id)"
```

Run the proof with the current time (`constructEvent` enforces a 300-second tolerance against the wall clock, so a fixed old timestamp is rejected):

```powershell
node -e "const {signStripePayload}=require('./orchestrator/test/helpers/stripe-signing.js'); const S=require('stripe'); const s=new S('sk_test_x'); const body=JSON.stringify({id:'evt_1',type:'x'}); const h=signStripePayload(body,'whsec_t'); console.log(s.webhooks.constructEvent(body,h,'whsec_t').id)"
```

Expected output: `evt_1`. If the output is a stack trace containing `No signatures found`, the helper and verifier disagree; STOP.

- [ ] **Step 3: Commit (deferred)**

Do not commit yet. Task 3 commits all three files together after the suite is green.

---

## Task 2: Harness module

**Files:**
- Create: `orchestrator/test/helpers/billing-harness.js`

- [ ] **Step 1: Write the harness**

Create `orchestrator/test/helpers/billing-harness.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildDeps, dispatch } = require('../../server');
const wallet = require('../../wallet');
const { readTenantLedger } = require('../../tenant-ledger');
const { createTenantContext } = require('../../tenant-scope');
const { signStripePayload } = require('./stripe-signing');

const WEBHOOK_SECRET = 'whsec_billing_harness_fixture';
const JWT_SECRET = 'billing-harness-jwt-secret-0123456789abcdef';

function baseEnv(runsDir, extraEnv) {
  return {
    AAL_RUNS_DIR: runsDir,
    STRIPE_SECRET_KEY: 'sk_test_billing_harness_no_network',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    JWT_SECRET,
    ...extraEnv,
  };
}

function createFileBackedHarness(env, runsDir) {
  const deps = buildDeps(env);
  return {
    backend: 'file',
    env,
    runsDir,
    deps,
    linkCustomer(customerId, tenantId) {
      return deps.tenantStore.linkCustomer(customerId, tenantId);
    },
    balanceUsd(tenantId) {
      return wallet.balanceOf(runsDir, createTenantContext(tenantId));
    },
    creditRows(tenantId) {
      return readTenantLedger(runsDir, createTenantContext(tenantId)).filter(
        row => row && row.kind === 'credit'
      );
    },
    async cleanup() {
      fs.rmSync(runsDir, { recursive: true, force: true });
    },
  };
}

function createBillingHarness(extraEnv = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-billing-e2e-'));
  const env = baseEnv(runsDir, extraEnv);
  return createFileBackedHarness(env, runsDir);
}

async function postWebhook(harness, event, opts = {}) {
  const rawBody = JSON.stringify(event);
  const signature =
    opts.signature !== undefined ? opts.signature : signStripePayload(rawBody, WEBHOOK_SECRET);
  return dispatch(
    {
      method: 'POST',
      path: '/stripe/webhook',
      headers: { 'stripe-signature': signature },
      rawBody,
    },
    harness.deps
  );
}

async function healthContract(harness) {
  return dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, harness.deps);
}

function topupPaymentIntentEvent(overrides = {}) {
  const object = {
    id: 'pi_harness_topup_1',
    object: 'payment_intent',
    customer: 'cus_harness_1',
    amount_received: 2500,
    metadata: { kind: 'topup' },
    ...(overrides.object || {}),
  };
  return {
    id: overrides.id || 'evt_harness_topup_1',
    object: 'event',
    type: 'payment_intent.succeeded',
    data: { object },
  };
}

module.exports = {
  WEBHOOK_SECRET,
  createBillingHarness,
  postWebhook,
  healthContract,
  topupPaymentIntentEvent,
};
```

Implementation notes for the executor:
- `cleanup` is `async` so the Postgres variant (Task 4) can await `pool.end()` before removing the directory. The file variant has nothing else to close.
- `healthContract` calls `dispatch` with GET. If Task 0 Step 2 found `/health` is not routed by `dispatch`, the call falls through to the JSON api-router and returns a 404; treat that as a STOP, not a test edit.
- `topupPaymentIntentEvent` accepts `overrides.object` for the replay-variant tests and `overrides.id` for distinct events.

- [ ] **Step 2: Smoke-load the module**

```powershell
node -e "const h=require('./orchestrator/test/helpers/billing-harness.js'); const x=h.createBillingHarness(); console.log(x.backend, typeof x.deps.tenantStore.linkCustomer, typeof x.deps.webhookHandler); x.cleanup()"
```

Expected output: `file function function`. If `webhookHandler` is not a function, `STRIPE_SECRET_KEY` did not reach `buildDeps`; check `baseEnv`.

- [ ] **Step 3: Commit (deferred)**

Committed together with Task 3.

---

## Task 3: Case 1 suite, red then green (TDD)

**Files:**
- Create: `orchestrator/test/billing-e2e.test.js`

- [ ] **Step 1: Write the failing test first**

Create `orchestrator/test/billing-e2e.test.js` with exactly this content:

```js
'use strict';

const {
  createBillingHarness,
  postWebhook,
  healthContract,
  topupPaymentIntentEvent,
} = require('./helpers/billing-harness');
const { signStripePayload } = require('./helpers/stripe-signing');
const { WEBHOOK_SECRET } = require('./helpers/billing-harness');

const TENANT = 'tenant-harness';
const CUSTOMER = 'cus_harness_1';

describe('billing e2e (file backend)', () => {
  let h;

  beforeEach(() => {
    h = createBillingHarness();
    h.linkCustomer(CUSTOMER, TENANT);
  });

  afterEach(async () => {
    await h.cleanup();
  });

  test('case 1: replayed top-up webhook credits the wallet exactly once', async () => {
    const evt = topupPaymentIntentEvent({ object: { customer: CUSTOMER } });

    const first = await postWebhook(h, evt);
    const replay = await postWebhook(h, evt);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ action: 'credited', tenantId: TENANT, amountUsd: 25 });
    expect(replay.status).toBe(200);

    expect(h.balanceUsd(TENANT)).toBeCloseTo(25, 2);
    const credits = h.creditRows(TENANT);
    expect(credits).toHaveLength(1);
    expect(credits[0].idem_key).toBe(evt.id);
  });

  test('case 1 negative control: checkout.session.completed does not credit', async () => {
    const evt = {
      id: 'evt_harness_checkout_1',
      object: 'event',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_harness_1', object: 'checkout.session', customer: CUSTOMER, metadata: { kind: 'topup' } } },
    };

    const res = await postWebhook(h, evt);
    await postWebhook(h, evt);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ action: 'ignored' });
    expect(h.balanceUsd(TENANT)).toBe(0);
    expect(h.creditRows(TENANT)).toHaveLength(0);
  });

  test('invalid Stripe-Signature is rejected and credits nothing', async () => {
    const evt = topupPaymentIntentEvent({ object: { customer: CUSTOMER } });

    const res = await postWebhook(h, evt, { signature: 'bad' });

    expect(res.status).toBe(400);
    expect(h.balanceUsd(TENANT)).toBe(0);
  });

  test('signature computed over a different body is rejected', async () => {
    const evt = topupPaymentIntentEvent({ object: { customer: CUSTOMER } });
    const otherBody = JSON.stringify({ ...evt, id: 'evt_tampered' });
    const forged = signStripePayload(otherBody, WEBHOOK_SECRET);

    const res = await postWebhook(h, evt, { signature: forged });

    expect(res.status).toBe(400);
    expect(h.balanceUsd(TENANT)).toBe(0);
  });

  test('health contract hook dispatches GET /health through the canonical server', async () => {
    const res = await healthContract(h);
    expect(res.status).toBe(200);
    expect(res.body).toBeDefined();
  });
});
```

Note: the health test asserts 200 only. The shape is owned by the S1/S3 health plan. If the health plan returns 503 for the file backend, the assertion is wrong for that backend, not the harness; change it to the agreed contract only after the health plan lands.

- [ ] **Step 2: Run it and confirm the red state is for the right reason**

```powershell
npx jest orchestrator/test/billing-e2e.test.js --verbose 2>&1 | Select-Object -Last 60
```

Before Task 2 existed this failed on `Cannot find module './helpers/billing-harness'`. With Tasks 1 and 2 in place, the expected red reasons are narrow:
- If `case 1` fails with `expect(credits).toHaveLength(1)` receiving 2, the wallet dedupe is broken: STOP and report (production bug, do not patch here).
- If `case 1` fails with `action: 'credited'` missing, check the `amountUsd` cents conversion (`2500 / 100 = 25`).

If case 1 passes on the first run, that is still acceptable: the red step existed to prove the file is loaded. Record that in the commit message.

- [ ] **Step 3: Confirm green**

```powershell
npx jest orchestrator/test/billing-e2e.test.js --verbose 2>&1 | Select-Object -Last 30
```

Expected output, in the Jest summary:

```
Tests:       4 passed, 4 total
```

The file has 5 `test(` blocks at this point (case 1, case 1 negative control, invalid signature, tampered body, health). Expected: `Tests:       5 passed, 5 total`. Use the printed count as ground truth; expected failures: 0.

- [ ] **Step 4: Verify the output is real, not a silent pass**

```powershell
npx jest orchestrator/test/billing-e2e.test.js --verbose 2>&1 | Select-String -Pattern "case 1","invalid Stripe","tampered|signature computed","health contract"
```

Expected: four matching lines, each prefixed with a check mark or `PASS` line from Jest's verbose reporter. Zero matches is a STOP even if the exit code is 0.

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add orchestrator/test/helpers/stripe-signing.js orchestrator/test/helpers/billing-harness.js orchestrator/test/billing-e2e.test.js
git -C E:\repos\AALS commit -m @'
test(billing): add webhook replay harness and case 1 top-up idempotency suite

Drives buildDeps/dispatch in-process with Stripe-signed bodies from the
SDK test-header helper. Case 1 asserts a replayed payment_intent.succeeded
top-up credits the wallet once with idem_key equal to event.id.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```

---

## Task 4: Gated Postgres block (skipped by default)

**Files:**
- Modify: `orchestrator/test/billing-e2e.test.js` (append one block)
- Modify: `orchestrator/test/helpers/billing-harness.js` (add the Postgres factory, only when Task 0 Step 5 found the S3 Postgres modules)

Skip this entire task if Task 0 Step 5 returned `False` for the Postgres modules. In that case the suite stays file-only and the commit notes it.

- [ ] **Step 1: Add the Postgres factory to the harness**

Append to `orchestrator/test/helpers/billing-harness.js`, before the `module.exports` block, this function:

```js
async function createPostgresHarness(extraEnv = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-billing-pg-'));
  const env = baseEnv(runsDir, {
    STORAGE_BACKEND: 'postgres',
    DATABASE_URL: process.env.DATABASE_URL,
    ...extraEnv,
  });
  const deps = buildDeps(env);
  const { createPool } = require('../../storage/pg-pool');
  const pgWallet = require('../../storage/pg-wallet');
  const pool = createPool(env);
  return {
    backend: 'postgres',
    env,
    runsDir,
    deps,
    linkCustomer(customerId, tenantId) {
      return deps.tenantStore.linkCustomer(customerId, tenantId);
    },
    async balanceUsd(tenantId) {
      return pgWallet.balanceOf(pool, tenantId);
    },
    async creditRows(tenantId) {
      const res = await pool.query(
        "SELECT idem_key FROM wallet_ledger WHERE tenant_id = $1 AND kind = 'credit'",
        [tenantId]
      );
      return res.rows;
    },
    async cleanup() {
      await pool.end();
      fs.rmSync(runsDir, { recursive: true, force: true });
    },
  };
}
```

Adapter notes:
- The Postgres `balanceUsd` and `creditRows` are async. The file variant is sync. The suite therefore awaits both in the Postgres block only; the file block keeps its sync calls. Do not make the file variant async just to match; `await` on a non-promise is harmless, so the shared assertion code may `await` both.
- The table name `wallet_ledger` and column `idem_key` are assumptions from the S3 schema plan (`neon-schema-migrations`). Task 0 Step 5 must confirm them with `Select-String -Path E:\repos\AALS\orchestrator\storage\*.sql,E:\repos\AALS\orchestrator\storage\**\*.js -Pattern "wallet_ledger|idem_key"`. If the names differ, change only the SQL string here.
- `DATABASE_URL` is read from `process.env` only inside this factory, and only when the gated block runs (Step 2 guards it).

- [ ] **Step 2: Append the gated block to the suite**

Append to `orchestrator/test/billing-e2e.test.js`:

```js
const { createPostgresHarness } = require('./helpers/billing-harness');

const PG_ENABLED = process.env.AAL_E2E_DISPOSABLE_NEON === '1' && Boolean(process.env.DATABASE_URL);
const describePg = PG_ENABLED ? describe : describe.skip;

describePg('billing e2e (postgres, disposable Neon branch only)', () => {
  let h;

  beforeEach(async () => {
    h = await createPostgresHarness();
    h.linkCustomer(CUSTOMER, TENANT);
  });

  afterEach(async () => {
    await h.cleanup();
  });

  test('case 1: replayed top-up webhook credits the wallet exactly once', async () => {
    const evt = topupPaymentIntentEvent({ object: { customer: CUSTOMER } });

    const first = await postWebhook(h, evt);
    const replay = await postWebhook(h, evt);

    expect(first.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(await h.balanceUsd(TENANT)).toBeCloseTo(25, 2);
    const credits = await h.creditRows(TENANT);
    expect(credits).toHaveLength(1);
    expect(credits[0].idem_key).toBe(evt.id);
  });
});
```

Guard rationale, to keep in the commit message: `AAL_E2E_DISPOSABLE_NEON=1` is an explicit opt-in so a developer with a production `DATABASE_URL` exported in their shell cannot run a test that writes to it by accident. The suite never runs against production unless someone sets both variables on purpose.

- [ ] **Step 3: Run the default suite and confirm Postgres is skipped**

```powershell
Remove-Item Env:AAL_E2E_DISPOSABLE_NEON -ErrorAction SilentlyContinue
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
npx jest orchestrator/test/billing-e2e.test.js --verbose 2>&1 | Select-Object -Last 12
```

Expected: `Tests:       5 passed, 1 skipped, 6 total`. Zero failures. The skipped count of 1 is the Postgres case.

- [ ] **Step 4: Run the Postgres block against a disposable Neon branch (manual, optional in CI)**

Only if an operator has created a disposable Neon branch (name it `billing-e2e-<date>`, never the production branch) and placed its connection string in the shell for this one run:

```powershell
$env:AAL_E2E_DISPOSABLE_NEON = '1'
$env:DATABASE_URL = '<disposable-branch-connection-string>'
npx jest orchestrator/test/billing-e2e.test.js -t "postgres" --verbose 2>&1 | Select-Object -Last 12
Remove-Item Env:AAL_E2E_DISPOSABLE_NEON
Remove-Item Env:DATABASE_URL
```

Expected: `Tests:       1 passed, 1 total`. Replace the placeholder with the real branch string in the shell only; never write it into a file or into this plan. Expected migrations applied to the branch before the run (the S3 migration runner's job, not this plan's).

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add orchestrator/test/helpers/billing-harness.js orchestrator/test/billing-e2e.test.js
git -C E:\repos\AALS commit -m @'
test(billing): gate case 1 postgres run behind disposable-branch opt-in

Adds createPostgresHarness and a describe.skip-style block that runs only
when AAL_E2E_DISPOSABLE_NEON=1 and DATABASE_URL are both set. Default
npm test stays green without Neon.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```

---

## Task 5: Full verification

**Files:** none modified.

- [ ] **Step 1: Run the new suite alone**

```powershell
npx jest orchestrator/test/billing-e2e.test.js --verbose 2>&1 | Select-Object -Last 12
```

Expected: `Tests:` line shows zero failed. Record the passed and skipped counts.

- [ ] **Step 2: Run the full Jest suite**

```powershell
npm test 2>&1 | Select-Object -Last 15
```

Expected: `Test Suites:` and `Tests:` lines show zero failed. The count is the Task 0 Step 6 baseline plus the new tests (5 passed, plus 1 skipped if Task 4 was applied). Any new failure is a STOP, not a test edit.

- [ ] **Step 3: Confirm the harness exports the contract children import**

```powershell
node -e "const h=require('./orchestrator/test/helpers/billing-harness.js'); const s=require('./orchestrator/test/helpers/stripe-signing.js'); console.log(['createBillingHarness','postWebhook','healthContract','topupPaymentIntentEvent','WEBHOOK_SECRET'].map(k=>k+':'+typeof h[k]).join(' '), typeof s.signStripePayload)"
```

Expected output: `createBillingHarness:function postWebhook:function healthContract:function topupPaymentIntentEvent:function WEBHOOK_SECRET:string function`.

- [ ] **Step 4: ASCII check on the three files**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\test\helpers\stripe-signing.js,E:\repos\AALS\orchestrator\test\helpers\billing-harness.js,E:\repos\AALS\orchestrator\test\billing-e2e.test.js -Pattern "[^\x00-\x7F]"
```

Expected: no output. Any match is a STOP; replace the character with ASCII (`-`, straight quotes) and rerun the suite.

---

## Acceptance checklist

- [ ] `orchestrator/test/helpers/stripe-signing.js` signs with the Stripe SDK test-header helper; the Task 1 Step 2 proof prints `evt_1`.
- [ ] `orchestrator/test/helpers/billing-harness.js` drives everything through `buildDeps(env)` and `dispatch()`; it never mutates `process.env` for the file backend.
- [ ] Case 1 passes: two identical signed deliveries of `payment_intent.succeeded` with `metadata.kind=topup` produce one credit row, `idem_key` equal to `evt_harness_topup_1`, and balance 25.
- [ ] Negative controls pass: `checkout.session.completed` credits nothing; a bad or tampered signature returns 400 and credits nothing.
- [ ] `healthContract` dispatches `GET /health` through `dispatch()` and is exported for the gate.
- [ ] The Postgres block is skipped by default and runs only with `AAL_E2E_DISPOSABLE_NEON=1` plus `DATABASE_URL`.
- [ ] `npm test` is green with zero failures.
- [ ] Only the three files in "Files touched" changed.

## Risks and open items

1. **checkout.session.completed does not credit.** The owner's case 1 text names both `checkout.session.completed` and `payment_intent.succeeded`. The handler credits only the latter. This plan encodes the current behavior as a negative control. If the product decides checkout completion must credit, that is a change to `orchestrator/stripe-webhook.js` owned by the billing plan, and the negative control flips in that plan, not here.
2. **Harness balance and ledger calls differ by backend.** File wallet functions take `(baseRunsDir, tenantContext)`; Postgres wallet functions take `(pool, tenantId)` and return promises. The harness hides this behind `balanceUsd` and `creditRows`. If the S3 Postgres wallet changes its signature, only `createPostgresHarness` changes.
3. **Postgres table and column names** (`wallet_ledger`, `idem_key`, `tenant_id`, `kind`) are assumed from the S3 schema plan and must be confirmed in Task 4 Step 1.
4. **Health shape.** The health contract hook only asserts 200 in this plan. The S3 health plan defines the body and the 503 behavior. Tighten the assertion only after that plan lands.
5. **Disposable branch hygiene.** The Postgres block writes to whatever `DATABASE_URL` points at. The opt-in flag is the only guard. Operators must create and delete the branch themselves; this plan never provisions Neon resources.
6. **Stripe SDK major version.** `generateTestHeaderString` is used by `scripts/dev-webhook.js` today. A major bump of `stripe` could rename it; Task 0 Step 3 is the tripwire.
7. **Sizing.** This is a single-session leaf (about 25-35k execution tokens). It is intentionally not split: the signer, the harness, and the case-1 suite share one seam and would be cheaper to verify together than apart.
