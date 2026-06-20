const {
  apiBase,
  liveBackendConfigured,
  resolveDevToken,
  createLiveBackend,
  DEV_TOKEN_KEY,
} = require('./liveBackend');

function mockFetch(responseBody, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => responseBody }; };
  fetch.calls = calls;
  return fetch;
}

function memStore(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, v) };
}

test('apiBase / liveBackendConfigured read VITE_API_BASE from the injected env', () => {
  expect(apiBase({ VITE_API_BASE: 'http://localhost:8080' })).toBe('http://localhost:8080');
  expect(apiBase({})).toBe('');
  expect(liveBackendConfigured({ VITE_API_BASE: 'http://x' })).toBe(true);
  expect(liveBackendConfigured({})).toBe(false);
});

test('resolveDevToken precedence: bridge > envToken > dev store, else empty', () => {
  const store = memStore({ [DEV_TOKEN_KEY]: 'dev-jwt' });
  expect(resolveDevToken({ bridge: { getToken: () => 'bridge-jwt' }, envToken: 'env-jwt', store })).toBe('bridge-jwt');
  expect(resolveDevToken({ envToken: 'env-jwt', store })).toBe('env-jwt');
  expect(resolveDevToken({ store })).toBe('dev-jwt');
  expect(resolveDevToken({})).toBe('');
});

test('resolveDevToken falls through to the store when the bridge throws', () => {
  const store = memStore({ [DEV_TOKEN_KEY]: 'dev-jwt' });
  const bridge = { getToken: () => { throw new Error('keychain locked'); } };
  expect(resolveDevToken({ bridge, store })).toBe('dev-jwt');
});

test('createLiveBackend builds a client that hits the configured base with the dev token', async () => {
  const fetch = mockFetch({ balanceUsd: 7, runsRemaining: 14 });
  const client = createLiveBackend({
    fetch,
    baseUrl: 'http://localhost:8080',
    store: memStore({ [DEV_TOKEN_KEY]: 'dev-jwt' }),
  });
  const out = await client.getWallet();
  expect(out).toEqual({ balanceUsd: 7, runsRemaining: 14 });
  expect(fetch.calls[0].url).toBe('http://localhost:8080/wallet');
  expect(fetch.calls[0].opts.headers.Authorization).toBe('Bearer dev-jwt');
});

test('createLiveBackend fails closed when no token resolves', async () => {
  const fetch = mockFetch({ balanceUsd: 1 });
  const client = createLiveBackend({ fetch, baseUrl: 'http://localhost:8080', store: memStore() });
  await expect(client.getWallet()).rejects.toThrow(/jwt/i);
  expect(fetch.calls.length).toBe(0);
});
