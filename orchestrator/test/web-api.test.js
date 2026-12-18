// orchestrator/test/web-api.test.js
const { createApi, ApiError } = require('../../web/lib/api');

function res(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
}
function build(opts) {
  opts = opts || {};
  let token = opts.token === undefined ? 'AT' : opts.token;
  const auth = {
    getAccessToken: jest.fn(() => token),
    refresh: opts.refresh || jest.fn(async () => { token = 'AT2'; }),
  };
  const fetchFn = jest.fn();
  const onAuthLost = jest.fn();
  const api = createApi({ auth, fetchFn, apiBase: '', onAuthLost });
  return { api, auth, fetchFn, onAuthLost };
}

test('sends bearer token and parses json', async () => {
  const { api, fetchFn } = build();
  fetchFn.mockResolvedValue(res(200, { balanceUsd: 5 }));
  expect(await api.getWallet()).toEqual({ balanceUsd: 5 });
  const [url, o] = fetchFn.mock.calls[0];
  expect(url).toBe('/wallet');
  expect(o.headers.Authorization).toBe('Bearer AT');
});

test('refreshes proactively when no valid token, then calls', async () => {
  const { api, fetchFn, auth } = build({ token: null });
  fetchFn.mockResolvedValue(res(200, {}));
  await api.getWallet();
  expect(auth.refresh).toHaveBeenCalledTimes(1);
  expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe('Bearer AT2');
});

test('401 triggers one refresh and one retry; second 401 calls onAuthLost', async () => {
  const { api, fetchFn, auth } = build();
  fetchFn.mockResolvedValueOnce(res(401, { error: 'x' })).mockResolvedValueOnce(res(200, { runs: [] }));
  await api.listRuns();
  expect(auth.refresh).toHaveBeenCalledTimes(1);
  expect(fetchFn).toHaveBeenCalledTimes(2);

  const b = build();
  b.fetchFn.mockResolvedValue(res(401, { error: 'x' }));
  await expect(b.api.getWallet()).rejects.toMatchObject({ status: 401, kind: 'auth' });
  expect(b.onAuthLost).toHaveBeenCalledTimes(1);
});

test('refresh failure that is not transient calls onAuthLost; transient does not', async () => {
  const lost = build({ token: null, refresh: jest.fn(async () => { const e = new Error('gone'); e.transient = false; throw e; }) });
  await expect(lost.api.getWallet()).rejects.toMatchObject({ kind: 'auth' });
  expect(lost.onAuthLost).toHaveBeenCalledTimes(1);

  const flaky = build({ token: null, refresh: jest.fn(async () => { const e = new Error('down'); e.transient = true; throw e; }) });
  await expect(flaky.api.getWallet()).rejects.toMatchObject({ kind: 'server' });
  expect(flaky.onAuthLost).not.toHaveBeenCalled();
});

test('status to kind mapping and user messages', async () => {
  const cases = [[402, 'funds'], [403, 'forbidden'], [404, 'notfound'], [409, 'conflict'], [429, 'rate'], [500, 'server'], [400, 'client']];
  for (const [status, kind] of cases) {
    const { api, fetchFn } = build();
    fetchFn.mockResolvedValue(res(status, { error: 'boom' }));
    const err = await api.getRun('r1').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe(kind);
    expect(typeof err.userMessage()).toBe('string');
  }
  const { api, fetchFn } = build();
  fetchFn.mockResolvedValue(res(402, { error: 'Insufficient balance' }));
  const e402 = await api.startRun('s', 2).catch((e) => e);
  expect(e402.userMessage()).toMatch(/add funds/i);
});

test('network failure becomes ApiError kind network', async () => {
  const { api, fetchFn } = build();
  fetchFn.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(api.getWallet()).rejects.toMatchObject({ kind: 'network', status: 0 });
});

test('method wrappers use the right path, verb and body', async () => {
  const { api, fetchFn } = build();
  fetchFn.mockResolvedValue(res(200, { ok: true, checkoutUrl: 'u', runId: 'r' }));
  await api.topup(25, 'abcdef0123456789abcd');
  expect(fetchFn.mock.calls[0][0]).toBe('/wallet/topup');
  expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({ amountUsd: 25, idempotencyKey: 'abcdef0123456789abcd' });
  await api.startRun('slug-1', 2.5);
  expect(fetchFn.mock.calls[1][0]).toBe('/runs');
  expect(fetchFn.mock.calls[1][1].method).toBe('POST');
  expect(JSON.parse(fetchFn.mock.calls[1][1].body)).toEqual({ slug: 'slug-1', capUsd: 2.5 });
  await api.resumeRun('r 1');
  expect(fetchFn.mock.calls[2][0]).toBe('/runs/r%201/resume');
  await api.getRun('r1');
  expect(fetchFn.mock.calls[3][0]).toBe('/runs/r1');
});

test('listRuns normalizes array and {runs} shapes', async () => {
  const a = build();
  a.fetchFn.mockResolvedValue(res(200, [{ runId: '1' }]));
  expect(await a.api.listRuns()).toEqual([{ runId: '1' }]);
  const b = build();
  b.fetchFn.mockResolvedValue(res(200, { runs: [{ runId: '2' }] }));
  expect(await b.api.listRuns()).toEqual([{ runId: '2' }]);
  const c = build();
  c.fetchFn.mockResolvedValue(res(200, {}));
  expect(await c.api.listRuns()).toEqual([]);
});
