# P1 - Stripe Checkout Top-Up (production wallet top-up path)

> For agentic workers: execute task by task, TDD (red, green, commit-ready). ASCII only. No em-dashes, smart quotes or unicode in any file. Do not run git commands unless the orchestrator asks. Confirm `npm test` output by reading it (CLAUDE.md: exit 0 is not a pass).

**Goal:** Replace the dead off-session test-token top-up with a real, safe, idempotent flow: `POST /wallet/topup` creates/links a Stripe Customer for the tenant, creates a Checkout Session (mode payment) and returns its URL; the verified `payment_intent.succeeded` webhook credits the wallet exactly once; Checkout return URLs `/topup/success` and `/topup/cancel` do not 404; no Stripe TEST payment-method token is reachable in production.

**Architecture:** `services.createTopUp` (policy) calls two new thin `adapters/stripe.js` methods (`createCustomer`, `createTopUpCheckoutSession`) and the tenant store (`customerIdFor`, `linkCustomer`). `stripe-webhook.js` is hardened to cross-check customer-resolved tenant against `metadata.tenant_id`. `server.js` `dispatch` gains two GET aliases to static pages under `web/`. Credit amount = amount paid (cents * 10000 micros); the 1.15 margin is applied on DEBIT only and is unrelated here.

**Tech stack:** Node 18+, CommonJS, Jest 29, `stripe` 22.2.2 (installed; types verified at `node_modules/stripe/cjs/resources/Checkout/Sessions.d.ts`: `checkout.sessions.create` accepts `mode`, `customer`, `line_items[].price_data`, `payment_intent_data.metadata`, `metadata`, `client_reference_id`, `success_url`, `cancel_url`; webhooks helper `Stripe.webhooks.generateTestHeaderString({payload, secret})` exists in `cjs/Webhooks.d.ts`). Money via `orchestrator/money-math.js` (`toMicros`, `fromMicros` returns a decimal STRING e.g. `"25.000000"`, `isMicros`).

## Decisions (made here, binding for executor)

1. Credit event = `payment_intent.succeeded` ONLY. `checkout.session.completed` is explicitly IGNORED (`{action:'ignored', reason:'credited via payment_intent.succeeded'}`) so a Checkout payment can never be credited twice. Reason: PI event is already implemented, carries `amount_received`, and card-only sessions have no async-payment gap. A test pins this. Tell the owner: in the Stripe dashboard / `stripe listen` the endpoint must subscribe to `payment_intent.succeeded` (and `customer.subscription.*` if used); `checkout.session.completed` may stay subscribed harmlessly.
2. Tenant resolution on credit: tenant from `resolveTenant(pi.customer)` AND `pi.metadata.tenant_id`; both required and must be equal; any missing/mismatch throws (endpoint returns 500, Stripe retries, no credit). Also `pi.currency` must be `usd`.
3. Client idempotency: Stripe Session idempotency key = `topup:<tenantId>:<cents>:<clientKey>` (same string services already built). Stripe returns the same Session for a replay within 24h, so a retried click opens the same URL.
4. Customer creation idempotency key = `cust:<tenantId>`. Residual risk (Stripe keys expire at 24h; two concurrent first-ever top-ups) is a possible second customer for one tenant. Harmless: both map to the same tenant via `linkCustomer`, webhook resolves either. Documented, not engineered away.
5. `STRIPE_TEST_PM` / `stripeTestPaymentMethod` are DELETED from services, `buildDeps` and `.env.example`. `adapters/stripe.js createTopUp` (off-session) is kept for its existing unit tests but refuses unless the adapter was built with `{ allowOffSession: true }`; production composition never passes it.
6. Return base URL: `env.APP_BASE_URL` else default `https://api.greensidegaming.org` (NOT `https://greensidegaming.org` as first suggested): `/topup/*` pages are served by THIS server (the Pi behind the Tunnel), while greensidegaming.org is the separate marketing host and would 404. Owner may flip by setting APP_BASE_URL. `APP_BASE_URL` is already the `apiBase` in `/web/config.js`, so one variable keeps both consistent. Must be `https://` unless host is localhost/127.0.0.1.
7. Response shape: `{ ok: true, url, checkoutUrl: url, sessionId }`. `url` is the contract named in this plan and for `app/`; `checkoutUrl` is kept because `web/dashboard.html` and W1 (s5-web-client.md seam table) read `checkoutUrl`.

## File map

| File | Action |
|------|--------|
| `adapters/stripe.js` | modify: add `createCustomer`, `createTopUpCheckoutSession`; guard `createTopUp` |
| `adapters/test/stripe.test.js` | modify: pass `allowOffSession: true` in `createTopUp` describe |
| `adapters/test/stripe-checkout.test.js` | create |
| `orchestrator/services.js` | modify: `createServices` option destructure + `createTopUp` only |
| `orchestrator/test/services.test.js`, `orchestrator/test/security-topup.test.js` | modify: replace old createTopUp tests |
| `orchestrator/test/services-topup.test.js` | create |
| `orchestrator/stripe-webhook.js` | modify: `payment_intent.succeeded` branch + explicit session-completed ignore |
| `orchestrator/test/stripe-webhook-topup.test.js` | create |
| 6 existing webhook fixtures | modify: add `metadata.tenant_id` (list in Task 4) |
| `orchestrator/server.js` | modify: `dispatch`, `buildDeps` (only these two functions) |
| `orchestrator/security/config.js` | modify: add one `rateLimits` entry |
| `web/topup-success.html`, `web/topup-cancel.html` | create (minimal; W1 replaces content, same filenames) |
| `orchestrator/test/topup-flow.seam.test.js` | create (seam test) |
| `app/src/api/backendClient.js` + `backendClient.test.js` | modify `createTopUp` only |
| `.env.example` | modify |
| `scripts/stripe-bootstrap.js` | modify: webhook event list only |

## Inputs from other plans

