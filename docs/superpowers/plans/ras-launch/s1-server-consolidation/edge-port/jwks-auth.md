# Auth0 JWKS/RS256 Verification (kid cache + refresh) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Plan ID:** s1 / edge-port / jwks-auth (leaf, depth 4)
**Parent ADR:** `docs/superpowers/adrs/0002-launch-readiness-scope.md` (section 1, server consolidation)
**Repo:** `E:\repos\AALS` (run all commands from this root, branch `feat/ouroboros-console` or a feature branch off it; never commit to `main`)

**Goal:** Port the Auth0 RS256 JWKS verification from the legacy `server/index.js` (lines 35-70: `jwksKeys`, `loadJwks`, `makeVerifyFn`) into a new module `orchestrator/auth0-jwks.js` with a kid-keyed key cache and a single, rate-limited JWKS refresh on unknown kid. Wire it into the canonical `orchestrator/server.js` so that when `AUTH0_DOMAIN` and `AUTH0_CLIENT_ID` are set, the server verifies Auth0 tokens; otherwise it keeps the HS256 dev path.

**Architecture:**
- `createJwksVerifier({ domain, clientId, fetchImpl, now })` returns `{ load(), verify(token) }`.
  - `load()` fetches `https://<domain>/.well-known/jwks.json`, builds a `Map` of kid -> `crypto.createPublicKey` objects (RSA, `use` absent or `sig` only), and replaces the cache atomically.
  - `verify(token)` decodes the header, resolves the key by kid, runs `jwt.verify` with `algorithms: ['RS256']` and `audience: clientId`, then synthesizes `claims.tenant_id` from `sub` when absent.
  - Unknown kid: if a refresh is already in flight, wait for it; otherwise refresh only when at least 60 seconds have passed since the last refresh attempt. After that, still unknown means `unknown kid: <kid>`.
- `createAuth0Authenticator(verifier)` returns `{ authenticate(token) }` (async). `createTokenAuthenticator` in `orchestrator/auth.js` is synchronous and calls its `verifyFn` synchronously, while `verify` is async. So the authenticator awaits `verify`, then hands the verified claims to `createTokenAuthenticator(() => claims)` to build the fail-closed tenant context. `orchestrator/auth.js` is NOT modified.
- `orchestrator/api-router.js` calls `authenticate` synchronously today. Its one call site gets an `await` so an async authenticate works. A synchronous authenticate (the HS256 path) still works unchanged.
- `buildDeps` in `orchestrator/server.js` becomes `async`. The JWKS load happens inside it, so a failed JWKS fetch at startup rejects `start()` and the process exits non-zero (fail closed).

**Tech stack:** Node.js (built-in `crypto`, global `fetch` on Node 18+, Node 24 is installed), `jsonwebtoken` ^9.0.3 (already in `package.json`), Jest 29.7.0 (`npm test` runs `jest`).

---

## Seam contracts

**Inputs this plan needs (must already exist on the branch when execution starts):**
- `orchestrator/auth.js` exports `createTokenAuthenticator(verifyFn)` returning `{ authenticate(token) }`. `authenticate` is synchronous and returns `{ tenantContext, tier, claims }`, or throws `TenantScopeError` / verify errors. Verified in the repo at plan time.
- `orchestrator/jwt-verify.js` exports `createJwtAuthenticator({ secretOrPublicKey, algorithms })` returning `{ authenticate }` (HS256 dev path, unchanged).
- `orchestrator/api-router.js` exports `createApiRouter({ authenticate, services })`, which returns an async function `apiRouter({ method, path, headers, body })`.
- `orchestrator/server.js` exports `{ dispatch, buildDeps, createServer, start }` (current form: `buildDeps(env)` synchronous).
- Environment: `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID` (both optional; both set enables RS256 mode).

**Outputs this plan provides:**
- `orchestrator/auth0-jwks.js` exports:
  - `createJwksVerifier({ domain, clientId, fetchImpl = globalThis.fetch, now = () => Date.now() })` returns `{ load(): Promise<number>, verify(token): Promise<claims> }`. `load()` resolves to the number of cached keys. `verify` rejects on any failure (fail closed).
  - `createAuth0Authenticator(verifier)` returns `{ authenticate(token): Promise<{ tenantContext, tier, claims }> }`.
