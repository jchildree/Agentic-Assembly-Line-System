const { createGcpSecretClient } = require('../gcp-secret-client');

function mockSm(secretValue) {
  const calls = [];
  return {
    calls,
    accessSecretVersion: async ({ name }) => {
      calls.push(name);
      return [{ payload: { data: Buffer.from(secretValue, 'utf8') } }];
    },
  };
}

test('validates the injected client and projectId', () => {
  expect(() => createGcpSecretClient(null, { projectId: 'p' })).toThrow(/smClient/);
  expect(() => createGcpSecretClient({}, { projectId: 'p' })).toThrow(/smClient/);
  expect(() => createGcpSecretClient(mockSm('x'), {})).toThrow(/projectId/);
});

test('access resolves a bare name to the latest-version resource path and returns the string', async () => {
  const sm = mockSm('sk-real-anthropic');
  const c = createGcpSecretClient(sm, { projectId: 'aal-prod' });
  const value = await c.access('anthropic-key');
  expect(value).toBe('sk-real-anthropic');
  expect(sm.calls[0]).toBe('projects/aal-prod/secrets/anthropic-key/versions/latest');
});

test('access passes through an already-qualified resource path unchanged', async () => {
  const sm = mockSm('sk-real');
  const c = createGcpSecretClient(sm, { projectId: 'aal-prod' });
  await c.access('projects/other/secrets/k/versions/3');
  expect(sm.calls[0]).toBe('projects/other/secrets/k/versions/3');
});

test('access throws when the secret version has no payload', async () => {
  const sm = { accessSecretVersion: async () => [{ payload: {} }] };
  const c = createGcpSecretClient(sm, { projectId: 'aal-prod' });
  await expect(c.access('missing')).rejects.toThrow(/no payload/);
});