- M1: `orchestrator/money-math.js` (`toMicros`, `fromMicros` string, `isMicros`). Present.
- D4/D3: tenant store contract today (flat file `orchestrator/tenant-store.js` and `orchestrator/storage/pg-tenant-store.js`): `linkCustomer(customerId, tenantId)`, `customerIdFor(tenantId)`, `resolveTenant(customerId)` (pg: alias of `resolveTenantByStripeCustomer`). File store is SYNC, pg store is ASYNC; P1 always `await`s. Pg `linkCustomer` refuses to rebind a customer to another tenant (throws). Verified in source.
- D7 (same wave, runs BEFORE P1): `createStore()` returns `{ kind, ledger, tenants, close }`. P1 codes against the narrow tenant-store interface above, injected into `createServices` as `tenantStore` and into the webhook as `resolveTenant`. If D7 has renamed the injection (for example `store.tenants`), adapt ONLY the three lines noted in Task 2/Task 5; the interface methods do not change. P1 must not import `createStore`.
- D7 also may make the wallet ledger async/pg-backed: the webhook receives `wallet` by injection and calls `wallet.creditWallet(baseRunsDir, tenant, {amountMicros, stripeRef, idemKey})` and `await`s it. P1 keeps that exact call shape (D9 owns rewiring it).
- S1a: `createStaticWeb`/`isWebPath` in `orchestrator/static-web.js`; `/web/*` served from `web/`. P1 calls `staticWeb('/web/topup-success.html')` directly.
- X1: `security.rateLimits` map consumed by `createServer`; `maxTopUpUsd`.

## Outputs for other plans (seam contract)

- API: `POST /wallet/topup` body `{amountUsd, idempotencyKey}` (unchanged) -> 200 `{ ok:true, url, checkoutUrl, sessionId }`; 400 validation; 401; 429 (new limit); 503 when Stripe not configured; 502 when Stripe call fails (generic message, no Stripe internals).
- Webhook: credits on `payment_intent.succeeded` with `metadata.kind==='topup'`, requires `metadata.tenant_id`, `idemKey = event.id`, `stripeRef = pi.id`. Ignores `checkout.session.completed`.
- To D9 (runs AFTER P1, same files): P1 touches ONLY these functions. `orchestrator/services.js`: `createServices` parameter list (removes `config.stripeTestPaymentMethod`, adds `config.returnBaseUrl`) and `createTopUp`. `orchestrator/server.js`: `dispatch` (adds `TOPUP_PAGES` alias block before the JSON body parse) and `buildDeps` (adds `stripeClient` override option, `returnBaseUrl` in `config`, removes `stripeTestPaymentMethod`). `orchestrator/stripe-webhook.js`: the `payment_intent.succeeded` branch and one new `checkout.session.completed` branch. D9 owns converting `wallet.creditWallet` to `creditWalletMicros`/async and `balanceOf` USD readers; if D9 changes the wallet call, update `stripe-webhook-topup.test.js` and `topup-flow.seam.test.js` assertions (`balanceOfMicros`) accordingly.
- To W1: files `web/topup-success.html` and `web/topup-cancel.html` exist with absolute `/web/...` asset links only. W1 may overwrite content (keep filenames). Routes `/topup/success` and `/topup/cancel` are owned by P1's `dispatch` alias, so W1 Task 7's "verify/add alias" becomes verify-only. Success page must poll `GET /wallet` because credit is asynchronous (webhook). `?session_id={CHECKOUT_SESSION_ID}` is appended to success_url.
- To E1 (replay harness): `topup-flow.seam.test.js` helper `signedEvent(event)` (uses `Stripe.webhooks.generateTestHeaderString`) is the reference for signing; E1 may copy it.
- To A-lane/app: `createTopUp` resolves `{url, ...}`; the Electron shell opens it externally.

---

## Task 0 - Baseline

- [ ] Run: `npm test 2>&1 | Select-Object -Last 15` (PowerShell). Record pass count. Expected: all green except pg suites skipped (Docker down). If red before any change, STOP and report.

## Task 1 - Stripe adapter: customer + Checkout Session, guard test-only path

**Files:** `adapters/stripe.js`, `adapters/test/stripe.test.js`, create `adapters/test/stripe-checkout.test.js`.

- [ ] Write failing test `adapters/test/stripe-checkout.test.js`:

```js
const { createStripeAdapter } = require('../stripe');

function fakeClient() {
  return {
    customers: { create: jest.fn(async () => ({ id: 'cus_new' })) },
    checkout: { sessions: { create: jest.fn(async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' })) } },
    paymentIntents: { create: jest.fn() },
  };
}

test('createCustomer tags the tenant and uses the idempotency key', async () => {
  const c = fakeClient();
  const a = createStripeAdapter(c, {});
  const out = await a.createCustomer({ tenantId: 'u-a-0123456789', idemKey: 'cust:u-a-0123456789' });
  expect(out.id).toBe('cus_new');
  expect(c.customers.create).toHaveBeenCalledWith(
    { metadata: { tenant_id: 'u-a-0123456789' } },
    { idempotencyKey: 'cust:u-a-0123456789' }
  );
});

test('createTopUpCheckoutSession shapes a payment-mode session with topup metadata', async () => {
  const c = fakeClient();
  const a = createStripeAdapter(c, {});
  const out = await a.createTopUpCheckoutSession({
    tenantId: 'tenant-a', customerId: 'cus_1', cents: 2500,
    successUrl: 'https://x.test/topup/success?session_id={CHECKOUT_SESSION_ID}',
    cancelUrl: 'https://x.test/topup/cancel', idemKey: 'topup:tenant-a:2500:k',
  });
  expect(out.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
  const [params, opts] = c.checkout.sessions.create.mock.calls[0];
  expect(params).toEqual({
    mode: 'payment',
    customer: 'cus_1',
    client_reference_id: 'tenant-a',
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: 2500, product_data: { name: 'AAL wallet top-up' } } }],
    payment_intent_data: { metadata: { kind: 'topup', tenant_id: 'tenant-a' } },
    metadata: { kind: 'topup', tenant_id: 'tenant-a' },
    success_url: 'https://x.test/topup/success?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: 'https://x.test/topup/cancel',
  });
  expect(opts).toEqual({ idempotencyKey: 'topup:tenant-a:2500:k' });
});

test('createTopUpCheckoutSession rejects non-integer or non-positive cents', async () => {
  const a = createStripeAdapter(fakeClient(), {});
  const base = { tenantId: 't', customerId: 'cus_1', successUrl: 's', cancelUrl: 'c', idemKey: 'k' };
  for (const cents of [0, -5, 12.5, NaN, '2500', undefined]) {
    await expect(Promise.resolve().then(() => a.createTopUpCheckoutSession({ ...base, cents }))).rejects.toThrow(/cents/);
  }
});

test('off-session createTopUp refuses unless allowOffSession is set', () => {
  const a = createStripeAdapter(fakeClient(), {});
  expect(() => a.createTopUp({ customerId: 'c', amountUsd: 5, paymentMethodId: 'pm_card_visa', idemKey: 'k' }))
    .toThrow(/off-session top-up is disabled/);
});
```

