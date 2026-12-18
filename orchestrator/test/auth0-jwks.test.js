'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateKeyPairSync } = require('crypto');
const jwt = require('jsonwebtoken');
const { createJwksVerifier, createAuth0Authenticator } = require('../auth0-jwks');
const { createApiRouter } = require('../api-router');

const DOMAIN = 'example.auth0.test';
const CLIENT_ID = 'client-123';
const ISSUER = `https://${DOMAIN}/`;
const JWKS_URL = `https://${DOMAIN}/.well-known/jwks.json`;

function makeKey(kid) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    kid,
    privateKey,
    jwk: { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' },
  };
}

function signToken(kp, claims = {}, overrides = {}) {
  return jwt.sign({ sub: 'google-oauth2|123', ...claims }, kp.privateKey, {
    algorithm: 'RS256',
    keyid: kp.kid,
    issuer: ISSUER,
    audience: CLIENT_ID,
    expiresIn: '5m',
    ...overrides,
  });
}

function fakeJwks(getKeys, { ok = true, status = 200 } = {}) {
  return jest.fn(async () => ({
    ok,
    status,
    json: async () => ({ keys: getKeys().map(k => k.jwk) }),
  }));
}

describe('createJwksVerifier', () => {
  test('load() fetches the JWKS URL and verify() accepts a valid RS256 token', async () => {
    const kp = makeKey('k1');
    const fetchImpl = fakeJwks(() => [kp]);
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl, now: () => 0 });
    expect(await v.load()).toBe(1);
    expect(fetchImpl).toHaveBeenCalledWith(JWKS_URL);
    const claims = await v.verify(signToken(kp));
    expect(claims.sub).toBe('google-oauth2|123');
  });

  test('synthesizes tenant_id from sub when the claim is absent', async () => {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    const claims = await v.verify(signToken(kp, { sub: '|Auth0|ABC_1' }));
    expect(claims.tenant_id).toMatch(/^u-auth0-abc_1-[0-9a-f]{10}$/);
  });

  test('tenant ids never collide for different subs and are filesystem-safe', () => {
    const { slugTenant } = require('../auth0-jwks');
    const { createTenantContext } = require('../tenant-scope');
    const ids = [slugTenant('google-oauth2|1'), slugTenant('google-oauth2-1'), slugTenant('Google-OAuth2|1')];
    expect(new Set(ids).size).toBe(3);
    for (const id of [...ids, slugTenant('|||')]) {
      expect(() => createTenantContext(id)).not.toThrow();
    }
  });

  test('audience option is enforced and a wrong issuer is rejected', async () => {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, audience: 'https://api.greensidegaming.org', fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    const good = await v.verify(signToken(kp, {}, { audience: 'https://api.greensidegaming.org' }));
    expect(good.sub).toBe('google-oauth2|123');
    await expect(v.verify(signToken(kp, {}, { audience: CLIENT_ID }))).rejects.toThrow(/audience/);
    await expect(v.verify(signToken(kp, {}, { audience: 'https://api.greensidegaming.org', issuer: 'https://evil.example/' }))).rejects.toThrow(/issuer/);
  });

  test('a token without a string kid is malformed', async () => {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, audience: CLIENT_ID, fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    const noKid = jwt.sign({ sub: 'x' }, kp.privateKey, { algorithm: 'RS256', issuer: ISSUER, audience: CLIENT_ID, expiresIn: '5m' });
    await expect(v.verify(noKid)).rejects.toThrow(/malformed/);
  });

  test('keeps an existing tenant_id claim', async () => {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    const claims = await v.verify(signToken(kp, { tenant_id: 'acme' }));
    expect(claims.tenant_id).toBe('acme');
  });

  test('rejects an HS256 token that reuses an RSA kid', async () => {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    const forged = jwt.sign({ sub: 'attacker' }, 'shared-secret', {
      algorithm: 'HS256',
      keyid: 'k1',
      issuer: ISSUER,
      audience: CLIENT_ID,
    });
    await expect(v.verify(forged)).rejects.toThrow(/invalid algorithm/);
  });

  test('rejects a token minted for a different audience', async () => {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    await expect(v.verify(signToken(kp, {}, { audience: 'other-client' }))).rejects.toThrow(/audience invalid/);
  });

  test('unknown kid triggers one refresh that picks up a rotated key', async () => {
    const old = makeKey('k1');
    const rotated = makeKey('k2');
    let current = [old];
    let t = 0;
    const fetchImpl = fakeJwks(() => current);
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl, now: () => t });
    await v.load();
    current = [old, rotated];
    t = 60000;
    const claims = await v.verify(signToken(rotated));
    expect(claims.sub).toBe('google-oauth2|123');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('unknown kid refresh is rate limited to once per 60 seconds', async () => {
    const old = makeKey('k1');
    const stranger = makeKey('k9');
    let t = 0;
    const fetchImpl = fakeJwks(() => [old]);
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl, now: () => t });
    await v.load();
    await expect(v.verify(signToken(stranger))).rejects.toThrow('unknown kid: k9');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    t = 59999;
    await expect(v.verify(signToken(stranger))).rejects.toThrow('unknown kid: k9');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    t = 60000;
    await expect(v.verify(signToken(stranger))).rejects.toThrow('unknown kid: k9');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('concurrent unknown-kid requests share a single refresh', async () => {
    const old = makeKey('k1');
    const rotated = makeKey('k2');
    let current = [old];
    let t = 0;
    const fetchImpl = fakeJwks(() => current);
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl, now: () => t });
    await v.load();
    current = [old, rotated];
    t = 60000;
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => v.verify(signToken(rotated))));
    expect(results).toHaveLength(5);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('load() rejects when the JWKS endpoint returns an error status', async () => {
    const v = createJwksVerifier({
      domain: DOMAIN,
      clientId: CLIENT_ID,
      fetchImpl: fakeJwks(() => [], { ok: false, status: 503 }),
      now: () => 0,
    });
    await expect(v.load()).rejects.toThrow('JWKS fetch failed: 503');
  });
});

