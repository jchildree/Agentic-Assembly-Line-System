const os = require('os');
const path = require('path');
const fs = require('fs');
const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');
const { createTenantContext } = require('../tenant-scope');
const wallet = require('../wallet');

let tmpDir, runsDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-shook-')); runsDir = path.join(tmpDir, 'runs'); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

const tenant = createTenantContext('tenant-a');

// Adapter whose verifyWebhook returns a canned event, or throws on a bad sig.
function adapterReturning(event) {
  return {
    verifyWebhook: (rawBody, sig) => {
      if (sig === 'bad') { const e = new Error('No signatures found matching the expected signature'); throw e; }
      return event;
    },
  };
}

function deps(extra = {}) {
  return {
    baseRunsDir: runsDir,
    resolveTenant: () => tenant,
    wallet,
    setTier: jest.fn(),
    ...extra,
  };
}

const topupEvent = {
  id: 'evt_1', type: 'payment_intent.succeeded',
  data: { object: { id: 'pi_1', customer: 'cus_1', metadata: { kind: 'topup' }, amount_received: 2500 } },
};

test('validates required deps', () => {
  expect(() => createStripeWebhookHandler({})).toThrow(/adapter/);
  expect(() => createStripeWebhookHandler({ adapter: adapterReturning(topupEvent) })).toThrow(/resolveTenant/);
});

test('a valid signature + topup event credits the wallet and returns 200', async () => {
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), ...deps() });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(200);
  expect(res.body.action).toBe('credited');
  expect(wallet.balanceOf(runsDir, tenant)).toBeCloseTo(25); // 2500 cents
});

test('a bad signature returns 400 and never credits (do not retry)', async () => {
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), ...deps() });
  const res = await handler('{raw}', 'bad');
  expect(res.status).toBe(400);
  expect(res.body.error).toMatch(/signature/i);
  expect(wallet.balanceOf(runsDir, tenant)).toBeCloseTo(0);
});

test('a verified event whose tenant cannot be resolved returns 500 (Stripe retries)', async () => {
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), ...deps({ resolveTenant: () => null }) });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
  expect(res.body.error).toMatch(/processing failed/i);
});

test('a replayed delivery credits only once (idempotent on event id)', async () => {
  const handler = createStripeWebhookHandler({ adapter: adapterReturning(topupEvent), ...deps() });
  await handler('{raw}', 'good-sig');
  await handler('{raw}', 'good-sig'); // same event id evt_1
  expect(wallet.balanceOf(runsDir, tenant)).toBeCloseTo(25); // not 50
});

test('a database error while resolving the tenant returns 500 and credits nothing', async () => {
  const w = { creditWallet: jest.fn() };
  const handler = createStripeWebhookHandler({
    adapter: adapterReturning(topupEvent),
    ...deps({ resolveTenant: async () => { throw new Error('connection reset'); }, wallet: w }),
  });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
  expect(res.body.error).toBe('processing failed');
  expect(w.creditWallet).not.toHaveBeenCalled();
});

test('a rejected setTier on a subscription event returns 500 (Stripe retries)', async () => {
  const subEvent = {
    id: 'evt_sub_fail',
    type: 'customer.subscription.updated',
    data: { object: { customer: 'cus_acme', status: 'active', items: { data: [] } } },
  };
  const handler = createStripeWebhookHandler({
    adapter: adapterReturning(subEvent),
    ...deps({ setTier: async () => { throw new Error('no tenant row for tier update'); } }),
  });
  const res = await handler('{raw}', 'good-sig');
  expect(res.status).toBe(500);
});
