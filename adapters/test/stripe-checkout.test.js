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