describe('createAuth0Authenticator', () => {
  async function ready() {
    const kp = makeKey('k1');
    const v = createJwksVerifier({ domain: DOMAIN, clientId: CLIENT_ID, fetchImpl: fakeJwks(() => [kp]), now: () => 0 });
    await v.load();
    return { kp, auth: createAuth0Authenticator(v) };
  }

  test('returns tenantContext, tier and claims from a verified token', async () => {
    const { kp, auth } = await ready();
    const out = await auth.authenticate(signToken(kp, { sub: 'Acme|Owner', sub_tier: 'pro' }));
    expect(out.tenantContext).toBeDefined();
    expect(out.tier).toBe('pro');
    expect(out.claims.tenant_id).toMatch(/^u-acme-owner-[0-9a-f]{10}$/);
  });

  test('rejects a token whose signature does not match the kid key', async () => {
    const { auth } = await ready();
    const impostor = makeKey('k1');
    await expect(auth.authenticate(signToken(impostor))).rejects.toThrow();
  });
});

describe('api-router awaits an async authenticate', () => {
  function services() {
    return {
      getWallet: jest.fn(async () => ({ balance: 0 })),
      startRun: jest.fn(async () => ({})),
      getRun: jest.fn(async () => ({})),
      resumeRun: jest.fn(async () => ({})),
      listRuns: jest.fn(async () => []),
      createTopUp: jest.fn(async () => ({})),
    };
  }

  test('a rejected async authenticate yields 401 and no service call', async () => {
    const svc = services();
    const router = createApiRouter({
      authenticate: async () => { throw new Error('bad token'); },
      services: svc,
    });
    const res = await router({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer t' }, body: {} });
    expect(res.status).toBe(401);
    expect(svc.getWallet).not.toHaveBeenCalled();
  });

  test('a resolved async authenticate passes tenantContext to the service', async () => {
    const svc = services();
    const ctx = { tenantId: 't1' };
    const router = createApiRouter({
      authenticate: async () => ({ tenantContext: ctx }),
      services: svc,
    });
    const res = await router({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer t' }, body: {} });
    expect(res.status).not.toBe(401);
    expect(svc.getWallet).toHaveBeenCalledWith(ctx);
  });
});

describe('buildDeps Auth0 wiring', () => {
  let runsDir;

  beforeEach(() => {
    runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-jwks-'));
  });

  afterEach(() => {
    fs.rmSync(runsDir, { recursive: true, force: true });
  });

  test('startup loads JWKS; a token for another audience gets 401; a correct token does not', async () => {
    const { buildDeps, dispatch } = require('../server');
    const kp = makeKey('k1');
    const fetchImpl = fakeJwks(() => [kp]);
    const deps = await buildDeps(
      { AUTH0_DOMAIN: DOMAIN, AUTH0_CLIENT_ID: CLIENT_ID, AUTH0_AUDIENCE: CLIENT_ID, AAL_RUNS_DIR: runsDir, AAL_ADAPTERS: 'stub' },
      { fetchImpl }
    );
    expect(fetchImpl).toHaveBeenCalledWith(JWKS_URL);

    const wrongAud = signToken(kp, {}, { audience: 'other-client' });
    const denied = await dispatch(
      { method: 'GET', path: '/wallet', headers: { authorization: 'Bearer ' + wrongAud }, rawBody: '' },
      deps
    );
    expect(denied.status).toBe(401);

    const good = signToken(kp);
    const allowed = await dispatch(
      { method: 'GET', path: '/wallet', headers: { authorization: 'Bearer ' + good }, rawBody: '' },
      deps
    );
    expect(allowed.status).not.toBe(401);
  });

  test('startup fails closed when the JWKS fetch fails', async () => {
    const { buildDeps } = require('../server');
    await expect(
      buildDeps(
        { AUTH0_DOMAIN: DOMAIN, AUTH0_CLIENT_ID: CLIENT_ID, AUTH0_AUDIENCE: CLIENT_ID, AAL_RUNS_DIR: runsDir, AAL_ADAPTERS: 'stub' },
        { fetchImpl: fakeJwks(() => [], { ok: false, status: 500 }) }
      )
    ).rejects.toThrow('JWKS fetch failed: 500');
  });
});