- [ ] Run `npx jest adapters/test/stripe-checkout.test.js`. Expected: FAIL (`createCustomer is not a function`).
- [ ] Edit `adapters/stripe.js` inside `createStripeAdapter` (add before `startSubscription`):

```js
  function createCustomer({ tenantId, idemKey } = {}) {
    requireString(tenantId, 'tenantId');
    requireString(idemKey, 'idemKey');
    return client.customers.create(
      { metadata: { tenant_id: tenantId } },
      { idempotencyKey: idemKey }
    );
  }

  function createTopUpCheckoutSession({ tenantId, customerId, cents, successUrl, cancelUrl, idemKey } = {}) {
    requireString(tenantId, 'tenantId');
    requireString(customerId, 'customerId');
    requireString(successUrl, 'successUrl');
    requireString(cancelUrl, 'cancelUrl');
    requireString(idemKey, 'idemKey');
    if (!Number.isSafeInteger(cents) || cents <= 0) {
      throw new Error('cents must be a positive safe integer');
    }
    const metadata = { kind: 'topup', tenant_id: tenantId };
    return client.checkout.sessions.create(
      {
        mode: 'payment',
        customer: customerId,
        client_reference_id: tenantId,
        line_items: [{
          quantity: 1,
          price_data: { currency, unit_amount: cents, product_data: { name: 'AAL wallet top-up' } },
        }],
        payment_intent_data: { metadata: { ...metadata } },
        metadata,
        success_url: successUrl,
        cancel_url: cancelUrl,
      },
      { idempotencyKey: idemKey }
    );
  }
```

  The async-rejection test works because `createTopUpCheckoutSession` throws synchronously inside `Promise.resolve().then`.
- [ ] Add `const allowOffSession = options.allowOffSession === true;` after `const currency = ...`. At the top of `createTopUp` body (before the `requirePositiveMoney` line) add:

```js
    if (!allowOffSession) {
      throw new Error('off-session top-up is disabled (test-only; production uses Checkout Sessions)');
    }
```
  Add a one-line comment above `createTopUp`: `// TEST-ONLY: off-session confirm with a saved payment method. Not wired in production.` Export `createCustomer, createTopUpCheckoutSession` in the return object.
- [ ] In `adapters/test/stripe.test.js` replace every `createStripeAdapter(client, {...})` inside the `describe('createTopUp'` block (lines ~63-101) and the one at line 22 that calls `adapter.createTopUp` with `allowOffSession: true` (e.g. `createStripeAdapter(client, { currency: 'usd', allowOffSession: true })`). Do not change other describes.
- [ ] Run `npx jest adapters`. Expected: all pass.

## Task 2 - services.createTopUp: customer link + Checkout Session

**Files:** `orchestrator/services.js` (only `createServices` signature and `createTopUp`), tests.

Seam note: `tenantStore` is the injected tenant-store (file or pg). If D7 renamed the injection, change only the `tenantStore` references inside `createTopUp`.

- [ ] Write failing test `orchestrator/test/services-topup.test.js`:

