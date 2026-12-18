'use strict';

const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');
const { createTenantContext } = require('../tenant-scope');
const { makeFileStore } = require('./helpers/store-fixture');

const tenant = createTenantContext('tenant-a');

async function setup() {
  const { store } = await makeFileStore('aal-wh-');
  await store.tenants.upsertStripeCustomer(tenant, 'cus_1');

  const topupEvent = {
    id: 'evt_1',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1', customer: 'cus_1', amount_received: 2000, currency: 'usd', metadata: { kind: 'topup', tenant_id: 'tenant-a' } } },
  };
  const adapter = { verifyWebhook: (raw) => JSON.parse(raw) };
  const handler = createStripeWebhookHandler({ adapter, store });
  return { store, handler, topupEvent };
}

test('a verified topup webhook credits the tenant wallet, and a replay credits only once', async () => {
  const { store, handler, topupEvent } = await setup();

  const first = await handler(JSON.stringify(topupEvent), 'sig');
  expect(first.status).toBe(200);
  expect(first.body.action).toBe('credited');
  expect(await store.ledger.balanceOf(tenant)).toBe(20000000);

  const replay = await handler(JSON.stringify(topupEvent), 'sig');
  expect(replay.status).toBe(200);
  expect(await store.ledger.balanceOf(tenant)).toBe(20000000);
});

test('a bad signature returns 400 and never credits', async () => {
  const { store, topupEvent } = await setup();
  const handler = createStripeWebhookHandler({
    adapter: { verifyWebhook: () => { throw new Error('bad signature'); } },
    store,
  });

  const out = await handler(JSON.stringify(topupEvent), 'sig');
  expect(out.status).toBe(400);
  expect(await store.ledger.balanceOf(tenant)).toBe(0);
});

test('an unresolved customer fails closed with 500 (Stripe retries)', async () => {
  const { store } = await setup();
  const handler = createStripeWebhookHandler({
    adapter: { verifyWebhook: (raw) => JSON.parse(raw) },
    store,
  });
  const event = {
    id: 'evt_x',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_x', customer: 'cus_unknown', amount_received: 500, currency: 'usd', metadata: { kind: 'topup', tenant_id: 'tenant-a' } } },
  };
  const out = await handler(JSON.stringify(event), 'sig');
  expect(out.status).toBe(500);
});
