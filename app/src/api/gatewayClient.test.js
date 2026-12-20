const { createGatewayClient } = require('./gatewayClient');

function mockFetch(body, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => body }; };
  fetch.calls = calls;
  return fetch;
}

test('calls the OpenAI-compatible endpoint with a JWT bearer and no provider key', async () => {
  const fetch = mockFetch({ id: 'cmpl-1' });
  const client = createGatewayClient({ fetch, gatewayUrl: 'https://gw.test', getToken: () => 'jwt-xyz' });
  const out = await client.chat({ model: 'gpt-x', messages: [{ role: 'user', content: 'hi' }] });
  expect(out.id).toBe('cmpl-1');
  const { url, opts } = fetch.calls[0];
  expect(url).toBe('https://gw.test/v1/chat/completions');
  expect(opts.headers.Authorization).toBe('Bearer jwt-xyz');
  expect(JSON.stringify(opts)).not.toMatch(/sk-/);
});

test('throws on a non-ok gateway response (fail closed)', async () => {
  const fetch = mockFetch({ error: 'budget' }, 402);
  const client = createGatewayClient({ fetch, gatewayUrl: 'https://gw.test', getToken: () => 'jwt-xyz' });
  await expect(client.chat({ model: 'gpt-x', messages: [] })).rejects.toThrow();
});

test('chat fails closed (no request sent) when getToken returns a non-string', async () => {
  const fetch = mockFetch({ id: 'cmpl-1' });
  const client = createGatewayClient({ fetch, gatewayUrl: 'https://gw.test', getToken: () => null });
  await expect(client.chat({ model: 'gpt-x', messages: [] })).rejects.toThrow(/jwt/i);
  expect(fetch.calls.length).toBe(0); // never sent a "Bearer null" request
});

test('createGatewayClient validates its injected deps', () => {
  expect(() => createGatewayClient({ gatewayUrl: 'https://gw.test', getToken: () => 'x' })).toThrow(/fetch/i);
  expect(() => createGatewayClient({ fetch: () => {}, getToken: () => 'x' })).toThrow(/apiBaseUrl/i);
  expect(() => createGatewayClient({ fetch: () => {}, gatewayUrl: 'https://gw.test' })).toThrow(/getToken/i);
});

test('createGatewayClient rejects a non-https remote gateway URL', () => {
  const fetch = jest.fn();
  expect(() => createGatewayClient({ fetch, gatewayUrl: 'http://example.com/api', getToken: () => 'jwt' }))
    .toThrow(/https/);
});