```js
const { createServices } = require('../services');

const KEY = 'abcd1234abcd1234';
const tenant = { tenantId: 'tenant-a' };

function make({ linked = null, adapterOver = {}, storeOver = {} } = {}) {
  const links = linked ? { 'tenant-a': linked } : {};
  const stripeAdapter = {
    createCustomer: jest.fn(async () => ({ id: 'cus_new' })),
    createTopUpCheckoutSession: jest.fn(async () => ({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' })),
    ...adapterOver,
  };
  const tenantStore = {
    customerIdFor: jest.fn(async (t) => links[t] || null),
    linkCustomer: jest.fn(async (cus, t) => { links[t] = cus; }),
    ...storeOver,
  };
  const services = createServices({
    runsDir: 'runs-unused',
    config: { minTopUpUsd: 5, maxTopUpUsd: 500, returnBaseUrl: 'https://api.example.test' },
    stripeAdapter, tenantStore,
  });
  return { services, stripeAdapter, tenantStore };
}

test('first top-up creates and links a customer, then opens a Checkout Session', async () => {
  const { services, stripeAdapter, tenantStore } = make();
  const out = await services.createTopUp(tenant, { amountUsd: 25, idempotencyKey: KEY });
  expect(out).toEqual({ ok: true, url: 'https://checkout.stripe.com/c/pay/cs_1', checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_1', sessionId: 'cs_1' });
  expect(stripeAdapter.createCustomer).toHaveBeenCalledWith({ tenantId: 'tenant-a', idemKey: 'cust:tenant-a' });
  expect(tenantStore.linkCustomer).toHaveBeenCalledWith('cus_new', 'tenant-a');
  expect(stripeAdapter.createTopUpCheckoutSession).toHaveBeenCalledWith({
    tenantId: 'tenant-a', customerId: 'cus_new', cents: 2500,
    successUrl: 'https://api.example.test/topup/success?session_id={CHECKOUT_SESSION_ID}',
    cancelUrl: 'https://api.example.test/topup/cancel',
    idemKey: 'topup:tenant-a:2500:' + KEY,
  });
});

test('an already linked customer is reused (no customer created)', async () => {
  const { services, stripeAdapter } = make({ linked: 'cus_old' });
  await services.createTopUp(tenant, { amountUsd: 10, idempotencyKey: KEY });
  expect(stripeAdapter.createCustomer).not.toHaveBeenCalled();
  expect(stripeAdapter.createTopUpCheckoutSession.mock.calls[0][0].customerId).toBe('cus_old');
});

test('the link is persisted BEFORE the session is created (webhook can always resolve)', async () => {
  const order = [];
  const { services } = make({
    adapterOver: { createTopUpCheckoutSession: jest.fn(async () => { order.push('session'); return { id: 'cs', url: 'https://u' }; }) },
    storeOver: { linkCustomer: jest.fn(async () => { order.push('link'); }) },
  });
  await services.createTopUp(tenant, { amountUsd: 10, idempotencyKey: KEY });
  expect(order).toEqual(['link', 'session']);
});

test('validation runs before any Stripe call', async () => {
  const { services, stripeAdapter } = make();
  await expect(services.createTopUp(tenant, { amountUsd: 1, idempotencyKey: KEY })).rejects.toThrow(/minimum top-up/);
  await expect(services.createTopUp(tenant, { amountUsd: 10 })).rejects.toThrow(/idempotencyKey/);
  expect(stripeAdapter.createCustomer).not.toHaveBeenCalled();
});

test('503 when stripe or the tenant store is not configured', async () => {
  const s = createServices({ runsDir: 'r', config: {}, stripeAdapter: null, tenantStore: null });
  await expect(s.createTopUp(tenant, { amountUsd: 10, idempotencyKey: KEY })).rejects.toMatchObject({ status: 503 });
});

test('stripe failure surfaces as a generic 502, no upstream text', async () => {
  const { services } = make({ adapterOver: { createTopUpCheckoutSession: jest.fn(async () => { throw new Error('sk_live_secret leaked in msg'); }) } });
  const err = await services.createTopUp(tenant, { amountUsd: 10, idempotencyKey: KEY }).catch(e => e);
  expect(err.status).toBe(502);
  expect(err.message).not.toMatch(/sk_live/);
});

test('a session without a url is a 502 (never return an empty redirect)', async () => {
  const { services } = make({ adapterOver: { createTopUpCheckoutSession: jest.fn(async () => ({ id: 'cs' })) } });
  await expect(services.createTopUp(tenant, { amountUsd: 10, idempotencyKey: KEY })).rejects.toMatchObject({ status: 502 });
});
```

- [ ] Run `npx jest orchestrator/test/services-topup.test.js`. Expected: FAIL.
- [ ] Edit `orchestrator/services.js`. Remove the line `const stripeTestPaymentMethod = config.stripeTestPaymentMethod || 'pm_card_visa';` and add after `requireBalance`:

```js
  const returnBaseUrl = String(config.returnBaseUrl || 'https://api.greensidegaming.org').replace(/\/+$/, '');
```
  Replace the whole comment + `createTopUp` function with:

```js
  // The wallet is credited solely by the verified Stripe webhook (ADR-022),
  // never here. This op links (or creates) the tenant's Stripe customer and opens
  // a Checkout Session; payment_intent.succeeded then credits the wallet. The
  // client idempotency key is reused on retry so a retry returns the same Session.
  async function createTopUp(tenantContext, body) {
    const { cents, idempotencyKey } = parseTopUp(body, { minTopUpUsd, maxTopUpUsd });
    if (!stripeAdapter || !tenantStore) {
      throw new ServiceError(503, 'top-ups are not available');
    }
    const tenantId = tenantContext.tenantId;
    let session;
    try {
      let customerId = tenantStore.customerIdFor ? await tenantStore.customerIdFor(tenantId) : null;
      if (!customerId) {
        const customer = await stripeAdapter.createCustomer({ tenantId, idemKey: 'cust:' + tenantId });
        customerId = customer.id;
        await tenantStore.linkCustomer(customerId, tenantId);
      }
      session = await stripeAdapter.createTopUpCheckoutSession({
        tenantId,
        customerId,
        cents,
        successUrl: returnBaseUrl + '/topup/success?session_id={CHECKOUT_SESSION_ID}',
        cancelUrl: returnBaseUrl + '/topup/cancel',
        idemKey: 'topup:' + tenantId + ':' + cents + ':' + idempotencyKey,
      });
    } catch (err) {
      console.error('[AAL] top-up checkout failed for ' + tenantId + ': ' + (err && err.message));
      throw new ServiceError(502, 'could not start checkout');
    }
    if (!session || typeof session.url !== 'string' || session.url.length === 0) {
      throw new ServiceError(502, 'could not start checkout');
    }
    return { ok: true, url: session.url, checkoutUrl: session.url, sessionId: session.id };
  }
```
  Note: `ServiceError` extends `HttpError`; confirm `expose` is true for it (see `security/http-error.js`) so the router returns the message. If `expose` is not defaulted true, mirror the existing 503 pattern (it already uses `ServiceError(503, ...)`), so behavior matches.
- [ ] Delete the two obsolete tests: in `orchestrator/test/services.test.js` the tests named `createTopUp calls the Stripe adapter for the mapped customer` and `createTopUp awaits an async customer lookup ...`; in `orchestrator/test/security-topup.test.js` the tests `services.createTopUp passes a client-derived, stable idempotency key to Stripe` and `services.createTopUp rejects Infinity and over-cap before calling Stripe` (keep the latter's intent: it is covered by `parseTopUp` tests plus the new `validation runs before any Stripe call` test; if the `rejects Infinity` assertions are wanted, port them to use `createTopUpCheckoutSession: jest.fn()`). Keep `createTopUp rejects below the minimum top-up` in services.test.js (still valid).
- [ ] Run `npx jest orchestrator/test/services orchestrator/test/security-topup`. Expected: PASS.

## Task 3 - Webhook hardening (credit exactly once, fail closed)

**Files:** `orchestrator/stripe-webhook.js`, create `orchestrator/test/stripe-webhook-topup.test.js`.

- [ ] Write failing test:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { handleStripeEvent } = require('../stripe-webhook');
const wallet = require('../wallet');
const { createTenantContext } = require('../tenant-scope');
const { fromMicros } = require('../money-math');

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wh-topup-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const A = createTenantContext('tenant-a');
const B = createTenantContext('tenant-b');
const resolveTenant = (cus) => ({ cus_a: A, cus_b: B }[cus] || null);
const deps = () => ({ baseRunsDir: dir, resolveTenant, wallet, setTier: jest.fn() });

function pi(over = {}) {
  return {
    id: 'evt_1', type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1', customer: 'cus_a', amount_received: 2500, currency: 'usd',
      metadata: { kind: 'topup', tenant_id: 'tenant-a' }, ...over } },
  };
}