- `orchestrator/api-router.js`: `authenticate` may return a Promise (awaited). Contract for any future caller: `authenticate` returns `{ tenantContext }` or throws.
- `orchestrator/server.js`:
  - `buildDeps(env = process.env, { fetchImpl } = {})` is now `async` and resolves to `{ apiRouter, webhookHandler, tenantStore }` (same shape as before). The optional `fetchImpl` is a test seam for the JWKS fetch.
  - `start(env = process.env)` is now `async`. Its return value is the `http.Server`.
  - Running the file directly (`node orchestrator/server.js`) exits with code 1 and a `[AAL] startup failed:` message if startup (including JWKS load) rejects.

**Breaking change to call out for downstream plans:** `buildDeps` is async. Any caller that uses it synchronously must `await` it. Known callers at plan time:
- `orchestrator/test/server-dispatch.test.js` imports only `dispatch`, so it is unaffected.
- The s2 plan (`s2-security-hardening.md`, Task 7) and the s5 plan (`s5-web-client.md`, web-serving test) written before this change show `createServer(buildDeps(env))` and, in s2, `expect(() => buildDeps(...)).toThrow(...)`. Those must be reconciled at stitch time: `await buildDeps(env)` and `await expect(buildDeps(...)).rejects.toThrow(...)`.

**Overlap to resolve at stitch time (not solved here):** `s2-security-hardening.md` Task 3 creates `orchestrator/security/auth0-verifier.js` and Task 7 deletes the legacy `loadJwks`. That plan adds issuer checks and its own kid refetch. This plan's verifier is the canonical JWKS cache per the item brief. When s2 executes, it should either import `createJwksVerifier` from `orchestrator/auth0-jwks.js` and add its issuer check there, or delete this module. Two independent verifiers must not coexist.

**Out of scope (explicit):** issuer (`iss`) validation (s2 Task 3), `server/auth.js` (Auth0 code exchange, untouched), deleting `server/index.js` (a later s1 plan), rate limiting on auth routes (s2), JWKS refetch on a timer (not required: refresh is on unknown kid only).

## Files touched (exact)

| Action | Path | Purpose |
|--------|------|---------|
| Create | `orchestrator/auth0-jwks.js` | JWKS cache, verifier, async authenticator |
| Create | `orchestrator/test/auth0-jwks.test.js` | Unit, api-router, and wiring tests (no network) |
| Modify | `orchestrator/api-router.js` | Line 39: `await` the authenticate call |
| Modify | `orchestrator/server.js` | Add require; add `buildAuthenticate`; make `buildDeps` async with `fetchImpl` option; make `start` async |
| Not touched | `server/index.js`, `server/auth.js`, `orchestrator/auth.js`, `orchestrator/jwt-verify.js`, `orchestrator/test/server-dispatch.test.js` | Listed so the executor does not edit them |

---

## Task 1: Baseline and dependency check

**Files:** none modified.

- [ ] **Step 1: Install dependencies in this worktree**

The worktree may not have `node_modules`. Run:

```bash
cd "E:/repos/AALS" && npm ci
```

Expected: exits 0 and ends with a line like `added N packages` (or `up to date`).

- [ ] **Step 2: Confirm jsonwebtoken loads**

```bash
cd "E:/repos/AALS" && node -e "require('jsonwebtoken'); console.log('jwt ok')"
```

Expected output: `jwt ok`

- [ ] **Step 3: Record the baseline test run**

```bash
cd "E:/repos/AALS" && npx jest 2>&1 | tail -n 6
```

Expected: a summary with `Test Suites: ... passed` and `Tests: ... passed` and no `failed` count. Record the `Tests:` number. If anything is already failing, stop and report it; do not start Task 2 on a red baseline.

---

## Task 2: Write the failing test file

**Files:**
- Create: `orchestrator/test/auth0-jwks.test.js`

- [ ] **Step 1: Create the test file with this exact content**

```javascript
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
    expect(claims.tenant_id).toBe('auth0-abc_1');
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
    expect(out.claims.tenant_id).toBe('acme-owner');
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
      { AUTH0_DOMAIN: DOMAIN, AUTH0_CLIENT_ID: CLIENT_ID, AAL_RUNS_DIR: runsDir },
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
        { AUTH0_DOMAIN: DOMAIN, AUTH0_CLIENT_ID: CLIENT_ID, AAL_RUNS_DIR: runsDir },
        { fetchImpl: fakeJwks(() => [], { ok: false, status: 500 }) }
      )
    ).rejects.toThrow('JWKS fetch failed: 500');
  });
});
```

- [ ] **Step 2: Run the new file and confirm it fails for the right reason**

```bash
cd "E:/repos/AALS" && npx jest orchestrator/test/auth0-jwks.test.js 2>&1 | tail -n 15
```

