const crypto = require('crypto');
const { generatePkce, buildAuthUrl, exchangeCode, createOAuthFlow } = require('./oauth');

function mockFetch(body, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => body }; };
  fetch.calls = calls;
  return fetch;
}

function mockKeychain() {
  const store = new Map();
  return {
    store,
    storeRefreshToken: jest.fn(async (acct, tok) => { store.set(acct, tok); }),
    getRefreshToken: jest.fn(async (acct) => (store.has(acct) ? store.get(acct) : null)),
    clearRefreshToken: jest.fn(async (acct) => { store.delete(acct); }),
  };
}

const config = {
  authEndpoint: 'https://idp.test/authorize',
  tokenEndpoint: 'https://idp.test/token',
  clientId: 'desktop-client',
  redirectUri: 'http://127.0.0.1:8123/callback',
};

test('generatePkce produces a verifier whose S256 hash is the challenge', () => {
  const { codeVerifier, codeChallenge } = generatePkce();
  expect(codeVerifier).toMatch(/^[A-Za-z0-9_-]+$/); // base64url, no padding
  const expected = crypto.createHash('sha256').update(codeVerifier).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  expect(codeChallenge).toBe(expected);
});

test('buildAuthUrl carries PKCE S256 + state and the right response_type', () => {
  const url = new URL(buildAuthUrl({ ...config, codeChallenge: 'chal', state: 'st' }));
  expect(url.searchParams.get('response_type')).toBe('code');
  expect(url.searchParams.get('code_challenge')).toBe('chal');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('state')).toBe('st');
  expect(url.searchParams.get('client_id')).toBe('desktop-client');
});

test('exchangeCode posts a form-encoded authorization_code grant', async () => {
  const fetch = mockFetch({ access_token: 'jwt', refresh_token: 'rt', expires_in: 3600 });
  const out = await exchangeCode({ fetch, tokenEndpoint: config.tokenEndpoint, clientId: config.clientId, redirectUri: config.redirectUri, code: 'c', codeVerifier: 'v' });
  expect(out.access_token).toBe('jwt');
  const { url, opts } = fetch.calls[0];
  expect(url).toBe('https://idp.test/token');
  expect(opts.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  const sent = new URLSearchParams(opts.body);
  expect(sent.get('grant_type')).toBe('authorization_code');
  expect(sent.get('code_verifier')).toBe('v');
});

describe('createOAuthFlow', () => {
  test('validates injected deps + config', () => {
    expect(() => createOAuthFlow({ openBrowser: () => {}, awaitRedirect: () => {}, keychain: mockKeychain(), config })).toThrow(/fetch/i);
    expect(() => createOAuthFlow({ fetch: () => {}, openBrowser: () => {}, awaitRedirect: () => {}, keychain: mockKeychain(), config: {} })).toThrow(/config/i);
  });

  test('login: opens browser, exchanges the code, stores refresh token, returns JWT-only', async () => {
    const fetch = mockFetch({ access_token: 'jwt-abc', refresh_token: 'rt-secret', expires_in: 3600 });
    const keychain = mockKeychain();
    const opened = [];
    const flow = createOAuthFlow({
      fetch,
      openBrowser: async (u) => opened.push(u),
      awaitRedirect: async (state) => ({ code: 'auth-code', state }), // loopback echoes the state
      keychain, config,
      now: () => 1000,
      makeState: () => 'fixed-state',
    });
    const out = await flow.login('user@example.com');
    expect(opened[0]).toContain('https://idp.test/authorize');
    expect(out).toEqual({ jwt: 'jwt-abc', expiresAt: 1000 + 3600 * 1000 });
    expect(JSON.stringify(out)).not.toMatch(/rt-secret/); // refresh token never reaches the renderer shape
    expect(keychain.store.get('user@example.com')).toBe('rt-secret'); // stored main-side only
  });

  test('login: a state mismatch is rejected (CSRF) before any token exchange', async () => {
    const fetch = mockFetch({ access_token: 'jwt' });
    const keychain = mockKeychain();
    const flow = createOAuthFlow({
      fetch,
      openBrowser: async () => {},
      awaitRedirect: async () => ({ code: 'auth-code', state: 'attacker-state' }),
      keychain, config, makeState: () => 'expected-state',
    });
    await expect(flow.login('u')).rejects.toThrow(/state mismatch/i);
    expect(fetch.calls.length).toBe(0); // never exchanged
    expect(keychain.storeRefreshToken).not.toHaveBeenCalled();
  });

  test('refresh: uses the stored refresh token, rotates it, returns a fresh JWT', async () => {
    const fetch = mockFetch({ access_token: 'jwt-2', refresh_token: 'rt-rotated', expires_in: 1800 });
    const keychain = mockKeychain();
    await keychain.storeRefreshToken('u', 'rt-old');
    const flow = createOAuthFlow({ fetch, openBrowser: async () => {}, awaitRedirect: async () => ({}), keychain, config, now: () => 0 });
    const out = await flow.refresh('u');
    expect(out).toEqual({ jwt: 'jwt-2', expiresAt: 1800 * 1000 });
    const sent = new URLSearchParams(fetch.calls[0].opts.body);
    expect(sent.get('grant_type')).toBe('refresh_token');
    expect(sent.get('refresh_token')).toBe('rt-old');
    expect(keychain.store.get('u')).toBe('rt-rotated'); // rotation persisted
  });

  test('refresh: no stored token fails closed', async () => {
    const flow = createOAuthFlow({ fetch: mockFetch({}), openBrowser: async () => {}, awaitRedirect: async () => ({}), keychain: mockKeychain(), config });
    await expect(flow.refresh('nobody')).rejects.toThrow(/no stored refresh token/i);
  });
});