test('credits exactly the amount paid, in micros', async () => {
  const out = await handleStripeEvent(pi(), deps());
  expect(out).toEqual({ action: 'credited', tenantId: 'tenant-a', amountMicros: 25000000 });
  expect(fromMicros(wallet.balanceOfMicros(dir, A))).toBe('25.000000');
});

test('replaying the same event.id does not double-credit', async () => {
  await handleStripeEvent(pi(), deps());
  await handleStripeEvent(pi(), deps());
  expect(wallet.balanceOfMicros(dir, A)).toBe(25000000);
});

test('metadata tenant that disagrees with the customer tenant fails closed, no credit', async () => {
  await expect(handleStripeEvent(pi({ metadata: { kind: 'topup', tenant_id: 'tenant-b' } }), deps()))
    .rejects.toThrow(/tenant mismatch/);
  expect(wallet.balanceOfMicros(dir, A)).toBe(0);
  expect(wallet.balanceOfMicros(dir, B)).toBe(0);
});

test('missing metadata.tenant_id fails closed', async () => {
  await expect(handleStripeEvent(pi({ metadata: { kind: 'topup' } }), deps())).rejects.toThrow(/tenant_id/);
});

test('unlinked customer fails closed', async () => {
  await expect(handleStripeEvent(pi({ customer: 'cus_zzz' }), deps())).rejects.toThrow(/no tenant resolved/);
});

test('non-usd or non-integer amounts fail closed', async () => {
  await expect(handleStripeEvent(pi({ currency: 'eur' }), deps())).rejects.toThrow(/currency/);
  await expect(handleStripeEvent(pi({ amount_received: 0 }), deps())).rejects.toThrow(/amount/);
  await expect(handleStripeEvent(pi({ amount_received: 10.5 }), deps())).rejects.toThrow(/amount/);
});

test('checkout.session.completed is explicitly ignored (PI event is the only credit path)', async () => {
  const ev = { id: 'evt_cs', type: 'checkout.session.completed',
    data: { object: { id: 'cs_1', customer: 'cus_a', metadata: { kind: 'topup', tenant_id: 'tenant-a' }, amount_total: 2500 } } };
  const out = await handleStripeEvent(ev, deps());
  expect(out.action).toBe('ignored');
  expect(wallet.balanceOfMicros(dir, A)).toBe(0);
});

test('non-topup payment intents are ignored', async () => {
  const out = await handleStripeEvent(pi({ metadata: { kind: 'other' } }), deps());
  expect(out.action).toBe('ignored');
});
```

- [ ] Run it. Expected: FAIL on mismatch/currency/session tests.
- [ ] Edit `orchestrator/stripe-webhook.js`. Add at top: `const { createTenantContext } = require('./tenant-scope');` and `const { isMicros } = require('./money-math');`. Replace the body of the `payment_intent.succeeded` branch after the `kind !== 'topup'` early return (from `const customerId = pi.customer;` through the `wallet.creditWallet` call and return) with:

```js
    const customerId = pi.customer;
    const tenant = await resolveTenant(customerId);
    if (!tenant) {
      throw new Error(
        'no tenant resolved for topup payment_intent customer (fail closed): ' +
          JSON.stringify(customerId)
      );
    }

    const metaTenantId = pi.metadata && pi.metadata.tenant_id;
    if (typeof metaTenantId !== 'string' || metaTenantId.length === 0) {
      throw new Error('topup payment_intent has no metadata.tenant_id (fail closed)');
    }
    let metaTenant;
    try {
      metaTenant = createTenantContext(metaTenantId);
    } catch {
      throw new Error('topup payment_intent metadata.tenant_id is invalid (fail closed)');
    }
    if (metaTenant.tenantId !== tenant.tenantId) {
      throw new Error(
        'topup tenant mismatch (fail closed): customer maps to ' + tenant.tenantId +
          ' but metadata says ' + metaTenantId
      );
    }

    if (pi.currency !== 'usd') {
      throw new Error('topup currency must be usd (fail closed): ' + JSON.stringify(pi.currency));
    }
    const cents = pi.amount_received != null ? pi.amount_received : pi.amount;
    if (!Number.isSafeInteger(cents) || cents <= 0) {
      throw new Error('topup amount must be a positive integer cents value (fail closed)');
    }
    const amountMicros = cents * 10000;
    if (!isMicros(amountMicros)) {
      throw new Error('topup amount out of range (fail closed)');
    }

    await wallet.creditWallet(baseRunsDir, tenant, {
      amountMicros,
      stripeRef: pi.id,
      idemKey: event.id,
    });

    return { action: 'credited', tenantId: tenant.tenantId, amountMicros };
```
  (1 cent = 10000 micros; exact integer, no float.) Before the `customer.subscription.` branch add:

```js
  if (event.type === 'checkout.session.completed') {
    // The wallet is credited by payment_intent.succeeded alone. Crediting here too
    // would double-credit the same payment (different event ids defeat the idemKey).
    return { action: 'ignored', reason: 'credited via payment_intent.succeeded' };
  }
