const { handleStripeEvent } = require('../stripe-webhook');
const { createTenantContext } = require('../tenant-scope');
const { fromMicros } = require('../money-math');
const { makeFileStore } = require('./helpers/store-fixture');

const A = createTenantContext('tenant-a');
const B = createTenantContext('tenant-b');

let store;
beforeEach(async () => {
  ({ store } = await makeFileStore('wh-topup-'));
  await store.tenants.upsertStripeCustomer(A, 'cus_a');
  await store.tenants.upsertStripeCustomer(B, 'cus_b');
});

function pi(over = {}) {
  return {
    id: 'evt_1', type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1', customer: 'cus_a', amount_received: 2500, currency: 'usd',
      metadata: { kind: 'topup', tenant_id: 'tenant-a' }, ...over } },
  };
}

test('credits exactly the amount paid, in micros', async () => {
  const out = await handleStripeEvent(pi(), { store });
  expect(out).toEqual({ action: 'credited', tenantId: 'tenant-a', amountMicros: 25000000 });
  expect(fromMicros(await store.ledger.balanceOf(A))).toBe('25.000000');
});

test('replaying the same event.id does not double-credit', async () => {
  await handleStripeEvent(pi(), { store });
  await handleStripeEvent(pi(), { store });
  expect(await store.ledger.balanceOf(A)).toBe(25000000);
});

test('metadata tenant that disagrees with the customer tenant fails closed, no credit', async () => {
  await expect(handleStripeEvent(pi({ metadata: { kind: 'topup', tenant_id: 'tenant-b' } }), { store }))
    .rejects.toThrow(/tenant mismatch/);
  expect(await store.ledger.balanceOf(A)).toBe(0);
  expect(await store.ledger.balanceOf(B)).toBe(0);
});

test('missing metadata.tenant_id fails closed', async () => {
  await expect(handleStripeEvent(pi({ metadata: { kind: 'topup' } }), { store })).rejects.toThrow(/tenant_id/);
});

test('unlinked customer fails closed', async () => {
  await expect(handleStripeEvent(pi({ customer: 'cus_zzz' }), { store })).rejects.toThrow(/no tenant resolved/);
});

test('non-usd or non-integer amounts fail closed', async () => {
  await expect(handleStripeEvent(pi({ currency: 'eur' }), { store })).rejects.toThrow(/currency/);
  await expect(handleStripeEvent(pi({ amount_received: 0 }), { store })).rejects.toThrow(/amount/);
  await expect(handleStripeEvent(pi({ amount_received: 10.5 }), { store })).rejects.toThrow(/amount/);
  await expect(handleStripeEvent(pi({ amount_received: NaN }), { store })).rejects.toThrow(/amount/);
  expect(await store.ledger.balanceOf(A)).toBe(0);
});

test('checkout.session.completed is explicitly ignored (PI event is the only credit path)', async () => {
  const ev = { id: 'evt_cs', type: 'checkout.session.completed',
    data: { object: { id: 'cs_1', customer: 'cus_a', metadata: { kind: 'topup', tenant_id: 'tenant-a' }, amount_total: 2500 } } };
  const out = await handleStripeEvent(ev, { store });
  expect(out.action).toBe('ignored');
  expect(await store.ledger.balanceOf(A)).toBe(0);
});

test('non-topup payment intents are ignored', async () => {
  const out = await handleStripeEvent(pi({ metadata: { kind: 'other' } }), { store });
  expect(out.action).toBe('ignored');
});