Expected: the suite fails with `Cannot find module '../auth0-jwks'` (the module does not exist yet). `Tests: 0 total` or a suite-level failure is acceptable at this step. Any other error means the test file has a typo; fix it before continuing.

---

## Task 3: Implement the verifier module

**Files:**
- Create: `orchestrator/auth0-jwks.js`

- [ ] **Step 1: Create the module with this exact content**

```javascript
'use strict';

const { createPublicKey } = require('crypto');
const jwt = require('jsonwebtoken');
const { createTokenAuthenticator } = require('./auth');

const REFRESH_MIN_INTERVAL_MS = 60 * 1000;

function slugTenant(sub) {
  return sub.replace(/[^a-z0-9_-]/gi, '-').replace(/^-+/, '').toLowerCase();
}

function createJwksVerifier({ domain, clientId, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  if (!domain) throw new Error('domain is required');
  if (!clientId) throw new Error('clientId is required');
  if (typeof fetchImpl !== 'function') throw new Error('fetchImpl is required');

  const jwksUrl = `https://${domain}/.well-known/jwks.json`;
  let keys = new Map();
  let lastAttemptAt = -Infinity;
  let inflight = null;

  async function fetchKeys() {
    lastAttemptAt = now();
    const res = await fetchImpl(jwksUrl);
    if (!res.ok) throw new Error('JWKS fetch failed: ' + res.status);
    const body = await res.json();
    const next = new Map();
    for (const jwk of Array.isArray(body.keys) ? body.keys : []) {
      if (!jwk.kid || jwk.kty !== 'RSA') continue;
      if (jwk.use && jwk.use !== 'sig') continue;
      next.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    }
    keys = next;
    return next.size;
  }

  function refresh() {
    if (!inflight) {
      inflight = fetchKeys().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  async function keyFor(kid) {
    if (keys.has(kid)) return keys.get(kid);
    if (inflight) {
      await inflight;
    } else if (now() - lastAttemptAt >= REFRESH_MIN_INTERVAL_MS) {
      await refresh();
    }
    if (keys.has(kid)) return keys.get(kid);
    throw new Error('unknown kid: ' + kid);
  }

  async function verify(token) {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || !decoded.header) throw new Error('malformed JWT');
    const key = await keyFor(decoded.header.kid);
    const claims = jwt.verify(token, key, { algorithms: ['RS256'], audience: clientId });
    if (!claims.tenant_id && typeof claims.sub === 'string') {
      claims.tenant_id = slugTenant(claims.sub);
    }
    return claims;
  }

  return { load: refresh, verify };
}

function createAuth0Authenticator(verifier) {
  if (!verifier || typeof verifier.verify !== 'function') {
    throw new Error('verifier with verify() is required');
  }
  return {
    async authenticate(token) {
      const claims = await verifier.verify(token);
      return createTokenAuthenticator(() => claims).authenticate(token);
    },
  };
}

module.exports = { createJwksVerifier, createAuth0Authenticator };
```

Notes for the executor:
- `load` is `refresh` directly, so an explicit startup load ignores the 60-second rule (the cache starts empty and `lastAttemptAt` is `-Infinity`), and it still records `lastAttemptAt`, so an unknown kid right after startup does not trigger a second fetch within 60 seconds.
- `createTokenAuthenticator` is called per request with a closure over the already-verified claims. This keeps `orchestrator/auth.js` unchanged and keeps the tenant-slug re-validation and fail-closed `tenant_id` check in one place.

- [ ] **Step 2: Run the verifier and authenticator tests**

```bash
cd "E:/repos/AALS" && npx jest orchestrator/test/auth0-jwks.test.js -t "createJwksVerifier|createAuth0Authenticator" 2>&1 | tail -n 25
```

Expected: `Tests: 11 passed, 11 total` (9 in `createJwksVerifier`, 2 in `createAuth0Authenticator`) with 4 skipped by `-t` filter from the other describes, so the printed total may show `4 skipped`. No failures.

If a test in the `unknown kid` group fails with a count mismatch, check that `now` is injected as `() => t` and that `load()` runs before `t` changes.

---

## Task 4: Make the api-router await authenticate

**Files:**
- Modify: `orchestrator/api-router.js` (line 39)

- [ ] **Step 1: Replace the authenticate call**

Edit `orchestrator/api-router.js`. Replace exactly this line:

```javascript
      const result = authenticate(bearer(headers));
```

with:

```javascript
      const result = await authenticate(bearer(headers));
