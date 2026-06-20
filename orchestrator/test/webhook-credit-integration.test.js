'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');
const { createTenantStore } = require('../tenant-store');
const { createTenantContext } = require('../tenant-scope');
const wallet = require('../wallet');

function setup() {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-wh-'));
  const store = createTenantStore(path.join(runsDir, 'tenant-store.json'));
  store.linkCustomer('cus_1', 'tenant-a');

  const topupEvent = {
    id: 'evt_1',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1', customer: 'cus_1', amount_received: 2000, metadata: { kind: 'topup' } } },
  };
  const adapter = { verifyWebhook: (raw) => JSON.parse(raw) };

  const handler = createStripeWebhookHandler({
    adapter,
    baseRunsDir: runsDir,
    resolveTenant: store.resolveTenant,
    wallet,
    setTier: store.setTier,
  });
  return { runsDir, store, handler, topupEvent };
}

test('a verified topup webhook credits the tenant wallet, and a replay credits only once', async () => {
  const { runsDir, handler, topupEvent } = setup();
  const tenant = createTenantContext('tenant-a');

  const first = await handler(JSON.stringify(topupEvent), 'sig');
  expect(first.status).toBe(200);
  expect(first.body.action).toBe('credited');
  expect(wallet.balanceOf(runsDir, tenant)).toBe(20);

  const replay = await handler(JSON.stringify(topupEvent), 'sig');
  expect(replay.status).toBe(200);
  expect(wallet.balanceOf(runsDir, tenant)).toBe(20);
});

test('a bad signature returns 400 and never credits', async () => {
  const { runsDir, topupEvent, store } = setup();
  const tenant = createTenantContext('tenant-a');
  const handler = createStripeWebhookHandler({
    adapter: { verifyWebhook: () => { throw new Error('bad signature'); } },
    baseRunsDir: runsDir,
    resolveTenant: store.resolveTenant,
    wallet,
    setTier: store.setTier,
  });

  const out = await handler(JSON.stringify(topupEvent), 'sig');
  expect(out.status).toBe(400);
  expect(wallet.balanceOf(runsDir, tenant)).toBe(0);
});

test('an unresolved customer fails closed with 500 (Stripe retries)', async () => {
  const { runsDir, store } = setup();
  const handler = createStripeWebhookHandler({
    adapter: { verifyWebhook: (raw) => JSON.parse(raw) },
    baseRunsDir: runsDir,
    resolveTenant: store.resolveTenant,
    wallet,
    setTier: store.setTier,
  });
  const event = {
    id: 'evt_x',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_x', customer: 'cus_unknown', amount_received: 500, metadata: { kind: 'topup' } } },
  };
  const out = await handler(JSON.stringify(event), 'sig');
  expect(out.status).toBe(500);
});