```
  Update the file header comment's first bullet only if it contradicts; it does not.
- [ ] Run `npx jest orchestrator/test/stripe-webhook-topup.test.js`. Expected: PASS.
- [ ] Update existing fixtures that now fail closed (tenant must match what `cus_*` resolves to in each test). Files and lines found by `rg "kind: 'topup'" orchestrator`: `c10-criteria.test.js:94`, `pg-tenant-store.test.js:184`, `security-errors.test.js:63` (only checks a 500 path; verify it still passes), `stripe-webhook-endpoint.test.js:36`, `stripe-webhook.test.js:28`, `webhook-credit-integration.test.js:20,76`. For each, add `tenant_id: '<the tenant that the test's resolveTenant returns for that customer>'` into the `metadata` object; for `stripe-webhook.test.js` the `topupEvent(id, customerId, amounts)` helper needs a `tenantId` argument or default `tenant.tenantId` (read the test's `tenant` variable). Also add `currency: 'usd'` to those event objects. Test cases intentionally using an unmapped customer (`cus_unknown`) keep expecting the "no tenant resolved" error (the customer check runs first).
- [ ] Run `npx jest orchestrator/test` focused on webhook files: `npx jest stripe-webhook c10-criteria webhook-credit security-errors pg-tenant-store`. Expected: all pass (pg integration suites skip without Docker).

## Task 4 - server.js: dispatch aliases, buildDeps, success/cancel pages, rate limit

**Files:** `orchestrator/server.js` (`dispatch`, `buildDeps` only), `orchestrator/security/config.js`, `web/topup-success.html`, `web/topup-cancel.html`.

- [ ] Create `web/topup-success.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Payment received</title>
</head>
<body>
  <h1>Payment received</h1>
  <p>Your wallet is credited as soon as Stripe confirms the payment. This usually takes a few seconds.</p>
  <p><a href="/web/dashboard.html">Back to the dashboard</a></p>
</body>
</html>
```
  and `web/topup-cancel.html` (same shell, title `Top-up cancelled`, body `<h1>Top-up cancelled</h1><p>No charge was made.</p>` and the same dashboard link). Verify `web/dashboard.html` exists (it does); if W1 already renamed it, link `/web/` instead. No scripts, no inline handlers (CSP-safe).
- [ ] Failing test first, append to `orchestrator/test/server-dispatch.test.js` (reuse its existing helpers; if it builds `staticWeb` fakes, pass `staticWeb: jest.fn(p => ({ status: 200, body: p, contentType: 'text/html' }))`):

```js
test('GET /topup/success and /topup/cancel alias to the static pages', async () => {
  const staticWeb = jest.fn((p) => ({ status: 200, body: p, contentType: 'text/html; charset=utf-8' }));
  const deps = { apiRouter: jest.fn(), webhookHandler: jest.fn(), staticWeb, env: {} };
  const ok = await dispatch({ method: 'GET', path: '/topup/success', headers: {}, rawBody: '' }, deps);
  const cx = await dispatch({ method: 'GET', path: '/topup/cancel', headers: {}, rawBody: '' }, deps);
  expect(ok.body).toBe('/web/topup-success.html');
  expect(cx.body).toBe('/web/topup-cancel.html');
  expect(deps.apiRouter).not.toHaveBeenCalled();
});
```
  Run: expect FAIL (404 through router).
- [ ] Edit `dispatch` in `server.js`: above `async function dispatch` add

```js
const TOPUP_PAGES = {
  '/topup/success': '/web/topup-success.html',
  '/topup/cancel': '/web/topup-cancel.html',
};
```
  and inside the `if (method === 'GET') {` block add `if (TOPUP_PAGES[reqPath]) return staticWeb(TOPUP_PAGES[reqPath]);` as the first line. These pages are unauthenticated static HTML (Stripe redirects a browser with no bearer token), which is correct; they reveal nothing.
- [ ] Edit `buildDeps`: change signature to `async function buildDeps(env = process.env, { fetchImpl, adapters, stripeClient } = {})`. Replace the stripe block with:

```js
  let stripeAdapter = null;
  if (env.STRIPE_SECRET_KEY || stripeClient) {
    const Stripe = require('stripe');
    stripeAdapter = createStripeAdapter(stripeClient || new Stripe(env.STRIPE_SECRET_KEY), {
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    });
  }
```
  Remove the `stripeTestPaymentMethod: env.STRIPE_TEST_PM || 'pm_card_visa',` line from `config` and add `returnBaseUrl: resolveReturnBase(env),`. Add above `buildDeps`:

```js
function resolveReturnBase(env) {
  const base = String(env.APP_BASE_URL || 'https://api.greensidegaming.org').replace(/\/+$/, '');
  let u;
  try { u = new URL(base); } catch { throw new Error('APP_BASE_URL is not a valid URL'); }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) {
    throw new Error('APP_BASE_URL must be https (http only for localhost)');
  }
  return base;
}
```
  Keep the existing `webhookHandler` wiring unchanged (D9 owns it).
- [ ] Edit `orchestrator/security/config.js` `rateLimits`: add `'/wallet/topup': { limit: 10, windowMs: 60000 },` (stops Checkout Session spam). Add one assertion to `security-config.test.js`: `expect(d.rateLimits['/wallet/topup']).toEqual({ limit: 10, windowMs: 60000 });`.
- [ ] Run `npx jest server-dispatch security-config server-hardening server-e2e`. Expected: PASS. If a hardening test counts rate-limited routes, adjust it.

## Task 5 - Seam test: top-up to credit over real HTTP

**File:** create `orchestrator/test/topup-flow.seam.test.js`. Uses the real `Stripe` class only for offline `webhooks.constructEvent` / `generateTestHeaderString` (no network, key is a dummy), and fakes `customers`/`checkout`.

