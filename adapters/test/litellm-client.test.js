const { createLiteLLMClient } = require('../litellm-client');

function mockFetch(body, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => body }; };
  fetch.calls = calls;
  return fetch;
}

test('validates injected deps', () => {
  expect(() => createLiteLLMClient({ baseUrl: 'http://gw', adminKey: 'k' })).toThrow(/fetch/i);
  expect(() => createLiteLLMClient({ fetch: () => {}, adminKey: 'k' })).toThrow(/baseUrl/i);
  expect(() => createLiteLLMClient({ fetch: () => {}, baseUrl: 'http://gw' })).toThrow(/adminKey/i);
});

test('generateKey posts to /key/generate with the admin bearer and returns the key', async () => {
  const fetch = mockFetch({ key: 'vk-tenant-a' });
  const c = createLiteLLMClient({ fetch, baseUrl: 'http://gw/', adminKey: 'admin-123' });
  const out = await c.generateKey({ keyAlias: 'tenant-a', maxBudget: 25 });
  expect(out.key).toBe('vk-tenant-a');
  const { url, opts } = fetch.calls[0];
  expect(url).toBe('http://gw/key/generate'); // trailing slash on baseUrl normalized
  expect(opts.headers.Authorization).toBe('Bearer admin-123');
  expect(JSON.parse(opts.body)).toEqual({ key_alias: 'tenant-a', max_budget: 25 });
});

test('chat.completions.create authenticates with the VIRTUAL key, not the admin key', async () => {
  const fetch = mockFetch({ id: 'cmpl-1' });
  const c = createLiteLLMClient({ fetch, baseUrl: 'http://gw', adminKey: 'admin-123' });
  const out = await c.chat.completions.create({ model: 'gpt-x', messages: [], apiKey: 'vk-tenant-a' });
  expect(out.id).toBe('cmpl-1');
  const { url, opts } = fetch.calls[0];
  expect(url).toBe('http://gw/v1/chat/completions');
  expect(opts.headers.Authorization).toBe('Bearer vk-tenant-a'); // virtual key, not admin
  // apiKey is stripped from the body.
  expect(JSON.parse(opts.body)).toEqual({ model: 'gpt-x', messages: [] });
});

test('updateKey posts the new max_budget with the admin bearer', async () => {
  const fetch = mockFetch({ ok: true });
  const c = createLiteLLMClient({ fetch, baseUrl: 'http://gw', adminKey: 'admin-123' });
  await c.updateKey({ key: 'vk-tenant-a', maxBudget: 41 });
  const { url, opts } = fetch.calls[0];
  expect(url).toBe('http://gw/key/update');
  expect(opts.headers.Authorization).toBe('Bearer admin-123');
  expect(JSON.parse(opts.body)).toEqual({ key: 'vk-tenant-a', max_budget: 41 });
});

test('a non-ok response throws with status and the gateway detail (e.g. budget)', async () => {
  const fetch = mockFetch({ error: 'budget exceeded' }, 400);
  const c = createLiteLLMClient({ fetch, baseUrl: 'http://gw', adminKey: 'admin-123' });
  await expect(c.chat.completions.create({ model: 'x', messages: [], apiKey: 'vk' }))
    .rejects.toThrow(/400.*budget/i);
});
