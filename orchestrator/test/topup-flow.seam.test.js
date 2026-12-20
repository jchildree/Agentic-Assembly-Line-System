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
