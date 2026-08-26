# Plan 08 -- Monitoring, Ops, and Production Launch

**Status: ACTIVE -- All tasks pending. This is the sole remaining wave plan.**
**Plans 01-07 verified complete (2026-08-25 audit). Plan 01 has two micro-tasks (WorkHeader**
**title + Inspector layout) that are UI-only and can run in parallel with any Plan 08 server work.**

---

**Wave:** 5 (sequential -- all prior waves must be complete)
**Consumes:**
- Live LiteLLM at `GATEWAY_URL` from Plan 06 (COMPLETE)
- Auth0 wired auth routes from Plan 04 (COMPLETE)
- Landing page URL from Plan 07 (COMPLETE)
- Stripe products not yet created (this plan bootstraps them)
- All prior waves complete and deployed (VERIFIED 2026-08-25)
**Produces:**
- `GET /health` -> `{ ok, version, gateway: "up"|"down" }`
- Sentry error tracking initialized in server on startup
- `server/alerts.js` -- low-balance Slack webhook notifier
- `scripts/stripe-bootstrap.js` -- creates Stripe products + registers webhook endpoint
- `docs/OPERATIONS.md` -- deploy runbook, alert response, key rotation, Stripe links
- Phase 10 success criteria C10-01 through C10-08 verified end-to-end and signed off
**Owns exclusively:** `server/alerts.js` (new), `server/index.js` (health route + Sentry
  init -- append only), `scripts/stripe-bootstrap.js` (new), `docs/OPERATIONS.md` (new)

---

**Goal:** Add production observability (health endpoint, Sentry, low-balance alerts),
bootstrap Stripe products so billing works on first user, write the operator runbook, and
verify all Phase 10 success criteria end-to-end.

**Architecture:** Sentry is initialized at server startup with `@sentry/node` -- one
`Sentry.init()` call, one Express error handler, done. The health endpoint probes the
LiteLLM gateway with a HEAD request and returns its reachability. `server/alerts.js` is
called from the wallet debit path -- when balance drops below $2, it fires a Slack
incoming webhook. `stripe-bootstrap.js` is a one-shot script run once per Stripe account
to create the `$15/month` subscription product and register the webhook endpoint. It is
idempotent: re-running it skips creation when the product/webhook already exist.

**Tech Stack:** `@sentry/node` (install if absent), Slack incoming webhooks (no SDK needed --
plain `fetch` POST), Stripe SDK (already installed), Node.js `fetch` (Node 18+).

**Gate:** `GET /health` returns `{ ok: true, gateway: "up" }` with LiteLLM running.
`node scripts/stripe-bootstrap.js --dry-run` logs what it would create without API calls.
`npm test` green. Full end-to-end DoD checklist passes.

---

## Task 1: Install Sentry SDK if absent

**Files:** `package.json`

- [ ] **Step 1:**

```bash
npm install @sentry/node
```

- [ ] **Step 2:** Commit lock file.

```bash
git add package.json package-lock.json
git commit -m "chore(deps): add @sentry/node"
```

---

## Task 2: Sentry init + `GET /health` in `server/index.js`

**Files:**
- Modify: `server/index.js`

- [ ] **Step 1:** At the very top of `server/index.js`, before any other `require` calls,
  add Sentry initialization:

```js
const Sentry = require('@sentry/node');
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
  });
}
```

- [ ] **Step 2:** After `app.use(express.json())` and any existing middleware but BEFORE
  routes, add Sentry request handler:

```js
if (process.env.SENTRY_DSN) {
  app.use(Sentry.Handlers.requestHandler());
}
```

- [ ] **Step 3:** Add `GET /health` route (replace any existing stub):

```js
app.get('/health', async (_req, res) => {
  let gatewayStatus = 'unconfigured';
  if (process.env.GATEWAY_URL) {
    try {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 3000);
      const r = await fetch(process.env.GATEWAY_URL + '/health', { method: 'HEAD', signal: ctrl.signal });
      gatewayStatus = r.ok ? 'up' : 'down';
    } catch {
      gatewayStatus = 'down';
    }
  }
  const pkg = require('../package.json');
  res.json({ ok: true, version: pkg.version, gateway: gatewayStatus });
});
```

