'use strict';

// ADR-022 Phase 10 Task 4b: Stripe webhook handler tests.
// The credit path exercises the REAL wallet module against a temp runs dir so
// idempotency (keyed on the Stripe EVENT id) is genuinely verified end-to-end.

const fs = require('fs');
const os = require('os');
const path = require('path');

const { handleStripeEvent } = require('../stripe-webhook');
const wallet = require('../wallet');
const { createTenantContext } = require('../tenant-scope');

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'stripe-webhook-'));
}

function topupEvent(id, customerId, amounts) {
  return {
    id,
    type: 'payment_intent.succeeded',
    data: {
      object: Object.assign(
        {
          id: 'pi_' + id,
          customer: customerId,
          metadata: { kind: 'topup' },
        },
        amounts
      ),
    },
  };
}

describe('handleStripeEvent -- topup credit path', () => {
  let baseRunsDir;
  let tenant;
  let deps;
  let setTier;

  beforeEach(() => {
    baseRunsDir = makeTmpDir();
    tenant = createTenantContext('acme');
    setTier = jest.fn();
    deps = {
      baseRunsDir,
      resolveTenant: customerId => (customerId === 'cus_acme' ? tenant : null),
      wallet,
      setTier,
    };
  });

  test('topup succeeded credits the wallet (amount_received 2500 -> 25.00)', async () => {
    const result = await handleStripeEvent(
      topupEvent('evt_1', 'cus_acme', { amount_received: 2500 }),
      deps
    );
    expect(result).toEqual({ action: 'credited', tenantId: 'acme', amountMicros: 25000000 });
    expect(wallet.balanceOf(baseRunsDir, tenant)).toBe(25);
  });

  test('uses amount when amount_received is absent', async () => {
    const result = await handleStripeEvent(
      topupEvent('evt_2', 'cus_acme', { amount: 1000 }),
      deps
    );
    expect(result).toEqual({ action: 'credited', tenantId: 'acme', amountMicros: 10000000 });
    expect(wallet.balanceOf(baseRunsDir, tenant)).toBe(10);
  });

  test('idempotent replay: same event.id credits only once', async () => {
    const evt = topupEvent('evt_dup', 'cus_acme', { amount_received: 2500 });
    await handleStripeEvent(evt, deps);
    await handleStripeEvent(evt, deps);
    expect(wallet.balanceOf(baseRunsDir, tenant)).toBe(25);
  });

  test('two different events for same tenant both credit (sum)', async () => {
    await handleStripeEvent(topupEvent('evt_a', 'cus_acme', { amount_received: 2500 }), deps);
    await handleStripeEvent(topupEvent('evt_b', 'cus_acme', { amount_received: 1000 }), deps);
    expect(wallet.balanceOf(baseRunsDir, tenant)).toBe(35);
  });

  test('run_hold payment_intent.succeeded is ignored, wallet not credited', async () => {
    const evt = topupEvent('evt_hold', 'cus_acme', { amount_received: 9999 });
    evt.data.object.metadata.kind = 'run_hold';
    const result = await handleStripeEvent(evt, deps);
    expect(result.action).toBe('ignored');
    expect(wallet.balanceOf(baseRunsDir, tenant)).toBe(0);
  });

  test('credit-worthy event with no resolvable tenant throws (fail closed)', async () => {
    const evt = topupEvent('evt_notenant', 'cus_unknown', { amount_received: 2500 });
    await expect(handleStripeEvent(evt, deps)).rejects.toThrow();
    expect(wallet.balanceOf(baseRunsDir, tenant)).toBe(0);
  });
});

describe('handleStripeEvent -- subscription + misc', () => {
  let tenant;
  let deps;
  let setTier;

  beforeEach(() => {
    tenant = createTenantContext('acme');
    setTier = jest.fn();
    deps = {
      baseRunsDir: makeTmpDir(),
      resolveTenant: customerId => (customerId === 'cus_acme' ? tenant : null),
      wallet,
      setTier,
    };
  });

  test('customer.subscription.updated calls setTier and reports tier_updated', async () => {
    const sub = { customer: 'cus_acme', status: 'active' };
    const result = await handleStripeEvent(
      { id: 'evt_sub', type: 'customer.subscription.updated', data: { object: sub } },
      deps
    );
    expect(setTier).toHaveBeenCalledTimes(1);
    expect(setTier).toHaveBeenCalledWith(tenant, { status: 'active', subscription: sub });
    expect(result).toEqual({ action: 'tier_updated', tenantId: 'acme', status: 'active' });
  });

  test('subscription event with no resolvable tenant throws (fail closed)', async () => {
    const sub = { customer: 'cus_unknown', status: 'active' };
    await expect(
      handleStripeEvent(
        { id: 'evt_sub2', type: 'customer.subscription.deleted', data: { object: sub } },
        deps
      )
    ).rejects.toThrow();
    expect(setTier).not.toHaveBeenCalled();
  });

  test('unknown event type is ignored, nothing credited, setTier not called', async () => {
    const result = await handleStripeEvent(
      { id: 'evt_x', type: 'invoice.finalized', data: { object: {} } },
      deps
    );
    expect(result).toEqual({
      action: 'ignored',
      reason: 'unhandled type',
      type: 'invoice.finalized',
    });
    expect(setTier).not.toHaveBeenCalled();
  });

  test('missing event.id throws', async () => {
    await expect(
      handleStripeEvent({ type: 'payment_intent.succeeded', data: { object: {} } }, deps)
    ).rejects.toThrow();
  });

  test('missing event.type throws', async () => {
    await expect(handleStripeEvent({ id: 'evt_noid', data: { object: {} } }, deps)).rejects.toThrow();
  });
});
