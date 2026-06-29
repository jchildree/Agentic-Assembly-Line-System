const { createRealGatewayAdapter } = require('../gateway-real');
const { createTenantContext } = require('../../orchestrator/tenant-scope');

function mockFetch(routes) {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, opts });
    const path = new URL(url).pathname;
    const body = routes[path] || { ok: true };
    return { ok: true, status: 200, json: async () => body };
  };
  fetch.calls = calls;
  return fetch;
}

function build() {
  const fetch = mockFetch({
    '/key/generate': { key: 'vk-tenant-a' },
    '/v1/chat/completions': { id: 'cmpl-1' },
    '/key/update': { ok: true },
  });
  const gw = createRealGatewayAdapter({
    litellm: { fetch, baseUrl: 'http://gw', adminKey: 'admin-123' },
    bufferUsd: 1,
  });
  return { gw, fetch };
}

test('createRealGatewayAdapter validates litellm config', () => {
  expect(() => createRealGatewayAdapter({ litellm: { baseUrl: 'http://gw', adminKey: 'k' } })).toThrow(/fetch/i);
});

test('mintVirtualKey flows through to the real LiteLLM client and returns only the virtual key', async () => {
  const { gw } = build();
  const out = await gw.mintVirtualKey(createTenantContext('tenant-a'), { budgetUsd: 25 });
  expect(out.virtualKey).toBe('vk-tenant-a');
  expect(JSON.stringify(out)).not.toMatch(/sk-real/);
});

test('chatCompletion routes through the real client with the virtual key as bearer', async () => {
  const { gw, fetch } = build();
  const res = await gw.chatCompletion('vk-tenant-a', { model: 'gpt-x', messages: [] });
  expect(res.id).toBe('cmpl-1');
  const chatCall = fetch.calls.find(c => c.url.endsWith('/v1/chat/completions'));
  expect(chatCall.opts.headers.Authorization).toBe('Bearer vk-tenant-a');
  expect(JSON.stringify(chatCall.opts)).not.toMatch(/admin-123/);
});

test('resyncBudget pushes balance + buffer through the real client', async () => {
  const { gw, fetch } = build();
  await gw.resyncBudget('vk-tenant-a', 40);
  const updateCall = fetch.calls.find(c => c.url.endsWith('/key/update'));
  expect(JSON.parse(updateCall.opts.body)).toEqual({ key: 'vk-tenant-a', max_budget: 41 });
});