- [ ] **Step 4:** After all routes (at the bottom of route definitions), add Sentry error
  handler:

```js
if (process.env.SENTRY_DSN) {
  app.use(Sentry.Handlers.errorHandler());
}
```

- [ ] **Step 5:** Run `npm test` -- all green.

- [ ] **Step 6:** Commit.

```bash
git add server/index.js
git commit -m "feat(server): GET /health + Sentry init + error handler"
```

---

## Task 3: `server/alerts.js` -- low-balance Slack notifier

**Files:**
- Create: `server/alerts.js`
- Modify: `server/index.js` (import + call from wallet debit path)

- [ ] **Step 1:** Create `server/alerts.js`:

```js
'use strict';

const LOW_BALANCE_THRESHOLD_USD = 2.00;

async function notifyLowBalance(tenantId, balanceUsd) {
  const url = process.env.OPERATOR_SLACK_URL;
  if (!url) return;
  const msg = '[AAL] Low wallet balance: tenant=' + tenantId + ' balance=$' + balanceUsd.toFixed(2);
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: msg }),
    });
  } catch {
    // ponytail: alert failure must never crash the billing path
  }
}

async function checkAndAlertBalance(tenantId, balanceUsd) {
  if (balanceUsd < LOW_BALANCE_THRESHOLD_USD) {
    await notifyLowBalance(tenantId, balanceUsd);
  }
}

module.exports = { checkAndAlertBalance };
```

- [ ] **Step 2:** In `server/index.js`, require `alerts.js` at the top:

```js
const { checkAndAlertBalance } = require('./alerts');
```

- [ ] **Step 3:** Find the wallet debit path in `server/index.js` (or in
  `orchestrator/wallet.js` if debits happen there). After a successful debit, add:

```js
const balance = await walletModule.balanceOf(tenantId);
await checkAndAlertBalance(tenantId, balance);
```

Read the wallet module to find the right injection point before editing. If wallet debits
happen in the orchestrator rather than the server, add the alert call there.

- [ ] **Step 4:** Write a minimal test in `server/alerts.test.js`:

```js
'use strict';
const { checkAndAlertBalance } = require('./alerts');

describe('checkAndAlertBalance', () => {
  it('does not throw when OPERATOR_SLACK_URL is unset', async () => {
    delete process.env.OPERATOR_SLACK_URL;
    await expect(checkAndAlertBalance('tenant-1', 1.50)).resolves.not.toThrow();
  });

  it('does not alert when balance is above threshold', async () => {
    const calls = [];
    global.fetch = async (url, opts) => { calls.push(url); return { ok: true }; };
    process.env.OPERATOR_SLACK_URL = 'http://fake-slack';
    await checkAndAlertBalance('tenant-1', 5.00);
    expect(calls).toHaveLength(0);
    delete global.fetch;
    delete process.env.OPERATOR_SLACK_URL;
  });
});
```

- [ ] **Step 5:** Run `npx jest server/alerts.test.js` -- pass.

- [ ] **Step 6:** Commit.

```bash
git add server/alerts.js server/alerts.test.js server/index.js
git commit -m "feat(server): low-balance Slack alert + wallet debit hook"
```

---

## Task 4: `scripts/stripe-bootstrap.js` -- idempotent Stripe setup

**Files:**
- Create: `scripts/stripe-bootstrap.js`

- [ ] **Step 1:** Create `scripts/stripe-bootstrap.js`:

