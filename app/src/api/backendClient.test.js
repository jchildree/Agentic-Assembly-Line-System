const { createBackendClient } = require('./backendClient');

function mockFetch(responseBody, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => responseBody }; };
  fetch.calls = calls;
  return fetch;
}

test('attaches the JWT as a bearer token and never a provider key', async () => {
  const fetch = mockFetch({ balanceUsd: 42 });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => 'jwt-123' });
  const out = await client.getWallet();
  expect(out.balanceUsd).toBe(42);
  const { opts, url } = fetch.calls[0];
  expect(url).toBe('https://api.test/wallet');
  expect(opts.headers.Authorization).toBe('Bearer jwt-123');
  expect(JSON.stringify(opts)).not.toMatch(/sk-/);
});

test('startRun posts the cap and returns the run id', async () => {
  const fetch = mockFetch({ runId: 'run-9' });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => 'jwt-123' });
  const out = await client.startRun({ prompt: 'build X', capUsd: 5 });
  expect(out.runId).toBe('run-9');
  expect(fetch.calls[0].opts.method).toBe('POST');
  expect(JSON.parse(fetch.calls[0].opts.body)).toEqual({ prompt: 'build X', capUsd: 5 });
});

test('throws on a non-ok response (fail closed)', async () => {
  const fetch = mockFetch({ error: 'nope' }, 402);
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => 'jwt-123' });
  await expect(client.getWallet()).rejects.toThrow();
});

test('call fails closed (no request sent) when getToken returns a non-string', async () => {
  const fetch = mockFetch({ balanceUsd: 1 });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => null });
  await expect(client.getWallet()).rejects.toThrow(/jwt/i);
  expect(fetch.calls.length).toBe(0);
});

test('createBackendClient validates injected deps', () => {
  expect(() => createBackendClient({ baseUrl: 'https://api.test', getToken: () => 'x' })).toThrow(/fetch/i);
  expect(() => createBackendClient({ fetch: () => {}, getToken: () => 'x' })).toThrow(/baseUrl/i);
  expect(() => createBackendClient({ fetch: () => {}, baseUrl: 'https://api.test' })).toThrow(/getToken/i);
});

test('createBackendClient rejects a non-https remote base URL before any request', () => {
  const fetch = jest.fn();
  expect(() => createBackendClient({ fetch, baseUrl: 'http://example.com/api', getToken: () => 'jwt' }))
    .toThrow(/https/);
  expect(fetch).not.toHaveBeenCalled();
});

test('createTopUp resolves the Checkout url and rejects a response without one', async () => {
  const fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, url: 'https://checkout.stripe.com/c/pay/x', sessionId: 'cs_1' }) })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.greensidegaming.org', getToken: () => 'jwt' });
  const out = await client.createTopUp({ amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' });
  expect(out.url).toBe('https://checkout.stripe.com/c/pay/x');
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' });
  await expect(client.createTopUp({ amountUsd: 10 })).rejects.toThrow(/checkout url/);
});
