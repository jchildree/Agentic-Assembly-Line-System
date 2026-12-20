'use strict';

const { createStripeAdapter } = require('../stripe');

function makeMockClient() {
  return {
    subscriptions: { create: jest.fn() },
    paymentIntents: { create: jest.fn(), capture: jest.fn() },
    webhooks: { constructEvent: jest.fn() },
  };
}

describe('createStripeAdapter factory', () => {
  test('throws when client is missing', () => {
    expect(() => createStripeAdapter()).toThrow();
    expect(() => createStripeAdapter(null)).toThrow();
  });

  test('defaults currency to usd', () => {
    const client = makeMockClient();
    client.paymentIntents.create.mockReturnValue({ id: 'pi_1' });
    const adapter = createStripeAdapter(client, { allowOffSession: true });
    adapter.createTopUp({
      customerId: 'cus_1',
      amountUsd: 5,
      paymentMethodId: 'pm_1',
      idemKey: 'k1',
    });
    const params = client.paymentIntents.create.mock.calls[0][0];
    expect(params.currency).toBe('usd');
  });
});

describe('startSubscription', () => {
  test('calls subscriptions.create with right shape and idempotencyKey, returns result', () => {
    const client = makeMockClient();
    const result = { id: 'sub_1' };
    client.subscriptions.create.mockReturnValue(result);
    const adapter = createStripeAdapter(client, { currency: 'usd' });

    const out = adapter.startSubscription({
      customerId: 'cus_1',
      priceId: 'price_1',
      idemKey: 'idem_sub',
    });

    expect(client.subscriptions.create).toHaveBeenCalledWith(
      { customer: 'cus_1', items: [{ price: 'price_1' }] },
      { idempotencyKey: 'idem_sub' }
    );
    expect(out).toBe(result);
  });

  test('throws on missing customerId / priceId / idemKey', () => {
    const client = makeMockClient();
    const adapter = createStripeAdapter(client, {});
    expect(() => adapter.startSubscription({ priceId: 'p', idemKey: 'k' })).toThrow();
    expect(() => adapter.startSubscription({ customerId: 'c', idemKey: 'k' })).toThrow();
    expect(() => adapter.startSubscription({ customerId: 'c', priceId: 'p' })).toThrow();
  });
});

describe('createTopUp', () => {
  test('converts dollars to cents, sets off_session/confirm/metadata, passes idempotencyKey', () => {
    const client = makeMockClient();
    const result = { id: 'pi_topup' };
    client.paymentIntents.create.mockReturnValue(result);
    const adapter = createStripeAdapter(client, { currency: 'usd', allowOffSession: true });

    const out = adapter.createTopUp({
      customerId: 'cus_1',
      amountUsd: 25.0,
      paymentMethodId: 'pm_1',
      idemKey: 'idem_top',
    });

    expect(client.paymentIntents.create).toHaveBeenCalledWith(
      {
        amount: 2500,
        currency: 'usd',
        customer: 'cus_1',
        payment_method: 'pm_1',
        off_session: true,
        confirm: true,
        metadata: { kind: 'topup' },
      },
      { idempotencyKey: 'idem_top' }
    );
    expect(out).toBe(result);
  });

  test('throws on amountUsd <= 0 and on missing required fields', () => {
    const client = makeMockClient();
    const adapter = createStripeAdapter(client, { allowOffSession: true });
    const base = { customerId: 'c', paymentMethodId: 'pm', idemKey: 'k' };
    expect(() => adapter.createTopUp({ ...base, amountUsd: 0 })).toThrow();
    expect(() => adapter.createTopUp({ ...base, amountUsd: -5 })).toThrow();
    expect(() => adapter.createTopUp({ ...base, amountUsd: Infinity })).toThrow();
    expect(() => adapter.createTopUp({ amountUsd: 5, paymentMethodId: 'pm', idemKey: 'k' })).toThrow();
    expect(() => adapter.createTopUp({ amountUsd: 5, customerId: 'c', idemKey: 'k' })).toThrow();
    expect(() => adapter.createTopUp({ amountUsd: 5, customerId: 'c', paymentMethodId: 'pm' })).toThrow();
  });
});

