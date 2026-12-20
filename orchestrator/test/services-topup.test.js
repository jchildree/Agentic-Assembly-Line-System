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
  const tenants = {
    customerIdFor: jest.fn(async (ctx) => links[ctx.tenantId] || null),
    upsertStripeCustomer: jest.fn(async (ctx, cus) => { links[ctx.tenantId] = cus; }),
    ...storeOver,
  };
  const store = { ledger: {}, tenants };
  const services = createServices({
    runsDir: 'runs-unused',
    config: { minTopUpUsd: 5, maxTopUpUsd: 500, returnBaseUrl: 'https://api.example.test' },
    stripeAdapter, store,
  });
  return { services, stripeAdapter, tenantStore: tenants };
}

test('first top-up creates and links a customer, then opens a Checkout Session', async () => {
  const { services, stripeAdapter, tenantStore } = make();
  const out = await services.createTopUp(tenant, { amountUsd: 25, idempotencyKey: KEY });
  expect(out).toEqual({ ok: true, url: 'https://checkout.stripe.com/c/pay/cs_1', checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_1', sessionId: 'cs_1' });
  expect(stripeAdapter.createCustomer).toHaveBeenCalledWith({ tenantId: 'tenant-a', idemKey: 'cust:tenant-a' });
  expect(tenantStore.upsertStripeCustomer).toHaveBeenCalledWith(tenant, 'cus_new');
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
    storeOver: { upsertStripeCustomer: jest.fn(async () => { order.push('link'); }) },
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

test('503 when stripe or the store is not configured', async () => {
  const s = createServices({ runsDir: 'r', config: {}, stripeAdapter: null, store: null });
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
