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

const http = require('http');
const net = require('net');
const { makeAwaitRedirect } = require('./loopback');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

function hit(port, pathAndQuery) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathAndQuery, agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
  });
}

test('the redirect listener is armed before the browser is opened', async () => {
  const awaitRedirect = jest.fn(async (state) => ({ code: 'c', state }));
  let armedAtOpen = null;
  const flow = createOAuthFlow({
    fetch: mockFetch({ access_token: 'jwt', expires_in: 60 }),
    openBrowser: async () => { armedAtOpen = awaitRedirect.mock.calls.length; },
    awaitRedirect,
    keychain: mockKeychain(),
    config,
    makeState: () => 'st',
  });
  await flow.login('u');
  expect(armedAtOpen).toBe(1);
});

describe('loopback integration failure paths (real 127.0.0.1 listener)', () => {
  function flowWithLoopback(port, hitPath, fetch, keychain, timeoutMs) {
    let server;
    const awaitRedirect = makeAwaitRedirect(port, {
      createServer: (h) => (server = http.createServer(h)),
      ...(timeoutMs ? { timeoutMs } : {}),
    });
    return createOAuthFlow({
      fetch,
      openBrowser: async () => {
        await new Promise((r) => (server ? (server.listening ? r() : server.once('listening', r)) : setImmediate(r)));
        if (hitPath) await hit(port, hitPath);
      },
      awaitRedirect,
      keychain,
      config: { ...config, redirectUri: `http://127.0.0.1:${port}/callback` },
      makeState: () => 'expected-state',
    });
  }

  test('state mismatch on the real loopback is rejected before any token exchange', async () => {
    const port = await freePort();
    const fetch = mockFetch({ access_token: 'jwt' });
    const keychain = mockKeychain();
    const flow = flowWithLoopback(port, '/callback?code=stolen&state=attacker-state', fetch, keychain);
    await expect(flow.login('u')).rejects.toThrow(/state mismatch/i);
    expect(fetch.calls.length).toBe(0);
    expect(keychain.storeRefreshToken).not.toHaveBeenCalled();
  });

  test('a callback with a missing state is rejected as a state mismatch', async () => {
    const port = await freePort();
    const fetch = mockFetch({ access_token: 'jwt' });
    const keychain = mockKeychain();
    const flow = flowWithLoopback(port, '/callback?code=stolen', fetch, keychain);
    await expect(flow.login('u')).rejects.toThrow(/state mismatch/i);
    expect(fetch.calls.length).toBe(0);
  });

  test('no callback before the timeout rejects login and exchanges nothing', async () => {
    const port = await freePort();
    const fetch = mockFetch({ access_token: 'jwt' });
    const keychain = mockKeychain();
    const flow = flowWithLoopback(port, null, fetch, keychain, 50);
    await expect(flow.login('u')).rejects.toThrow(/auth timeout/);
    expect(fetch.calls.length).toBe(0);
    expect(keychain.storeRefreshToken).not.toHaveBeenCalled();
  });
});

describe('API audience', () => {
  const audienced = { ...config, audience: 'https://api.greensidegaming.test/' };

  test('buildAuthUrl includes audience when configured and omits it otherwise', () => {
    const withAud = new URL(buildAuthUrl({ ...audienced, codeChallenge: 'c', state: 's' }));
    expect(withAud.searchParams.get('audience')).toBe('https://api.greensidegaming.test/');
    const without = new URL(buildAuthUrl({ ...config, codeChallenge: 'c', state: 's' }));
    expect(without.searchParams.has('audience')).toBe(false);
  });

  test('with audience configured, login returns the access token JWT, not the id_token', async () => {
    const flow = createOAuthFlow({
      fetch: mockFetch({ access_token: 'api-access-jwt', id_token: 'id-jwt', expires_in: 60 }),
      openBrowser: async () => {},
      awaitRedirect: async (state) => ({ code: 'c', state }),
      keychain: mockKeychain(),
      config: audienced,
      now: () => 0,
      makeState: () => 'st',
    });
    await expect(flow.login('u')).resolves.toEqual({ jwt: 'api-access-jwt', expiresAt: 60000 });
  });

  test('with audience configured and no access_token, login fails closed', async () => {
    const flow = createOAuthFlow({
      fetch: mockFetch({ id_token: 'id-jwt', expires_in: 60 }),
      openBrowser: async () => {},
      awaitRedirect: async (state) => ({ code: 'c', state }),
      keychain: mockKeychain(),
      config: audienced,
      makeState: () => 'st',
    });
    await expect(flow.login('u')).rejects.toThrow(/non-empty jwt/);
  });

  test('without audience, login keeps preferring the id_token (existing behavior)', async () => {
    const flow = createOAuthFlow({
      fetch: mockFetch({ access_token: 'at', id_token: 'id-jwt', expires_in: 60 }),
      openBrowser: async () => {},
      awaitRedirect: async (state) => ({ code: 'c', state }),
      keychain: mockKeychain(),
      config,
      now: () => 0,
      makeState: () => 'st',
    });
    await expect(flow.login('u')).resolves.toEqual({ jwt: 'id-jwt', expiresAt: 60000 });
  });
});