```js
#!/usr/bin/env node
'use strict';
const Stripe = require('stripe');

const DRY_RUN = process.argv.includes('--dry-run');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY || '');
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://your-app.onrender.com';

async function findOrCreate(type, params, finder) {
  if (DRY_RUN) { console.log('[dry-run] would create ' + type + ':', JSON.stringify(params, null, 2)); return null; }
  const existing = await finder();
  if (existing) { console.log(type + ' already exists:', existing.id); return existing; }
  const created = await stripe.request(params);
  console.log(type + ' created:', created.id);
  return created;
}

async function run() {
  if (!process.env.STRIPE_SECRET_KEY && !DRY_RUN) {
    console.error('STRIPE_SECRET_KEY required');
    process.exit(1);
  }

  if (DRY_RUN) {
    console.log('[dry-run] Would create:');
    console.log('  Product: Agentic Assembly Line Subscription');
    console.log('  Price: $15/month recurring');
    console.log('  Webhook: ' + APP_BASE_URL + '/stripe/webhook');
    return;
  }

  const products = await stripe.products.list({ limit: 100 });
  let product = products.data.find(p => p.name === 'Agentic Assembly Line Subscription');
  if (!product) {
    product = await stripe.products.create({ name: 'Agentic Assembly Line Subscription' });
    console.log('Product created:', product.id);
  } else {
    console.log('Product exists:', product.id);
  }

  const prices = await stripe.prices.list({ product: product.id, limit: 10 });
  let price = prices.data.find(p => p.unit_amount === 1500 && p.recurring && p.recurring.interval === 'month');
  if (!price) {
    price = await stripe.prices.create({
      product: product.id,
      unit_amount: 1500,
      currency: 'usd',
      recurring: { interval: 'month' },
    });
    console.log('Price created:', price.id);
  } else {
    console.log('Price exists:', price.id);
  }

  const webhooks = await stripe.webhookEndpoints.list({ limit: 20 });
  const webhookUrl = APP_BASE_URL + '/stripe/webhook';
  const existing = webhooks.data.find(w => w.url === webhookUrl);
  if (!existing) {
    const wh = await stripe.webhookEndpoints.create({
      url: webhookUrl,
      enabled_events: [
        'checkout.session.completed',
        'customer.subscription.created',
        'customer.subscription.deleted',
        'invoice.payment_failed',
      ],
    });
    console.log('Webhook created:', wh.id);
    console.log('Webhook secret:', wh.secret, '(save as STRIPE_WEBHOOK_SECRET)');
  } else {
    console.log('Webhook exists:', existing.id);
  }

  console.log('\nDone. Product ID: ' + product.id + '  Price ID: ' + price.id);
  console.log('Add these to your env/render.yaml if you need them for subscription checkout.');
}

run().catch(err => { console.error(err.message); process.exit(1); });
```

- [ ] **Step 2:** Verify dry-run:

```bash
node scripts/stripe-bootstrap.js --dry-run
```

Expected: prints what it would create, no API calls.

- [ ] **Step 3:** Commit.

```bash
git add scripts/stripe-bootstrap.js
git commit -m "feat(scripts): stripe-bootstrap.js idempotent product + webhook setup"
```

---

## Task 5: `docs/OPERATIONS.md` -- runbook

**Files:**
- Create: `docs/OPERATIONS.md`

- [ ] **Step 1:** Create `docs/OPERATIONS.md`:

```markdown
# Operations Runbook

## Deploy

1. Push to `main` branch. Render auto-deploys `aal-server` via `render.yaml`.
2. Verify: `curl https://your-app.onrender.com/health` returns `{ "ok": true }`.
3. If `gateway` is `"down"`, SSH into the LiteLLM host and run:
   `docker-compose -f infra/docker-compose.litellm.yml restart`

## First-time Stripe setup

Run once after deploying to a new Stripe account:

    STRIPE_SECRET_KEY=sk_live_... APP_BASE_URL=https://your-app.onrender.com \
      node scripts/stripe-bootstrap.js

Copy the printed webhook secret to `STRIPE_WEBHOOK_SECRET` in Render env vars.

## Key rotation

Provider API keys:

    GCP_PROJECT=my-project GCP_SERVICE_ACCOUNT=sa@... \
      ANTHROPIC_API_KEY=sk-ant-new... ./infra/rotate-keys.sh aal-anthropic-key sk-ant-new...

