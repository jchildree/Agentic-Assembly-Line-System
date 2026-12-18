const { HttpError } = require('../security/http-error');
const { ServiceError } = require('../services');
const { createApiRouter } = require('../api-router');
const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');

function services(over = {}) {
  const base = {
    getWallet: () => ({}), startRun: () => ({}), getRun: () => ({}),
    resumeRun: () => ({}), listRuns: () => ({}), createTopUp: () => ({}),
  };
  return { ...base, ...over };
}
const auth = () => ({ tenantContext: { tenantId: 'tenant-a' } });
const authed = (method, path, body) => ({ method, path, headers: { authorization: 'Bearer x' }, body });

let errSpy;
beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => errSpy.mockRestore());

test('HttpError carries status and is exposable', () => {
  const e = new HttpError(400, 'bad amount');
  expect(e.status).toBe(400);
  expect(e.expose).toBe(true);
  expect(e.message).toBe('bad amount');
});

test('ServiceError is an HttpError', () => {
  const e = new ServiceError(402, 'pay up');
  expect(e).toBeInstanceOf(HttpError);
  expect(e.expose).toBe(true);
  expect(e.name).toBe('ServiceError');
});

test('router returns the message of an HttpError with its status', async () => {
  const handle = createApiRouter({
    authenticate: auth,
    services: services({ createTopUp: () => { throw new HttpError(400, 'amountUsd is required'); } }),
  });
  const out = await handle(authed('POST', '/wallet/topup', {}));
  expect(out).toEqual({ status: 400, body: { error: 'amountUsd is required' } });
});

test('router hides the message of an unexpected error', async () => {
  const handle = createApiRouter({
    authenticate: auth,
    services: services({ getWallet: () => { throw new Error('ENOENT C:\\secret\\path\\ledger.json'); } }),
  });
  const out = await handle(authed('GET', '/wallet'));
  expect(out).toEqual({ status: 500, body: { error: 'internal' } });
  expect(JSON.stringify(out)).not.toMatch(/secret|ENOENT/);
  expect(errSpy).toHaveBeenCalled();
});

test('webhook bad signature and processing failure return generic bodies', async () => {
  const bad = createStripeWebhookHandler({
    adapter: { verifyWebhook: () => { throw new Error('No signatures found matching expected whsec_abc'); } },
    store: { ledger: { creditWallet: async () => {} }, tenants: { resolveTenantByStripeCustomer: async () => null, setTier: async () => {} } },
  });
  const r1 = await bad('{}', 'sig');
  expect(r1).toEqual({ status: 400, body: { error: 'invalid signature' } });

  const boom = createStripeWebhookHandler({
    adapter: { verifyWebhook: () => ({ id: 'evt_1', type: 'payment_intent.succeeded', data: { object: { currency: 'usd', metadata: { kind: 'topup', tenant_id: 'tenant-a' }, customer: 'cus_1' } } }) },
    store: {
      ledger: { creditWallet: async () => {} },
      tenants: { resolveTenantByStripeCustomer: async () => { throw new Error('db password=hunter2'); }, setTier: async () => {} },
    },
  });
  const r2 = await boom('{}', 'sig');
  expect(r2.status).toBe(500);
  expect(r2.body).toEqual({ error: 'processing failed' });
  expect(JSON.stringify(r2)).not.toMatch(/hunter2/);
});
