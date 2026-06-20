const { shapeRendererToken } = require('./tokenIpc');

test('shapeRendererToken exposes the JWT and its expiry, NEVER the refresh token', () => {
  const out = shapeRendererToken({ jwt: 'jwt-abc', expiresAt: 1234, refreshToken: 'rt-secret' });
  expect(out).toEqual({ jwt: 'jwt-abc', expiresAt: 1234 });
  expect(JSON.stringify(out)).not.toMatch(/rt-secret/);
});

test('shapeRendererToken projects to exactly {jwt,expiresAt}, dropping ALL other fields', () => {
  const out = shapeRendererToken({
    jwt: 'jwt-abc', expiresAt: 1234,
    refreshToken: 'rt-secret', providerKey: 'sk-live', virtualKey: 'vk-x', nested: { secret: 'x' },
  });
  expect(Object.keys(out).sort()).toEqual(['expiresAt', 'jwt']);
  expect(JSON.stringify(out)).not.toMatch(/sk-live|vk-x|rt-secret/);
});

test('shapeRendererToken fails closed when there is no jwt', () => {
  expect(() => shapeRendererToken()).toThrow(/jwt/i);
  expect(() => shapeRendererToken({ expiresAt: 1234 })).toThrow(/jwt/i);
});