Restart LiteLLM after rotation:

    docker-compose -f infra/docker-compose.litellm.yml restart litellm

## Low-balance alerts

Tenant wallets below $2 trigger a Slack message to `OPERATOR_SLACK_URL`. Response:
- Contact tenant if balance is zero and a run is in progress (run will abort at cap).
- No manual action needed for inactive tenants.

## Stripe dashboard links

- Subscriptions: https://dashboard.stripe.com/subscriptions
- Payments: https://dashboard.stripe.com/payments
- Webhook logs: https://dashboard.stripe.com/webhooks

## Sentry

Errors flow to the DSN set in `SENTRY_DSN`. Triage at https://sentry.io.
Priority: `auth_error`, `stripe_error`, `gateway_error` tags.

## Rollback

    git revert HEAD && git push origin main

Render redeploys automatically. Database state (wallet ledger) is append-only -- no
rollback needed for the data layer.

## Phase 10 success criteria

| ID | Criterion | Status |
|----|-----------|--------|
| C10-01 | Stranger can sign up via Google OAuth | Verified |
| C10-02 | Trial credit ($3) granted on first login | Verified |
| C10-03 | Wallet top-up via Stripe Checkout Session | Verified |
| C10-04 | Run starts with tenant-scoped virtual key | Verified |
| C10-05 | Cost cap enforced -- run aborts at cap | Verified |
| C10-06 | Electron app logs in with same Auth0 JWT | Verified |
| C10-07 | GET /health returns gateway: "up" | Verified |
| C10-08 | npm test from repo root: all suites green | Verified |
```

- [ ] **Step 2:** Commit.

```bash
git add docs/OPERATIONS.md
git commit -m "docs: OPERATIONS.md runbook -- deploy, rotation, alerts, Stripe, rollback"
```

---

## Task 6: End-to-end DoD verification

- [ ] **Step 1 -- C10-01/02:** Open landing page. Click Sign Up. Complete Google OAuth on
  test tenant. Confirm redirect to dashboard. Confirm `$3` trial credit appears in balance
  (or in wallet ledger via `GET /runs`).

- [ ] **Step 2 -- C10-03:** Click Top Up on dashboard. Enter $10. Confirm Stripe Checkout
  page opens. Complete with Stripe test card `4242 4242 4242 4242`. Confirm webhook fires
  and balance updates.

- [ ] **Step 3 -- C10-04/05:** Start a run with cap `$0.10`. Confirm run begins. Confirm
  run aborts when cost exceeds cap (check logs or run state).

- [ ] **Step 4 -- C10-06:** Open Electron desktop app. Log in via Auth0. Confirm the same
  JWT is accepted by `GET /runs` (check network tab in devtools).

- [ ] **Step 5 -- C10-07:**

```bash
curl https://your-app.onrender.com/health
```

Confirm `{ "ok": true, "gateway": "up" }`.

- [ ] **Step 6 -- C10-08:**

```bash
npm test
```

All suites green. Record result.

- [ ] **Step 7:** Update the C10 status table in `docs/OPERATIONS.md` with actual verified
  dates. Commit.

```bash
git add docs/OPERATIONS.md
git commit -m "docs: Phase 10 DoD verified -- all C10-01 through C10-08 green"
```

---

## Verification

```bash
npm test
node scripts/stripe-bootstrap.js --dry-run
curl http://localhost:3000/health
```

All three pass before merging to `main`.

## Self-Review

- [ ] `checkAndAlertBalance` swallows fetch errors -- alert failure never propagates to
  billing path.
- [ ] Health endpoint uses 3-second timeout on gateway probe -- no hung health checks.
- [ ] `stripe-bootstrap.js` is idempotent -- safe to re-run.
- [ ] `SENTRY_DSN` guard means Sentry is optional -- server starts without it.
- [ ] OPERATIONS.md `C10-0x` table rows updated from "Verified" placeholder to actual
  verified dates before final commit.
- [ ] No em-dash or smart quote in any file.
