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

test('toUserError maps secure-storage failure to a stable code and message', () => {
  const { toUserError } = require('./tokenIpc');
  const { SecureStorageUnavailableError } = require('./fileKeytar');
  const out = toUserError(new SecureStorageUnavailableError());
  expect(out).toEqual({ ok: false, code: 'SECURE_STORAGE_UNAVAILABLE', error: expect.stringMatching(/Secure storage is unavailable/) });
});

test('toUserError maps any other error to ERROR with its message and never throws', () => {
  const { toUserError } = require('./tokenIpc');
  expect(toUserError(new Error('boom'))).toEqual({ ok: false, code: 'ERROR', error: 'boom' });
  expect(toUserError(undefined)).toEqual({ ok: false, code: 'ERROR', error: 'Unknown error' });
});
