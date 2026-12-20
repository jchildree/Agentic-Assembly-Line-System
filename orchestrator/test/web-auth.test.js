// orchestrator/test/web-auth.test.js
const { webcrypto } = require('crypto');
const { createAuth, AuthError } = require('../../web/lib/auth');

function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function build(over) {
  const storage = memStore();
  const session = memStore();
  const loc = { origin: 'https://greensidegaming.org', href: '' };
  let t = 1700000000000;
  const deps = Object.assign({
    config: { auth0Domain: 'tenant.auth0.com', auth0ClientId: 'cid', auth0Audience: 'https://api.aal', apiBase: '' },
    storage, session, location: loc, crypto: webcrypto,
    fetchFn: jest.fn(),
    now: () => t,
  }, over || {});
  return { auth: createAuth(deps), storage, session, loc, deps, tick: (ms) => { t += ms; } };
}

test('startLogin stores verifier+state and redirects with S256 challenge', async () => {
  const { auth, session, loc } = build();
  await auth.startLogin();
  const verifier = session.getItem('pkce_verifier');
  const state = session.getItem('pkce_state');
  expect(verifier.length).toBeGreaterThanOrEqual(43);
  const url = new URL(loc.href);
  expect(url.origin).toBe('https://tenant.auth0.com');
  expect(url.pathname).toBe('/authorize');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('state')).toBe(state);
  expect(url.searchParams.get('client_id')).toBe('cid');
  expect(url.searchParams.get('audience')).toBe('https://api.aal');
  expect(url.searchParams.get('redirect_uri')).toBe('https://greensidegaming.org/web/callback.html');
  expect(url.searchParams.get('scope')).toMatch(/offline_access/);
  const expected = require('crypto').createHash('sha256').update(verifier).digest('base64url');
  expect(url.searchParams.get('code_challenge')).toBe(expected);
});

test('startLogin throws when Auth0 is not configured', async () => {
  const { auth } = build({ config: { auth0Domain: '', auth0ClientId: '' } });
  await expect(auth.startLogin()).rejects.toThrow(/not configured/);
});

test('handleCallback exchanges code, saves tokens, clears pkce', async () => {
  const { auth, session, deps } = build();
  session.setItem('pkce_state', 'S1');
  session.setItem('pkce_verifier', 'V1');
  deps.fetchFn.mockResolvedValue(jsonRes(200, { accessToken: 'AT', refreshToken: 'RT', expiresAt: 1800000000000 }));
  await auth.handleCallback('?code=abc&state=S1');
  const [url, opts] = deps.fetchFn.mock.calls[0];
  expect(url).toBe('/auth/callback');
  expect(JSON.parse(opts.body)).toEqual({ code: 'abc', codeVerifier: 'V1' });
  expect(session.getItem('pkce_verifier')).toBeNull();
  expect(auth.getAccessToken()).toBe('AT');
});

test('handleCallback rejects state mismatch, auth0 error, and missing verifier without fetching', async () => {
  const { auth, session, deps } = build();
  session.setItem('pkce_state', 'S1');
  session.setItem('pkce_verifier', 'V1');
  await expect(auth.handleCallback('?code=abc&state=OTHER')).rejects.toThrow(/state mismatch/);
  await expect(auth.handleCallback('?error=access_denied&error_description=Nope')).rejects.toThrow(/Nope/);
  session.removeItem('pkce_verifier');
  await expect(auth.handleCallback('?code=abc&state=S1')).rejects.toThrow(/state mismatch/);
  expect(deps.fetchFn).not.toHaveBeenCalled();
});

test('handleCallback surfaces exchange failure', async () => {
  const { auth, session, deps } = build();
  session.setItem('pkce_state', 'S1');
  session.setItem('pkce_verifier', 'V1');
  deps.fetchFn.mockResolvedValue(jsonRes(502, { error: 'x' }));
  await expect(auth.handleCallback('?code=abc&state=S1')).rejects.toThrow(/Token exchange failed \(502\)/);
  expect(auth.getAccessToken()).toBeNull();
});

test('getAccessToken returns null within 60s of expiry and accepts seconds-based expiresAt', () => {
  const { auth, storage, tick } = build();
  auth.saveTokens({ accessToken: 'AT', refreshToken: 'RT', expiresAt: 1700000000000 + 120000 });
  expect(auth.getAccessToken()).toBe('AT');
  tick(61000);
  expect(auth.getAccessToken()).toBeNull();
  auth.saveTokens({ accessToken: 'B', expiresAt: 5000 });
  expect(JSON.parse(storage.getItem('aal_tokens')).expiresAt).toBe(5000000);
});

test('refresh posts refreshToken, keeps old refresh token if none returned, and is single-flight', async () => {
  const { auth, deps } = build();
  auth.saveTokens({ accessToken: 'old', refreshToken: 'RT', expiresAt: 1 });
  let resolve;
  deps.fetchFn.mockImplementation(() => new Promise((r) => { resolve = () => r(jsonRes(200, { accessToken: 'NEW', expiresAt: 1800000000000 })); }));
  const p1 = auth.refresh();
  const p2 = auth.refresh();
  resolve();
  await Promise.all([p1, p2]);
  expect(deps.fetchFn).toHaveBeenCalledTimes(1);
  expect(JSON.parse(deps.fetchFn.mock.calls[0][1].body)).toEqual({ refreshToken: 'RT' });
  expect(auth.getAccessToken()).toBe('NEW');
  expect(JSON.parse(deps.storage.getItem('aal_tokens')).refreshToken).toBe('RT');
});

test('refresh clears the session on 4xx but keeps it on 5xx (transient)', async () => {
  const a = build();
  a.auth.saveTokens({ accessToken: 'o', refreshToken: 'RT', expiresAt: 1 });
  a.deps.fetchFn.mockResolvedValue(jsonRes(401, { error: 'bad' }));
  await expect(a.auth.refresh()).rejects.toMatchObject({ name: 'AuthError', transient: false });
  expect(a.storage.getItem('aal_tokens')).toBeNull();

  const b = build();
  b.auth.saveTokens({ accessToken: 'o', refreshToken: 'RT', expiresAt: 1 });
  b.deps.fetchFn.mockResolvedValue(jsonRes(502, { error: 'bad' }));
  await expect(b.auth.refresh()).rejects.toMatchObject({ transient: true });
  expect(b.storage.getItem('aal_tokens')).not.toBeNull();
});

test('refresh without a refresh token fails non-transiently', async () => {
  const { auth } = build();
  auth.saveTokens({ accessToken: 'o', expiresAt: 1 });
  await expect(auth.refresh()).rejects.toMatchObject({ transient: false });
});

test('hasSession and logout', () => {
  const { auth, storage, loc } = build();
  expect(auth.hasSession()).toBe(false);
  auth.saveTokens({ accessToken: 'A', refreshToken: 'R', expiresAt: 1800000000000 });
  expect(auth.hasSession()).toBe(true);
  auth.logout();
  expect(storage.getItem('aal_tokens')).toBeNull();
  expect(loc.href).toMatch(/^https:\/\/tenant\.auth0\.com\/v2\/logout\?/);
  expect(loc.href).toContain(encodeURIComponent('https://greensidegaming.org/web/index.html'));
});

test('saveTokens rejects a malformed response', () => {
  const { auth } = build();
  expect(() => auth.saveTokens({})).toThrow(AuthError);
});