```js
'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');
const { buildDeps, createServer } = require('../server');
const { createStub } = require('../../adapters/stub');
const { createTenantContext } = require('../tenant-scope');
const { balanceOfMicros } = require('../wallet');
const { fromMicros } = require('../money-math');

const JWT = 'seam-test-secret-0123456789abcdef';
const WHSEC = 'whsec_seamtest';
const KEY = 'abcd1234abcd1234';
let tmp, runsDir, server, base, fake, tenantStorePath;

function token(t) { return jwt.sign({ tenant_id: t }, JWT, { algorithm: 'HS256' }); }

async function api(method, p, tenantId, body) {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token(tenantId) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

function signedEvent(event) {
  const payload = JSON.stringify(event);
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  return fetch(base + '/stripe/webhook', {
    method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': header }, body: payload,
  }).then(async r => ({ status: r.status, body: await r.json() }));
}

function piEvent(id, customer, tenantId, cents) {
  return { id, object: 'event', type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_' + id, customer, amount_received: cents, currency: 'usd',
      metadata: { kind: 'topup', tenant_id: tenantId } } } };
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-topup-seam-'));
  runsDir = path.join(tmp, 'runs');
  tenantStorePath = path.join(tmp, 'tenant-store.json');
  const real = new Stripe('sk_test_dummy');
  let n = 0;
  fake = {
    webhooks: real.webhooks,
    customers: { create: jest.fn(async () => ({ id: 'cus_' + (++n) })) },
    checkout: { sessions: { create: jest.fn(async (params) => ({ id: 'cs_' + (++n), url: 'https://checkout.stripe.com/c/pay/x', params })) } },
  };
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
  const stub = () => createStub({ status: 'OK', costUsd: 0 });
  const deps = await buildDeps(
    { AAL_RUNS_DIR: runsDir, AAL_LOGS_DIR: path.join(tmp, 'logs'), AAL_TENANT_STORE: tenantStorePath,
      JWT_SECRET: JWT, JWT_ALG: 'HS256', STRIPE_WEBHOOK_SECRET: WHSEC, APP_BASE_URL: 'http://localhost:8080' },
    { stripeClient: fake, adapters: { 'input-ai': stub(), 'build-ai': stub(), 'qa-ai': stub(), 'uat-create': stub() } }
  );
  server = createServer(deps);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});

afterAll(async () => {
  await new Promise(r => server.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY;
});

test('top-up -> session -> signed webhook -> wallet credited once', async () => {
  const r = await api('POST', '/wallet/topup', 'tenant-a', { amountUsd: 25, idempotencyKey: KEY });
  expect(r.status).toBe(200);
  expect(r.body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
  const params = fake.checkout.sessions.create.mock.calls[0][0];
  expect(params.mode).toBe('payment');
  expect(params.line_items[0].price_data.unit_amount).toBe(2500);
  expect(params.payment_intent_data.metadata).toEqual({ kind: 'topup', tenant_id: 'tenant-a' });
  expect(params.success_url).toBe('http://localhost:8080/topup/success?session_id={CHECKOUT_SESSION_ID}');
  const customerId = fake.checkout.sessions.create.mock.calls[0][0].customer;

  const ctx = createTenantContext('tenant-a');
  expect(balanceOfMicros(runsDir, ctx)).toBe(0);

  const ev = piEvent('evt_seam_1', customerId, 'tenant-a', 2500);
  expect((await signedEvent(ev)).status).toBe(200);
  expect(fromMicros(balanceOfMicros(runsDir, ctx))).toBe('25.000000');

  expect((await signedEvent(ev)).status).toBe(200);
  expect(fromMicros(balanceOfMicros(runsDir, ctx))).toBe('25.000000');
});

test('second top-up reuses the linked customer', async () => {
  const before = fake.customers.create.mock.calls.length;
  await api('POST', '/wallet/topup', 'tenant-a', { amountUsd: 10, idempotencyKey: 'zzzz9999zzzz9999' });
  expect(fake.customers.create.mock.calls.length).toBe(before);
});

test('wrong-tenant metadata fails closed with 500 and credits nobody', async () => {
  await api('POST', '/wallet/topup', 'tenant-b', { amountUsd: 10, idempotencyKey: KEY });
  const cusB = fake.checkout.sessions.create.mock.calls.at(-1)[0].customer;
  const out = await signedEvent(piEvent('evt_seam_bad', cusB, 'tenant-a', 1000));
  expect(out.status).toBe(500);
  expect(balanceOfMicros(runsDir, createTenantContext('tenant-b'))).toBe(0);
  expect(fromMicros(balanceOfMicros(runsDir, createTenantContext('tenant-a')))).toBe('25.000000');
});

test('bad signature is rejected with 400 and credits nothing', async () => {
  const res = await fetch(base + '/stripe/webhook', {
    method: 'POST', headers: { 'stripe-signature': 't=1,v1=deadbeef' }, body: JSON.stringify(piEvent('evt_x', 'cus_1', 'tenant-a', 999)),
  });
  expect(res.status).toBe(400);
});

test('GET /topup/success serves the static page without a token', async () => {
  const res = await fetch(base + '/topup/success?session_id=cs_1');
  expect(res.status).toBe(200);
  expect(await res.text()).toMatch(/Payment received/);
});
```
- [ ] Run `npx jest orchestrator/test/topup-flow.seam.test.js`. Expected: 5 passed. Typical failures: (a) `AAL_TENANT_STORE` file store `customerIdFor` returns the first customer for tenant, fine; (b) if the JWT authenticator derives tenant from a claim other than `tenant_id`, copy the claim name from `server-e2e.test.js` `token()`; (c) the first test reads `customer` from the create call params, which requires Task 2 to pass `customerId` through (it does).
- [ ] Note: the rate limiter allows 10/min/IP on `/wallet/topup`; this suite makes 3 calls.

## Task 6 - app client contract

**Files:** `app/src/api/backendClient.js` (`createTopUp` only), `app/src/api/backendClient.test.js`.

- [ ] Add failing test to `backendClient.test.js` (follow its existing fetch-mock style; check how it builds the client and a `res(...)` helper at the top of the file and reuse them):

```js
test('createTopUp resolves the Checkout url and rejects a response without one', async () => {
  const fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, url: 'https://checkout.stripe.com/c/pay/x', sessionId: 'cs_1' }) })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.greensidegaming.org', getToken: () => 'jwt' });
  const out = await client.createTopUp({ amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' });
  expect(out.url).toBe('https://checkout.stripe.com/c/pay/x');
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' });
  await expect(client.createTopUp({ amountUsd: 10 })).rejects.toThrow(/checkout url/);
});
```
- [ ] Replace `createTopUp` in `backendClient.js`:

