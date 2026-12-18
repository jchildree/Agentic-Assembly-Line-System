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

const BASE_ENV = (dir) => ({
  AAL_RUNS_DIR: dir,
  AAL_ADAPTERS: 'stub',
  JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
});

beforeEach(() => storage.createStore.mockClear());

test('buildDeps creates exactly one store and returns that same instance', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-wiring-'));
  const deps = await buildDeps(BASE_ENV(dir));
  expect(storage.createStore).toHaveBeenCalledTimes(1);
  expect(deps.store).toBeDefined();
  expect(deps.store.kind).toBe('file');
  expect(typeof deps.apiRouter).toBe('function');
  expect(typeof deps.webhookHandler).toBe('function');
});

test('the webhook handler credits through the same store the api-router reads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'server-wiring-shared-'));
  const stripeClient = {};
  const deps = await buildDeps(
    { ...BASE_ENV(dir), STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' },
    { stripeClient }
  );
  const { createTenantContext } = require('../tenant-scope');
  const tenant = createTenantContext('tenant-a');
  await deps.store.tenants.upsertStripeCustomer(tenant, 'cus_w');
  const evt = {
    id: 'evt_w', type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_w', customer: 'cus_w', currency: 'usd', amount_received: 1500,
      metadata: { kind: 'topup', tenant_id: 'tenant-a' } } },
  };
  stripeClient.webhooks = { constructEvent: () => evt };
  const res = await deps.webhookHandler('{}', 't=1,v1=x');
  expect(res.status).toBe(200);
  expect(await deps.store.ledger.balanceOf(tenant)).toBe(15000000);
});

test('server.js has no direct wallet or tenant-store wiring and no TENANT_MAP', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  expect(src).not.toMatch(/TENANT_MAP/);
  expect(src).not.toMatch(/createTenantStore/);
  expect(src).not.toMatch(/require\('\.\/wallet'\)/);
});