```

The `try`/`catch` around it already converts a rejected promise into a 401, so no other change is needed. Do not change the `catch` body.

- [ ] **Step 2: Run the api-router tests and the new api-router describe**

```bash
cd "E:/repos/AALS" && npx jest orchestrator/test/api-router 2>&1 | tail -n 8
cd "E:/repos/AALS" && npx jest orchestrator/test/auth0-jwks.test.js -t "api-router" 2>&1 | tail -n 8
```

Expected: the existing api-router suite still passes (synchronous `authenticate` mocks behave identically under `await`). The new describe prints `Tests: 2 passed`.

If the existing api-router test file name differs, run `npx jest -t "api" 2>&1 | tail -n 8` and confirm no failures.

---

## Task 5: Wire Auth0 mode into the canonical server

**Files:**
- Modify: `orchestrator/server.js`

Current state (verified at plan time): line 14 is `const { createJwtAuthenticator } = require('./jwt-verify');`; lines 65-68 build `authenticate` inline; `function buildDeps(env = process.env) {` starts at line 59; `function start(env = process.env) {` starts at line 137 and ends at line 142; the file's last export line is 146.

- [ ] **Step 1: Add the require**

After the line `const { createJwtAuthenticator } = require('./jwt-verify');`, insert:

```javascript
const { createJwksVerifier, createAuth0Authenticator } = require('./auth0-jwks');
```

- [ ] **Step 2: Replace the inline authenticate construction with a helper, and make buildDeps async**

Replace the whole block from `function buildDeps(env = process.env) {` through these lines:

```javascript
  const authenticate = createJwtAuthenticator({
    secretOrPublicKey: env.JWT_SECRET || 'dev-insecure-secret',
    algorithms: [env.JWT_ALG || 'HS256'],
  }).authenticate;
```

with this text (note: everything after `const authenticate` in the original `buildDeps` body stays exactly as it is; only the head of the function and the authenticate line change):

```javascript
async function buildAuthenticate(env, fetchImpl) {
  if (env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID) {
    const verifier = createJwksVerifier({
      domain: env.AUTH0_DOMAIN,
      clientId: env.AUTH0_CLIENT_ID,
      fetchImpl,
    });
    await verifier.load();
    return createAuth0Authenticator(verifier).authenticate;
  }
  return createJwtAuthenticator({
    secretOrPublicKey: env.JWT_SECRET || 'dev-insecure-secret',
    algorithms: [env.JWT_ALG || 'HS256'],
  }).authenticate;
}

async function buildDeps(env = process.env, { fetchImpl } = {}) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const tenantStore = createTenantStore(
    env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json')
  );

  const authenticate = await buildAuthenticate(env, fetchImpl);
```

Everything from `  let stripeAdapter = null;` down to `  return { apiRouter, webhookHandler, tenantStore };` is unchanged.

Behavior notes:
- `fetchImpl` undefined falls back to `globalThis.fetch` through the default parameter in `createJwksVerifier`.
- If `AUTH0_DOMAIN` is set without `AUTH0_CLIENT_ID` (or the reverse), the HS256 dev path is used. This is deliberate for this plan; s2 owns the fail-closed production check for missing config.

- [ ] **Step 3: Make start async and fail loudly on startup errors**

Replace:

```javascript
function start(env = process.env) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(buildDeps(env));
  server.listen(port, () => console.log('[AAL] api listening on :' + port));
  return server;
}

if (require.main === module) start();
```

with:

```javascript
async function start(env = process.env) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(await buildDeps(env));
  server.listen(port, () => console.log('[AAL] api listening on :' + port));
  return server;
}

if (require.main === module) {
  start().catch(err => {
    console.error('[AAL] startup failed: ' + err.message);
    process.exit(1);
  });
}
```

Leave `module.exports = { dispatch, buildDeps, createServer, start };` unchanged.

- [ ] **Step 4: Run the wiring tests and the existing dispatch suite**

```bash
cd "E:/repos/AALS" && npx jest orchestrator/test/auth0-jwks.test.js -t "buildDeps Auth0 wiring" 2>&1 | tail -n 10
cd "E:/repos/AALS" && npx jest orchestrator/test/server-dispatch.test.js 2>&1 | tail -n 6
```

Expected:
- First command: `Tests: 2 passed, 2 total` (plus skipped count from the filter).
- Second command: `server-dispatch.test.js` passes unchanged (it imports only `dispatch`).

If the first command fails on the positive assertion (`allowed.status` is `401`), the api-router `bearer()` helper is not reading `headers.authorization` in lowercase. Inspect `bearer` in `orchestrator/api-router.js` and adapt the test header key (not the verifier) to match, then re-run.

---

## Task 6: Full verification

**Files:** none modified.

- [ ] **Step 1: Run the full Jest suite**

```bash
cd "E:/repos/AALS" && npm test 2>&1 | tail -n 8
```

Expected: `Test Suites:` with no failures and `Tests:` equal to the Task 1 baseline count plus 15 (the new file has 15 tests: 9 + 2 + 2 + 2). If the count is lower or any suite fails, read the failure output before changing anything.

- [ ] **Step 2: Smoke-test the HS256 dev path boots and rejects unauthenticated requests**

Run in one shell (Git Bash). Use a free port:

```bash
cd "E:/repos/AALS" && (PORT=18081 JWT_SECRET=dev-smoke AAL_RUNS_DIR="$(mktemp -d)" node orchestrator/server.js > "${TMPDIR:-/tmp}/aal-smoke.log" 2>&1 &) && sleep 2 && curl -s -o /dev/null -w "%{http_code}\n" http://localhost:18081/wallet; pkill -f "orchestrator/server.js" ; cat "${TMPDIR:-/tmp}/aal-smoke.log"
```

Expected: the first output line is `401`, and the log contains `[AAL] api listening on :18081`. If `pkill` is unavailable, find the PID with `tasklist` and stop it with `taskkill /PID <pid> /F`. Do not leave the server running.

- [ ] **Step 3: Smoke-test the Auth0 startup failure path**

```bash
cd "E:/repos/AALS" && AUTH0_DOMAIN=invalid.example.invalid AUTH0_CLIENT_ID=x AAL_RUNS_DIR="$(mktemp -d)" PORT=18082 timeout 20 node orchestrator/server.js; echo "exit=$?"
```

Expected: the process prints `[AAL] startup failed: ` followed by a fetch or DNS error, and `exit=1`. It must not print `api listening`. This confirms the JWKS load is awaited before listen (fail closed). If the sandbox blocks DNS and the process hangs, the `timeout 20` kills it; then the expected exit code is `124` and the test still passes only if `api listening` is absent. Report whichever exit code occurred.

---

## Task 7: Commit

**Files:** the five files listed in "Files touched" (only the three create/modify entries; do not stage anything else).

- [ ] **Step 1: Confirm the branch is not main**

```bash
cd "E:/repos/AALS" && git rev-parse --abbrev-ref HEAD
```

Expected: a branch name other than `main`. If it prints `main`, create a feature branch first (`git switch -c feat/s1-jwks-auth`) before committing.

- [ ] **Step 2: Stage and commit**

```bash
cd "E:/repos/AALS" && git add orchestrator/auth0-jwks.js orchestrator/test/auth0-jwks.test.js orchestrator/api-router.js orchestrator/server.js && git status --short
```

Expected `git status --short` output lists exactly those four paths as staged (`A` for the two new files, `M` for the two modified files) and nothing else from this plan.

```bash
cd "E:/repos/AALS" && git commit -m "$(cat <<'EOF'
feat(auth): Auth0 JWKS/RS256 verifier with kid cache and rate-limited refresh

Port loadJwks/makeVerifyFn from server/index.js into orchestrator/auth0-jwks.js.
Keys cached by kid; unknown kid refreshes JWKS at most once per 60s with
single-flight. Canonical server uses the verifier when AUTH0_DOMAIN and
AUTH0_CLIENT_ID are set, else keeps the HS256 dev path. buildDeps is async so
the JWKS load fails startup closed. api-router awaits authenticate.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
EOF
)"
```

Expected: a commit hash line like `[feat/... abc1234] feat(auth): ...` with 4 files changed.

---

## Expected outcome summary

| Check | Expected |
|-------|----------|
| `orchestrator/test/auth0-jwks.test.js` | 15 tests pass, no network access (all JWKS fetches injected) |
| Full `npm test` | green; count = baseline + 15 |
| `node orchestrator/server.js` with no AUTH0 vars | listens; unauthenticated `/wallet` returns 401 |
| `node orchestrator/server.js` with AUTH0 vars and an unreachable JWKS host | exits 1 with `[AAL] startup failed:`; never listens |
| `orchestrator/auth.js`, `server/index.js`, `server/auth.js` | unchanged |

## Rollback

`git revert <commit>` restores the prior `buildDeps` (sync) and the sync api-router call. No data migration is involved.