```js
    createTopUp: async ({ amountUsd, idempotencyKey }) => {
      const out = await call('/wallet/topup', {
        method: 'POST',
        body: { amountUsd, idempotencyKey: idempotencyKey || globalThis.crypto.randomUUID().replace(/-/g, '') },
      });
      if (!out || typeof out.url !== 'string' || !/^https:\/\//.test(out.url)) {
        throw new Error('backend /wallet/topup returned no checkout url');
      }
      return out;
    },
```
  The https check keeps `javascript:` or other schemes out of `shell.openExternal`. Opening the URL is the Electron caller's job (A-lane). If `mockBackend.js createTopUp` returns a balance object, leave it (mock only); if `mockBackend.test.js` asserts parity with the real client shape, add `url: 'https://checkout.stripe.com/mock'` to the mock result.
- [ ] Run `npx jest app/src/api`. Expected: PASS.

## Task 7 - Env docs and bootstrap

- [ ] `.env.example`: delete the `STRIPE_TEST_PM` two lines. Replace the Stripe block with:

```
# Stripe (use sk_test_ / whsec_ from test mode until launch).
STRIPE_SECRET_KEY=sk_test_xxx
# Local: `stripe listen --forward-to http://localhost:8080/stripe/webhook` prints it.
# Prod: the signing secret of the endpoint https://api.greensidegaming.org/stripe/webhook.
# The endpoint must send payment_intent.succeeded (the only wallet credit event).
STRIPE_WEBHOOK_SECRET=whsec_xxx
# Origin that serves this API and /topup/success + /topup/cancel (Checkout return URLs).
# Default https://api.greensidegaming.org. https required except localhost.
APP_BASE_URL=http://localhost:8080
```
- [ ] `scripts/stripe-bootstrap.js`: in `enabled_events` replace `'checkout.session.completed'` with `'payment_intent.succeeded'` (keep the three others). Webhook URL already `/stripe/webhook`. Update the DRY_RUN message nothing else. Run `node scripts/stripe-bootstrap.js --dry-run`; expected output lists the `/stripe/webhook` URL.
- [ ] Prove the test token is gone: `rg -n "STRIPE_TEST_PM|stripeTestPaymentMethod|pm_card_visa" orchestrator adapters app/src scripts .env.example`. Expected: only `adapters/test/stripe.test.js` (allowed) and possibly docs. Nothing in `orchestrator/*.js` or `.env.example`.

## Task 8 - Full verification

- [ ] `npm test 2>&1 | Select-Object -Last 25`. Expected: green; count = Task 0 baseline plus ~35 new tests; pg suites still skipped if Docker is down. READ the summary; do not trust exit code alone.
- [ ] `node scripts/secret-scan.js` and a non-ASCII check on touched files: `rg -n "[^\x00-\x7F]" adapters/stripe.js orchestrator/services.js orchestrator/stripe-webhook.js orchestrator/server.js web/topup-*.html app/src/api/backendClient.js .env.example docs/superpowers/plans/ras-launch/s2b-stripe-checkout-topup.md`. Expected: no matches.
- [ ] Update INDEX.md status tracker: add row `P1 | done | <test count>; live Stripe check not run` (only after the above is green).

## Not run offline (owner action required)

1. Live Stripe test-mode round trip: needs `STRIPE_SECRET_KEY=sk_test_...`, `STRIPE_WEBHOOK_SECRET` from `stripe listen --forward-to http://localhost:8080/stripe/webhook`; then: log in, click Top Up, pay with 4242 4242 4242 4242, confirm redirect to `/topup/success`, wallet balance +amount, `stripe events resend <evt>` shows no second credit.
2. Verify the dashboard webhook endpoint (prod) subscribes to `payment_intent.succeeded`; run `node scripts/stripe-bootstrap.js` with real keys only if the endpoint does not exist.
3. Postgres path: P1 tests use the flat-file tenant store. `pg-tenant-store` `linkCustomer`/`customerIdFor` are covered by D4 suites, which have not run against real Postgres (Docker down). Run them before trusting production (Neon) wiring.
4. Cloudflare Tunnel reachability of `/topup/success` and `/stripe/webhook` from the public internet (I1).
5. Real browser check that the CSP from `securityHeaders` does not block the minimal success page (no scripts are used, so none is expected).

## Self-Review

- Goal coverage: (1) customer create + link + Session + `{url}` = Tasks 1-2, 5; (2) exactly-once credit, tenant cross-check, ignore of session.completed with a test = Task 3; (3) test PM removed from services/buildDeps/.env, adapter off-session guarded = Tasks 1, 4, 7; (4) success/cancel routing + pages = Task 4; (5) app contract = Task 6; (6) unit + seam tests incl. replay and wrong-tenant = Tasks 3, 5; (7) env docs, bootstrap = Task 7.
- Verified facts, not guessed: Stripe 22.2.2 param names from the installed `Sessions.d.ts`; `generateTestHeaderString` exists on `Stripe.webhooks`; `fromMicros` is a string; `parseTopUp` returns `{amountUsd, cents, idempotencyKey}`; file tenant store is sync, pg async (all calls awaited); `createTenantContext` regex accepts the `u-<slug>-<hex>` auto ids.
- Placeholders: none intended. Two executor lookups are flagged explicitly (JWT claim name in the seam test copied from `server-e2e.test.js`; existing fixture tenant names in Task 3).
- Risks: (a) D7 may rename `tenantStore` injection or make wallet async; mitigations stated in Inputs. (b) Fixture churn in 6 test files from the stricter webhook (Task 3 lists each). (c) Return base default deviates from the first suggestion (decision 6); flagged for the owner. (d) Stripe idempotency keys expire in 24h, so a very late retry of the same client key makes a new Session; harmless because credit is keyed on `event.id` and each paid PI is a distinct payment.
- Not in scope: refunds/disputes (no debit-on-refund), subscriptions, saved payment methods, `server/index.js` removal (S1g), and rewiring wallet to micros-only/async (D9).