describe('authorizeRun', () => {
  test('uses capture_method manual, metadata kind run_hold, correct cents, idempotencyKey', () => {
    const client = makeMockClient();
    const result = { id: 'pi_hold' };
    client.paymentIntents.create.mockReturnValue(result);
    const adapter = createStripeAdapter(client, { currency: 'usd', allowOffSession: true });

    const out = adapter.authorizeRun({
      customerId: 'cus_1',
      capUsd: 12.5,
      paymentMethodId: 'pm_1',
      idemKey: 'idem_hold',
    });

    expect(client.paymentIntents.create).toHaveBeenCalledWith(
      {
        amount: 1250,
        currency: 'usd',
        customer: 'cus_1',
        payment_method: 'pm_1',
        capture_method: 'manual',
        confirm: true,
        metadata: { kind: 'run_hold' },
      },
      { idempotencyKey: 'idem_hold' }
    );
    expect(out).toBe(result);
  });

  test('throws on capUsd <= 0 and missing fields', () => {
    const client = makeMockClient();
    const adapter = createStripeAdapter(client, {});
    const base = { customerId: 'c', paymentMethodId: 'pm', idemKey: 'k' };
    expect(() => adapter.authorizeRun({ ...base, capUsd: 0 })).toThrow();
    expect(() => adapter.authorizeRun({ capUsd: 5, paymentMethodId: 'pm', idemKey: 'k' })).toThrow();
  });
});

describe('captureRun', () => {
  test('calls paymentIntents.capture with amount_to_capture in cents', () => {
    const client = makeMockClient();
    const result = { id: 'pi_cap' };
    client.paymentIntents.capture.mockReturnValue(result);
    const adapter = createStripeAdapter(client, {});

    const out = adapter.captureRun({ paymentIntentId: 'pi_1', actualUsd: 3.1 });

    expect(client.paymentIntents.capture).toHaveBeenCalledWith('pi_1', {
      amount_to_capture: 310,
    });
    expect(out).toBe(result);
  });

  test('allows actualUsd 0 (>= 0) but throws on negative or missing id', () => {
    const client = makeMockClient();
    client.paymentIntents.capture.mockReturnValue({ id: 'x' });
    const adapter = createStripeAdapter(client, {});
    expect(() => adapter.captureRun({ paymentIntentId: 'pi_1', actualUsd: 0 })).not.toThrow();
    expect(() => adapter.captureRun({ paymentIntentId: 'pi_1', actualUsd: -1 })).toThrow();
    expect(() => adapter.captureRun({ actualUsd: 1 })).toThrow();
  });
});

describe('toCents rounding (no float drift)', () => {
  test('19.99 -> 1999 and 0.1+0.2 style values round cleanly', () => {
    const client = makeMockClient();
    client.paymentIntents.create.mockReturnValue({ id: 'pi' });
    const adapter = createStripeAdapter(client, { allowOffSession: true });

    adapter.createTopUp({
      customerId: 'c',
      amountUsd: 19.99,
      paymentMethodId: 'pm',
      idemKey: 'k1',
    });
    expect(client.paymentIntents.create.mock.calls[0][0].amount).toBe(1999);

    adapter.createTopUp({
      customerId: 'c',
      amountUsd: 0.1 + 0.2,
      paymentMethodId: 'pm',
      idemKey: 'k2',
    });
    expect(client.paymentIntents.create.mock.calls[1][0].amount).toBe(30);
  });
});

describe('verifyWebhook', () => {
  test('returns constructed event for a valid signature', () => {
    const client = makeMockClient();
    const event = { id: 'evt_1', type: 'invoice.paid' };
    client.webhooks.constructEvent.mockReturnValue(event);
    const adapter = createStripeAdapter(client, { webhookSecret: 'whsec_1' });

    const out = adapter.verifyWebhook('rawbody', 'sig_header');

    expect(client.webhooks.constructEvent).toHaveBeenCalledWith(
      'rawbody',
      'sig_header',
      'whsec_1'
    );
    expect(out).toBe(event);
  });

  test('propagates the error when constructEvent throws (bad signature not swallowed)', () => {
    const client = makeMockClient();
    client.webhooks.constructEvent.mockImplementation(() => {
      throw new Error('bad signature');
    });
    const adapter = createStripeAdapter(client, { webhookSecret: 'whsec_1' });
    expect(() => adapter.verifyWebhook('raw', 'sig')).toThrow('bad signature');
  });

  test('throws when webhookSecret was not provided to the factory', () => {
    const client = makeMockClient();
    const adapter = createStripeAdapter(client, {});
    expect(() => adapter.verifyWebhook('raw', 'sig')).toThrow();
  });
});
