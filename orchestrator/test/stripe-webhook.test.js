'use strict';

const { handleStripeEvent } = require('../stripe-webhook');
const { createTenantContext } = require('../tenant-scope');
const { makeFileStore } = require('./helpers/store-fixture');

function topupEvent(id, customerId, amounts) {
  return {
    id,
    type: 'payment_intent.succeeded',
    data: {
      object: Object.assign(
        {
          id: 'pi_' + id,
          customer: customerId,
          currency: 'usd',
          metadata: { kind: 'topup', tenant_id: 'acme' },
        },
        amounts
      ),
    },
  };
}

describe('handleStripeEvent -- topup credit path (store-backed)', () => {
  let store;
  let tenant;

  beforeEach(async () => {
    ({ store } = await makeFileStore('stripe-webhook-'));
    tenant = createTenantContext('acme');
    await store.tenants.upsertStripeCustomer(tenant, 'cus_acme');
  });

  test('topup succeeded credits the wallet in micros (amount_received 2500 -> 25.00)', async () => {
    const result = await handleStripeEvent(
      topupEvent('evt_1', 'cus_acme', { amount_received: 2500 }),
      { store }
    );
    expect(result).toEqual({ action: 'credited', tenantId: 'acme', amountMicros: 25000000 });
    expect(await store.ledger.balanceOf(tenant)).toBe(25000000);
    const rows = await store.ledger.readLedger(tenant);
    expect(rows.some(r => r.idem_key === 'evt_1')).toBe(true);
  });

  test('uses amount when amount_received is absent', async () => {
    const result = await handleStripeEvent(topupEvent('evt_2', 'cus_acme', { amount: 1000 }), { store });
    expect(result).toEqual({ action: 'credited', tenantId: 'acme', amountMicros: 10000000 });
    expect(await store.ledger.balanceOf(tenant)).toBe(10000000);
  });

  test('a replayed event id leaves the balance unchanged', async () => {
    const evt = topupEvent('evt_dup', 'cus_acme', { amount_received: 2500 });
    await handleStripeEvent(evt, { store });
    await handleStripeEvent(evt, { store });
    expect(await store.ledger.balanceOf(tenant)).toBe(25000000);
  });

  test('two different events for the same tenant both credit (sum)', async () => {
    await handleStripeEvent(topupEvent('evt_a', 'cus_acme', { amount_received: 2500 }), { store });
    await handleStripeEvent(topupEvent('evt_b', 'cus_acme', { amount_received: 1000 }), { store });
    expect(await store.ledger.balanceOf(tenant)).toBe(35000000);
  });

  test('run_hold payment_intent.succeeded is ignored, wallet not credited', async () => {
    const evt = topupEvent('evt_hold', 'cus_acme', { amount_received: 9999 });
    evt.data.object.metadata.kind = 'run_hold';
    const result = await handleStripeEvent(evt, { store });
    expect(result.action).toBe('ignored');
    expect(await store.ledger.balanceOf(tenant)).toBe(0);
  });

  test('credit-worthy event with no resolvable tenant throws (fail closed)', async () => {
    const evt = topupEvent('evt_notenant', 'cus_unknown', { amount_received: 2500 });
    await expect(handleStripeEvent(evt, { store })).rejects.toThrow(/no tenant resolved/);
    expect(await store.ledger.balanceOf(tenant)).toBe(0);
  });

  test('a missing or NaN amount fails closed and credits nothing', async () => {
    const evt = topupEvent('evt_nan', 'cus_acme', {});
    await expect(handleStripeEvent(evt, { store })).rejects.toThrow(/amount/);
    evt.data.object.amount_received = NaN;
    await expect(handleStripeEvent(evt, { store })).rejects.toThrow(/amount/);
    expect(await store.ledger.balanceOf(tenant)).toBe(0);
  });

  test('requires a store with ledger and tenants', async () => {
    await expect(
      handleStripeEvent(topupEvent('e', 'cus_acme', { amount_received: 100 }), {})
    ).rejects.toThrow(/store/);
  });
});

describe('handleStripeEvent -- subscription + misc (store-backed)', () => {
  let store;
  let tenant;

  beforeEach(async () => {
    ({ store } = await makeFileStore('stripe-webhook-sub-'));
    tenant = createTenantContext('acme');
    await store.tenants.upsertStripeCustomer(tenant, 'cus_acme');
  });

  test('customer.subscription.updated sets the tier through the store and reports tier_updated', async () => {
    const sub = { customer: 'cus_acme', status: 'active' };
    const result = await handleStripeEvent(
      { id: 'evt_sub', type: 'customer.subscription.updated', data: { object: sub } },
      { store }
    );
    expect(result).toEqual({ action: 'tier_updated', tenantId: 'acme', status: 'active' });
    expect((await store.tenants.tierOf(tenant)).status).toBe('active');
  });

  test('subscription event with no resolvable tenant throws (fail closed)', async () => {
    const sub = { customer: 'cus_unknown', status: 'active' };
    await expect(
      handleStripeEvent({ id: 'evt_sub2', type: 'customer.subscription.deleted', data: { object: sub } }, { store })
    ).rejects.toThrow(/no tenant resolved/);
    expect(await store.tenants.tierOf(tenant)).toBeNull();
  });

  test('unknown event type is ignored', async () => {
    const result = await handleStripeEvent(
      { id: 'evt_x', type: 'invoice.finalized', data: { object: {} } },
      { store }
    );
    expect(result).toEqual({ action: 'ignored', reason: 'unhandled type', type: 'invoice.finalized' });
  });

  test('missing event.id throws', async () => {
    await expect(
      handleStripeEvent({ type: 'payment_intent.succeeded', data: { object: {} } }, { store })
    ).rejects.toThrow(/id/);
  });

  test('missing event.type throws', async () => {
    await expect(handleStripeEvent({ id: 'evt_noid', data: { object: {} } }, { store })).rejects.toThrow(/type/);
  });
});
