const { parseTopUp } = require('../security/topup-parse');
const { createServices } = require('../services');
const { createTenantContext } = require('../tenant-scope');

const KEY = 'abcd1234abcd1234';
const lim = { minTopUpUsd: 5, maxTopUpUsd: 500 };
const ok = (amountUsd, extra = {}) => parseTopUp({ amountUsd, idempotencyKey: KEY, ...extra }, lim);

test('parses valid amounts into integer cents', () => {
  expect(ok(10)).toEqual({ amountUsd: 10, cents: 1000, idempotencyKey: KEY });
  expect(ok('19.99').cents).toBe(1999);
  expect(ok(19.99).cents).toBe(1999);
  expect(ok(5).cents).toBe(500);
  expect(ok(500).cents).toBe(50000);
  expect(ok('0005.5').cents).toBe(550);
});

test.each([
  [Infinity], [-Infinity], [NaN], [1e21], [-10], [0], ['abc'], ['10.999'], [10.001],
  [''], [null], [undefined], [{}], [[10]], ['1e3'], ['10 '], ['1,000'], [true],
])('rejects invalid amount %p', (amt) => {
  expect(() => ok(amt)).toThrow(expect.objectContaining({ status: 400 }));
});

test('enforces min and max', () => {
  expect(() => ok(4.99)).toThrow(/minimum top-up/);
  expect(() => ok(500.01)).toThrow(/maximum top-up/);
});

test('requires a well-formed client idempotency key', () => {
  for (const k of [undefined, '', 'short', 'has spaces in it 1234', 'x'.repeat(65), 12345678901234567]) {
    expect(() => parseTopUp({ amountUsd: 10, idempotencyKey: k }, lim)).toThrow(/idempotencyKey/);
  }
});

test('a non-object body is rejected', () => {
  expect(() => parseTopUp(null, lim)).toThrow(expect.objectContaining({ status: 400 }));
});

test('services.createTopUp passes a client-derived, stable idempotency key to Stripe', async () => {
  const calls = [];
  const stripeAdapter = { createTopUp: (a) => { calls.push(a); return { id: 'pi_1' }; } };
  const services = createServices({
    runsDir: 'runs-unused',
    config: { minTopUpUsd: 5, maxTopUpUsd: 500 },
    stripeAdapter,
    tenantStore: { customerIdFor: () => 'cus_1' },
  });
  const tenant = createTenantContext('tenant-a');
  await services.createTopUp(tenant, { amountUsd: 12.5, idempotencyKey: KEY });
  await services.createTopUp(tenant, { amountUsd: 12.5, idempotencyKey: KEY });
  expect(calls[0].idemKey).toBe('topup:tenant-a:1250:' + KEY);
  expect(calls[1].idemKey).toBe(calls[0].idemKey);
  expect(calls[0].amountUsd).toBe(12.5);
});

test('services.createTopUp rejects Infinity and over-cap before calling Stripe', async () => {
  const stripeAdapter = { createTopUp: jest.fn() };
  const services = createServices({
    runsDir: 'runs-unused',
    config: { minTopUpUsd: 5, maxTopUpUsd: 500 },
    stripeAdapter,
    tenantStore: { customerIdFor: () => 'cus_1' },
  });
  const tenant = createTenantContext('tenant-a');
  await expect(services.createTopUp(tenant, { amountUsd: Infinity, idempotencyKey: KEY })).rejects.toThrow();
  await expect(services.createTopUp(tenant, { amountUsd: 100000, idempotencyKey: KEY })).rejects.toThrow();
  expect(stripeAdapter.createTopUp).not.toHaveBeenCalled();
});
