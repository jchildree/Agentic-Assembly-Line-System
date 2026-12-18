'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const Stripe = require('stripe');
const { buildDeps, dispatch } = require('../../server');
const { signStripePayload } = require('./stripe-signing');

const WEBHOOK_SECRET = 'whsec_billing_harness_fixture';
const JWT_SECRET = 'billing-harness-jwt-secret-0123456789abcdef';
const API_KEY = 'sk_test_billing_harness_no_network';

// Real Stripe SDK signature verification (webhooks.constructEvent); only the
// network-bound resources (customers, checkout sessions) are faked.
function makeStripeClient() {
  const real = new Stripe(API_KEY);
  const sessions = [];
  let custSeq = 0;
  return {
    sessions,
    webhooks: real.webhooks,
    customers: {
      create: async () => ({ id: 'cus_harness_' + (++custSeq) }),
    },
    checkout: {
      sessions: {
        create: async (params) => {
          const session = { id: 'cs_harness_' + (sessions.length + 1), url: 'https://checkout.stripe.test/c/' + (sessions.length + 1), params };
          sessions.push(session);
          return session;
        },
      },
    },
  };
}

function baseEnv(runsDir, extraEnv) {
  return {
    AAL_RUNS_DIR: runsDir,
    AAL_ADAPTERS: 'stub',
    STORAGE_BACKEND: 'file',
    STRIPE_SECRET_KEY: API_KEY,
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    JWT_SECRET,
    ...extraEnv,
  };
}

async function assemble(backend, env, runsDir, extra = {}) {
  const stripeClient = makeStripeClient();
  const deps = await buildDeps(env, { stripeClient });
  const store = deps.store;
  return {
    backend,
    env,
    runsDir,
    deps,
    store,
    stripeClient,
    tokenFor(tenantId) {
      return jwt.sign({ tenant_id: tenantId, sub: tenantId }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
    },
    async tenantCtx(tenantId) {
      return require('../../tenant-scope').createTenantContext(tenantId);
    },
    async linkCustomer(customerId, tenantId) {
      return store.tenants.upsertStripeCustomer(require('../../tenant-scope').createTenantContext(tenantId), customerId);
    },
    async balanceMicros(tenantId) {
      return store.ledger.balanceOf(require('../../tenant-scope').createTenantContext(tenantId));
    },
    async creditRows(tenantId) {
      const rows = await store.ledger.readTenantRows(require('../../tenant-scope').createTenantContext(tenantId));
      return rows.filter(r => r && r.kind === 'credit');
    },
    async cleanup() {
      await store.close();
      if (extra.afterClose) await extra.afterClose();
      fs.rmSync(runsDir, { recursive: true, force: true });
    },
  };
}

async function createBillingHarness(extraEnv = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-billing-e2e-'));
  return assemble('file', baseEnv(runsDir, extraEnv), runsDir);
}

// Requires a real Postgres at TEST_DATABASE_URL (never a production URL).
async function createPostgresHarness(extraEnv = {}) {
  const { testPool, resetDb } = require('./pg-test-support');
  const resetPool = testPool(2);
  await resetDb(resetPool);
  await resetPool.end();
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-billing-pg-'));
  const env = baseEnv(runsDir, {
    STORAGE_BACKEND: 'postgres',
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    PG_SSL: process.env.PG_SSL || 'disable',
    ...extraEnv,
  });
  return assemble('postgres', env, runsDir);
}

function rawRequest(harness, { method, path: reqPath, headers = {}, rawBody = '' }) {
  return dispatch({ method, path: reqPath, headers, rawBody }, harness.deps);
}

async function postWebhook(harness, event, opts = {}) {
  const rawBody = JSON.stringify(event);
  const signature =
    opts.signature !== undefined ? opts.signature : signStripePayload(rawBody, WEBHOOK_SECRET);
  return rawRequest(harness, {
    method: 'POST',
    path: '/stripe/webhook',
    headers: { 'stripe-signature': signature },
    rawBody,
  });
}

function postTopup(harness, tenantId, body) {
  return rawRequest(harness, {
    method: 'POST',
    path: '/wallet/topup',
    headers: { authorization: 'Bearer ' + harness.tokenFor(tenantId) },
    rawBody: JSON.stringify(body),
  });
}

function getWallet(harness, tenantId) {
  return rawRequest(harness, {
    method: 'GET',
    path: '/wallet',
    headers: { authorization: 'Bearer ' + harness.tokenFor(tenantId) },
  });
}

async function healthContract(harness) {
  return rawRequest(harness, { method: 'GET', path: '/health' });
}

function topupPaymentIntentEvent(overrides = {}) {
  const object = {
    id: 'pi_harness_topup_1',
    object: 'payment_intent',
    customer: 'cus_harness_1',
    currency: 'usd',
    amount_received: 2500,
    metadata: { kind: 'topup', tenant_id: 'tenant-harness' },
    ...(overrides.object || {}),
  };
  return {
    id: overrides.id || 'evt_harness_topup_1',
    object: 'event',
    type: 'payment_intent.succeeded',
    data: { object },
  };
}

// Builds the payment_intent.succeeded event Stripe would send for a Checkout
// Session the server created (same customer, metadata and amount).
function paymentIntentEventForSession(session, overrides = {}) {
  const p = session.params;
  return topupPaymentIntentEvent({
    id: overrides.id,
    object: {
      id: overrides.piId || 'pi_for_' + session.id,
      customer: p.customer,
      currency: p.line_items[0].price_data.currency,
      amount_received: p.line_items[0].price_data.unit_amount,
      metadata: { ...p.payment_intent_data.metadata },
    },
  });
}

module.exports = {
  WEBHOOK_SECRET,
  createBillingHarness,
  createPostgresHarness,
  postWebhook,
  postTopup,
  getWallet,
  healthContract,
  topupPaymentIntentEvent,
  paymentIntentEventForSession,
};
