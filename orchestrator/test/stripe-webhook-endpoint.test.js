const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');
const { createTenantContext } = require('../tenant-scope');
const { makeFileStore } = require('./helpers/store-fixture');

const tenant = createTenantContext('tenant-a');

let store;
beforeEach(async () => {
  ({ store } = await makeFileStore('aal-shook-'));
  await store.tenants.upsertStripeCustomer(tenant, 'cus_1');
});

function adapterReturning(event) {
  return {
    verifyWebhook: (rawBody, sig) => {
      if (sig === 'bad') { throw new Error('No signatures found matching the expected signature'); }
      return event;
    },
  };
}

const topupEvent = {
  id: 'evt_1', type: 'payment_intent.succeeded',
  data: { object: { id: 'pi_1', customer: 'cus_1', currency: 'usd', metadata: { kind: 'topup', tenant_id: 'tenant-a' }, amount_received: 2500 } },
};

test('validates required deps', () => {
  expect(() => createStripeWebhookHandler({})).toThrow(/adapter/);
  expect(() => createStripeWebhookHandler({ adapter: adapterReturning(topupEvent) })).toThrow(/store/);
});

test('a valid signature + topup event credits the wallet and returns 200', async () => {
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), store });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(200);
  expect(res.body.action).toBe('credited');
  expect(await store.ledger.balanceOf(tenant)).toBe(25000000);
});

test('a bad signature returns 400, never touches the store, never credits (do not retry)', async () => {
  const spy = jest.spyOn(store.ledger, 'creditWallet');
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), store });
  const res = await handler('{raw}', 'bad');
  expect(res.status).toBe(400);
  expect(res.body.error).toMatch(/signature/i);
  expect(spy).not.toHaveBeenCalled();
  expect(await store.ledger.balanceOf(tenant)).toBe(0);
});

test('a verified event whose tenant cannot be resolved returns 500 (Stripe retries)', async () => {
  const ev = { ...topupEvent, data: { object: { ...topupEvent.data.object, customer: 'cus_nope' } } };
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(ev), store });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
  expect(res.body.error).toMatch(/processing failed/i);
  expect(await store.ledger.balanceOf(tenant)).toBe(0);
});

test('a replayed delivery credits only once (idempotent on event id)', async () => {
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), store });
  await handler('{raw}', 'good-sig');
  const second = await handler('{raw}', 'good-sig');
  expect(second.status).toBe(200);
  expect(await store.ledger.balanceOf(tenant)).toBe(25000000);
});

test('a store error while resolving the tenant returns 500 and credits nothing', async () => {
  jest.spyOn(store.tenants, 'resolveTenantByStripeCustomer').mockRejectedValue(new Error('connection reset'));
  const credit = jest.spyOn(store.ledger, 'creditWallet');
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), store });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
  expect(res.body.error).toBe('processing failed');
  expect(credit).not.toHaveBeenCalled();
});

test('a rejected setTier on a subscription event returns 500 (Stripe retries)', async () => {
  const subEvent = {
    id: 'evt_sub_fail',
    type: 'customer.subscription.updated',
    data: { object: { customer: 'cus_1', status: 'active', items: { data: [] } } },
  };
  jest.spyOn(store.tenants, 'setTier').mockRejectedValue(new Error('no tenant row for tier update'));
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(subEvent), store });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
});
