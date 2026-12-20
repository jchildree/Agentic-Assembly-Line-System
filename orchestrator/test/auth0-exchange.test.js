'use strict';

const {
  exchangeCode,
  refreshAccessToken,
  isAuth0Configured,
  clearConfigCache,
} = require('../auth0-exchange');

const ENV = {
  AUTH0_DOMAIN: 'tenant.example.com',
  AUTH0_CLIENT_ID: 'cid',
  AUTH0_CLIENT_SECRET: 'csec',
  APP_BASE_URL: 'https://greensidegaming.org',
};

function fakeOidc(overrides = {}) {
  return {
    ClientSecretPost: jest.fn((secret) => ({ kind: 'client_secret_post', secret })),
    discovery: jest.fn(async () => ({ config: true })),
    authorizationCodeGrant: jest.fn(async () => ({
      access_token: 'at',
      refresh_token: 'rt',
      expires_in: 120,
    })),
    refreshTokenGrant: jest.fn(async () => ({ access_token: 'at2', expires_in: 60 })),
    ...overrides,
  };
}

beforeEach(() => {
  clearConfigCache();
  jest.restoreAllMocks();
});

test('isAuth0Configured requires domain, client id and client secret', () => {
  expect(isAuth0Configured(ENV)).toBe(true);
  expect(isAuth0Configured({})).toBe(false);
  for (const key of ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET']) {
    const partial = { ...ENV, [key]: '' };
    expect(isAuth0Configured(partial)).toBe(false);
  }
});

test('exchangeCode discovers the issuer with client_secret_post', async () => {
  const oidc = fakeOidc();
  await exchangeCode('the-code', 'verifier-1', ENV, oidc);
  expect(oidc.discovery).toHaveBeenCalledTimes(1);
  const [server, clientId, secret, auth] = oidc.discovery.mock.calls[0];
  expect(server.href).toBe('https://tenant.example.com/');
  expect(clientId).toBe('cid');
  expect(secret).toBe('csec');
  expect(auth).toEqual({ kind: 'client_secret_post', secret: 'csec' });
});

test('exchangeCode sends the redirect URI built from APP_BASE_URL and the PKCE verifier', async () => {
  const oidc = fakeOidc();
  await exchangeCode('the-code', 'verifier-1', ENV, oidc);
  const [config, currentUrl, checks] = oidc.authorizationCodeGrant.mock.calls[0];
  expect(config).toEqual({ config: true });
  expect(currentUrl.origin + currentUrl.pathname).toBe('https://greensidegaming.org/auth/callback');
  expect(currentUrl.searchParams.get('code')).toBe('the-code');
  expect(checks).toEqual({ pkceCodeVerifier: 'verifier-1' });
});

test('exchangeCode maps token fields and computes expiresAt from expires_in', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(1000000);
  const out = await exchangeCode('c', 'v', ENV, fakeOidc());
  expect(out).toEqual({ accessToken: 'at', refreshToken: 'rt', expiresAt: 1000000 + 120000 });
});

test('exchangeCode defaults expires_in to 3600 and warns when missing', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(0);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const oidc = fakeOidc({
    authorizationCodeGrant: jest.fn(async () => ({ access_token: 'at' })),
  });
  const out = await exchangeCode('c', 'v', ENV, oidc);
  expect(out.expiresAt).toBe(3600 * 1000);
  expect(out.refreshToken).toBeNull();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('expires_in missing'));
});

test('refreshAccessToken keeps the old refresh token when Auth0 omits one', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(0);
  const oidc = fakeOidc();
  const out = await refreshAccessToken('old-rt', ENV, oidc);
  const [config, token] = oidc.refreshTokenGrant.mock.calls[0];
  expect(config).toEqual({ config: true });
  expect(token).toBe('old-rt');
  expect(out).toEqual({ accessToken: 'at2', refreshToken: 'old-rt', expiresAt: 60000 });
});

test('the OIDC configuration is discovered once and reused', async () => {
  const oidc = fakeOidc();
  await exchangeCode('c1', 'v', ENV, oidc);
  await refreshAccessToken('r', ENV, oidc);
  expect(oidc.discovery).toHaveBeenCalledTimes(1);
});

test('a failed discovery is not cached, so the next call retries', async () => {
  const oidc = fakeOidc({
    discovery: jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ config: true }),
  });
  await expect(exchangeCode('c', 'v', ENV, oidc)).rejects.toThrow('boom');
  await exchangeCode('c', 'v', ENV, oidc);
  expect(oidc.discovery).toHaveBeenCalledTimes(2);
});
