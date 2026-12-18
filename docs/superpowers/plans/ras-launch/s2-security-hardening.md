# S2 Security Hardening Implementation Plan

> OVERRIDE (wave 3, owner + stitch):
> 1. SKIP Task 3 entirely. Auth0 RS256 verification already shipped in `orchestrator/auth0-jwks.js` (plan S1b, committed). Do NOT create `orchestrator/security/auth0-verifier.js`. Instead extend `auth0-jwks.js` minimally to enforce audience (AUTH0_AUDIENCE) and issuer (https://AUTH0_DOMAIN/) if it does not already, with tests. Keep the async authenticate (`await authenticate(...)`) change from Task 1.
> 2. `buildDeps` in `orchestrator/server.js` is ASYNC and takes `(env, { fetchImpl, adapters })`; `server.js` already has auth routes, alerts, adapter factory, run wiring and `/releases/*` routing. Task 7 must adapt to the current file, not the plan's sketch. Do not remove those.
> 3. CORS allow-list origins: `https://greensidegaming.org`, `https://api.greensidegaming.org`, plus the Electron app origin used by app/ (check app/electron/security.js). Env override `AAL_CORS_ORIGINS`.
> 4. Production runs behind a Cloudflare Tunnel: rate-limit client IP must come from `CF-Connecting-IP` when `AAL_TRUST_PROXY=cloudflare`, else the socket address. Never trust `X-Forwarded-For` blindly.
> 5. `/runs` tenant scoping: D5 (runs repository) runs later in this lane and rewires reads; here scope via the existing tenant-scope helpers only.
> 6. Keep margin default 1.15; money module is `orchestrator/money-math.js`.

> **For agentic workers:** Execute task by task. Steps use checkbox (`- [ ]`) syntax. Every task is TDD: write the failing test, run it and see it fail, implement, run it and see it pass, commit. Run all commands from `E:\repos\AALS` (Git Bash or pwsh; commands below are written to work in both). ASCII only in every file you write (a pre-commit hook and a global write guard block em-dashes, smart quotes, unicode).

**Goal:** Make the canonical backend `orchestrator/server.js` safe to take real money on greensidegaming.org: fail-closed JWT config, correct Auth0 RS256 verification (audience, issuer, kid refresh), CORS allow-list, body size limit, rate limits on auth routes, generic error bodies, tenant-scoped run routes, validated and idempotent wallet top-up, security response headers.

**Architecture:** All new logic lives in a new `orchestrator/security/` directory as small pure modules (config, auth0 verifier, rate limiter, http guards, top-up parser, http error). `orchestrator/server.js` composes them: `buildDeps(env, security)` picks the verifier, `createServer(deps, security)` applies rate limit, body cap, CORS, and headers around the existing pure `dispatch()`. `api-router.js`, `services.js`, and `stripe-webhook-endpoint.js` get narrow edits (typed errors, runId validation, top-up parse). No new npm dependencies (uses Node >=20 `fetch`, `crypto`, `jsonwebtoken` already installed).

**Tech Stack:** Node 20, built-in `http`, `jsonwebtoken`, Jest 29 (`npx jest <path>`).

**Branch:** work on `feat/ouroboros-console` or a child branch of it. Never commit to `main`.

---

## Seam contracts

### Inputs this plan needs (from S1 "Server consolidation", must be merged first)

- `orchestrator/server.js` is the only server; `server/index.js` is deleted.
- S1 has ported into `orchestrator/` (exact file names are S1's choice): the Auth0 code-exchange / refresh calls (`exchangeCode`, `refreshAccessToken`, originally `server/auth.js`), the `/auth/callback` and `/auth/refresh` routes, `/health`, and static `/web` serving, all reachable through `dispatch()` (so they pass through the HTTP wrapper this plan hardens).
- S1 may have ported a JWKS loader (`loadJwks`, `jwksKeys`, `makeVerifyFn` from the old server). This plan REPLACES that verifier with `orchestrator/security/auth0-verifier.js`. Task 7 step 2 tells you how to find and delete it.
- S1's `dispatch()` may return `{ status, body, headers }` where `headers` is an optional map (for static files, `Content-Type: text/html`, and a string or Buffer `body`). Task 7 supports that shape. If S1 did not do this, nothing breaks.

### Outputs this plan provides (consumed by S3, S4, S5, S6)

- `orchestrator/security/config.js` exports `resolveSecurityConfig(env)`; env vars (document in S4 `render.yaml`): `NODE_ENV`, `JWT_SECRET`, `JWT_ALG`, `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `AAL_ALLOWED_ORIGINS`, `AAL_MAX_BODY_BYTES`, `AAL_MAX_TOPUP_USD`, `AAL_GLOBAL_RATE_PER_MIN`, `AAL_TRUST_PROXY` (`cloudflare` | `xff` | unset).
- Startup throws in production if `JWT_SECRET` is missing/short (HS mode) or `AUTH0_AUDIENCE` is missing (Auth0 mode). S4 must set these before first deploy.
- S4 (deploy) must: set `NODE_ENV=production`, set `AAL_TRUST_PROXY=cloudflare` and restrict origin ingress to Cloudflare IPs (otherwise `CF-Connecting-IP` is spoofable and rate limits are bypassable).
- S5 (web client) contract: `POST /wallet/topup` body is now `{ amountUsd, idempotencyKey }`. `idempotencyKey` is a client-generated string, 16-64 chars of `[A-Za-z0-9_-]`, generated once per user "pay" action and REUSED on retry of the same action. Error bodies are `{ error: '<message>' }` for 4xx and `{ error: 'internal' }` for 5xx. 429 responses carry `Retry-After`. Task 8 updates `app/src/api/backendClient.js` to send a key.
- S6 (Electron) contract: the packaged renderer loads `file://`, which sends `Origin: null`. The default allow-list includes the literal `null` for that reason. If S6 switches to a custom protocol (for example `app://greenside`), set `AAL_ALLOWED_ORIGINS` accordingly and drop `null`.
- S3 (Neon) contract: this plan does not touch money math or storage. `services.js` keeps calling `balanceOf(runsDir, tenantContext)`; S3 swaps internals. The top-up idempotency key passed to Stripe has the shape `topup:<tenantId>:<cents>:<clientKey>`.
- Tenant ids from Auth0 are now `u-<slug>-<10 hex of sha256(sub)>` (collision-proof). Any existing dev data under old ids is not migrated (pre-launch).

### Non-goals

Per-run cap policy, wallet debit logic, Stripe product config, CSP for the static web UI (S5 owns the HTML CSP), refresh-token rotation policy (Auth0 tenant setting), distributed rate limiting (single instance in-memory is correct for launch; note in S4 that scaling beyond one instance needs a shared store).

---

## Files touched (exact)

Create:
- `orchestrator/security/http-error.js`
- `orchestrator/security/config.js`
- `orchestrator/security/auth0-verifier.js`
- `orchestrator/security/rate-limit.js`
- `orchestrator/security/http-guards.js`
- `orchestrator/security/topup-parse.js`
- `orchestrator/test/security-errors.test.js`
- `orchestrator/test/security-config.test.js`
- `orchestrator/test/auth0-verifier.test.js`
- `orchestrator/test/security-http-guards.test.js`
- `orchestrator/test/security-topup.test.js`
- `orchestrator/test/security-tenant-runs.test.js`
- `orchestrator/test/server-hardening.test.js`

Modify:
- `orchestrator/api-router.js`
- `orchestrator/stripe-webhook-endpoint.js`
- `orchestrator/services.js`
- `orchestrator/server.js`
- `orchestrator/test/services.test.js` (one test updated for `idempotencyKey`)
- `app/src/api/backendClient.js`
- `.env.example`

---

## Task 0: Baseline

- [ ] **Step 1: Branch and baseline test run**

```bash
git status --short
git checkout -b feat/s2-security-hardening
npx jest orchestrator/test --silent 2>&1 | tail -15
```

Expected: a `Tests:` summary line. Record the number of failing tests (ideally 0). If some tests already fail, note their names; "green" in later tasks means "no new failures versus this baseline".

---

## Task 1: Typed errors and generic error bodies

**Files:** create `orchestrator/security/http-error.js`, `orchestrator/test/security-errors.test.js`; modify `orchestrator/api-router.js`, `orchestrator/stripe-webhook-endpoint.js`.

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/security-errors.test.js`:

```js
const { HttpError } = require('../security/http-error');
const { createApiRouter } = require('../api-router');
const { createStripeWebhookHandler } = require('../stripe-webhook-endpoint');

function services(over = {}) {
  const base = {
    getWallet: () => ({}), startRun: () => ({}), getRun: () => ({}),
    resumeRun: () => ({}), listRuns: () => ({}), createTopUp: () => ({}),
  };
  return { ...base, ...over };
}
const auth = () => ({ tenantContext: { tenantId: 'tenant-a' } });
const authed = (method, path, body) => ({ method, path, headers: { authorization: 'Bearer x' }, body });

let errSpy;
beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => errSpy.mockRestore());

test('HttpError carries status and is exposable', () => {
  const e = new HttpError(400, 'bad amount');
  expect(e.status).toBe(400);
  expect(e.expose).toBe(true);
  expect(e.message).toBe('bad amount');
});

test('router returns the message of an HttpError with its status', async () => {
  const handle = createApiRouter({
    authenticate: auth,
    services: services({ createTopUp: () => { throw new HttpError(400, 'amountUsd is required'); } }),
  });
  const out = await handle(authed('POST', '/wallet/topup', {}));
  expect(out).toEqual({ status: 400, body: { error: 'amountUsd is required' } });
});

test('router hides the message of an unexpected error', async () => {
  const handle = createApiRouter({
    authenticate: auth,
    services: services({ getWallet: () => { throw new Error('ENOENT C:\\secret\\path\\ledger.json'); } }),
  });
  const out = await handle(authed('GET', '/wallet'));
  expect(out).toEqual({ status: 500, body: { error: 'internal' } });
  expect(JSON.stringify(out)).not.toMatch(/secret|ENOENT/);
  expect(errSpy).toHaveBeenCalled();
});

test('webhook bad signature and processing failure return generic bodies', async () => {
  const bad = createStripeWebhookHandler({
    adapter: { verifyWebhook: () => { throw new Error('No signatures found matching expected whsec_abc'); } },
    baseRunsDir: 'x', resolveTenant: () => null, wallet: { creditWallet: () => {} }, setTier: () => {},
  });
  const r1 = await bad('{}', 'sig');
  expect(r1).toEqual({ status: 400, body: { error: 'invalid signature' } });

  const boom = createStripeWebhookHandler({
    adapter: { verifyWebhook: () => ({ id: 'evt_1', type: 'payment_intent.succeeded', data: { object: {} } }) },
    baseRunsDir: 'x',
    resolveTenant: () => { throw new Error('db password=hunter2'); },
    wallet: { creditWallet: () => {} }, setTier: () => {},
  });
  const r2 = await boom('{}', 'sig');
  expect(r2.status).toBe(500);
  expect(r2.body).toEqual({ error: 'processing failed' });
  expect(JSON.stringify(r2)).not.toMatch(/hunter2/);
});
```

- [ ] **Step 2: Run, see failure**

```bash
npx jest orchestrator/test/security-errors.test.js
```

Expected: FAIL, `Cannot find module '../security/http-error'`.

- [ ] **Step 3: Implement**

Create `orchestrator/security/http-error.js`:

```js
'use strict';

// An error whose message is safe to show the client. Anything that is NOT an
// HttpError is treated as internal: logged server-side, never echoed.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.expose = true;
  }
}

module.exports = { HttpError };
```

In `orchestrator/api-router.js` replace the final catch block (currently `return { status: 500, body: { error: 'internal', detail: err.message } };`) with:

```js
    } catch (err) {
      if (err && err.expose === true && Number.isInteger(err.status)) {
        return { status: err.status, body: { error: err.message } };
      }
      console.error('[AAL] route error:', err);
      return { status: 500, body: { error: 'internal' } };
    }
```

Also change the authenticate call (line `const result = authenticate(bearer(headers));`) to `const result = await authenticate(bearer(headers));` so async verifiers work (Task 3). A sync verifier is unaffected.

In `orchestrator/stripe-webhook-endpoint.js` replace the two catch returns:

```js
    } catch (err) {
      return { status: 400, body: { error: 'invalid signature' } };
    }
```

```js
    } catch (err) {
      console.error('[AAL] webhook processing failed:', err);
      return { status: 500, body: { error: 'processing failed' } };
    }
```

- [ ] **Step 4: Run, see pass, plus neighbours**

```bash
npx jest orchestrator/test/security-errors.test.js orchestrator/test/api-router.test.js orchestrator/test/stripe-webhook-endpoint.test.js
```

Expected: all PASS. If an old test asserted `detail`, update that assertion to the generic body.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/security/http-error.js orchestrator/api-router.js orchestrator/stripe-webhook-endpoint.js orchestrator/test/security-errors.test.js
git commit -m "fix(security): typed HttpError, generic 500/webhook error bodies

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Fail-closed security config

**Files:** create `orchestrator/security/config.js`, `orchestrator/test/security-config.test.js`.

- [ ] **Step 1: Write the failing test**

```js
const { resolveSecurityConfig } = require('../security/config');

const SECRET32 = 's'.repeat(32);

test('dev (no NODE_ENV) falls back to a dev secret and localhost origins', () => {
  const c = resolveSecurityConfig({});
  expect(c.isProd).toBe(false);
  expect(c.jwt.mode).toBe('hs256');
  expect(c.jwt.secret).toBe('dev-insecure-secret');
  expect(c.allowedOrigins).toContain('http://localhost:5173');
});

test('production without JWT_SECRET or Auth0 throws', () => {
  expect(() => resolveSecurityConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
});

test('production rejects a short or default HS secret', () => {
  expect(() => resolveSecurityConfig({ NODE_ENV: 'production', JWT_SECRET: 'dev-insecure-secret' })).toThrow(/at least 32/);
  expect(() => resolveSecurityConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow(/at least 32/);
});

test('production accepts a 32+ char secret', () => {
  const c = resolveSecurityConfig({ NODE_ENV: 'production', JWT_SECRET: SECRET32 });
  expect(c.jwt).toMatchObject({ mode: 'hs256', alg: 'HS256' });
  expect(c.allowedOrigins).toEqual(['https://greensidegaming.org', 'https://www.greensidegaming.org', 'null']);
});

test('AUTH0_DOMAIN requires AUTH0_AUDIENCE in every environment', () => {
  expect(() => resolveSecurityConfig({ AUTH0_DOMAIN: 'x.auth0.com' })).toThrow(/AUTH0_AUDIENCE/);
  const c = resolveSecurityConfig({ NODE_ENV: 'production', AUTH0_DOMAIN: 'x.auth0.com', AUTH0_AUDIENCE: 'https://api.greensidegaming.org' });
  expect(c.jwt).toEqual({ mode: 'auth0', domain: 'x.auth0.com', audience: 'https://api.greensidegaming.org' });
});

test('AAL_ALLOWED_ORIGINS overrides the list and may not contain *', () => {
  const c = resolveSecurityConfig({ AAL_ALLOWED_ORIGINS: 'https://a.example, app://greenside' });
  expect(c.allowedOrigins).toEqual(['https://a.example', 'app://greenside']);
  expect(() => resolveSecurityConfig({ AAL_ALLOWED_ORIGINS: '*' })).toThrow(/wildcard/);
});

test('limits have sane defaults and env overrides', () => {
  const d = resolveSecurityConfig({});
  expect(d.maxBodyBytes).toBe(1048576);
  expect(d.maxTopUpUsd).toBe(500);
  expect(d.rateLimits['/auth/callback']).toEqual({ limit: 10, windowMs: 60000 });
  expect(d.rateLimits['/auth/refresh']).toEqual({ limit: 30, windowMs: 60000 });
  expect(d.globalRatePerMin).toBe(300);
  const o = resolveSecurityConfig({ AAL_MAX_BODY_BYTES: '2048', AAL_MAX_TOPUP_USD: '100', AAL_GLOBAL_RATE_PER_MIN: '5', AAL_TRUST_PROXY: 'cloudflare' });
  expect(o).toMatchObject({ maxBodyBytes: 2048, maxTopUpUsd: 100, globalRatePerMin: 5, trustProxy: 'cloudflare' });
});

test('invalid AAL_TRUST_PROXY throws', () => {
  expect(() => resolveSecurityConfig({ AAL_TRUST_PROXY: 'maybe' })).toThrow(/AAL_TRUST_PROXY/);
});
```

- [ ] **Step 2: Run, see failure** (`npx jest orchestrator/test/security-config.test.js`; expect module-not-found).

- [ ] **Step 3: Implement** `orchestrator/security/config.js`:

```js
'use strict';

const PROD_ORIGINS = ['https://greensidegaming.org', 'https://www.greensidegaming.org', 'null'];
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:8080', 'http://localhost:3000'];
const DEV_SECRET = 'dev-insecure-secret';

function posInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function resolveSecurityConfig(env = process.env) {
  const isProd = env.NODE_ENV === 'production';

  let jwt;
  if (env.AUTH0_DOMAIN) {
    if (!env.AUTH0_AUDIENCE) {
      throw new Error('AUTH0_AUDIENCE is required when AUTH0_DOMAIN is set (the API identifier, not the client id)');
    }
    jwt = { mode: 'auth0', domain: env.AUTH0_DOMAIN, audience: env.AUTH0_AUDIENCE };
  } else {
    const alg = env.JWT_ALG || 'HS256';
    let secret = env.JWT_SECRET;
    if (!secret) {
      if (isProd) throw new Error('JWT_SECRET is required in production (or set AUTH0_DOMAIN + AUTH0_AUDIENCE)');
      secret = DEV_SECRET;
    } else if (isProd && alg.startsWith('HS') && (secret === DEV_SECRET || secret.length < 32)) {
      throw new Error('JWT_SECRET must be at least 32 characters and not the dev default in production');
    }
    jwt = { mode: 'hs256', secret, alg };
  }

  let allowedOrigins;
  if (env.AAL_ALLOWED_ORIGINS) {
    allowedOrigins = env.AAL_ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean);
    if (allowedOrigins.includes('*')) throw new Error('AAL_ALLOWED_ORIGINS may not contain a wildcard');
  } else {
    allowedOrigins = isProd ? PROD_ORIGINS.slice() : PROD_ORIGINS.concat(DEV_ORIGINS);
  }

  const trustProxy = env.AAL_TRUST_PROXY || null;
  if (trustProxy && trustProxy !== 'cloudflare' && trustProxy !== 'xff') {
    throw new Error('AAL_TRUST_PROXY must be "cloudflare", "xff", or unset');
  }

  return {
    isProd,
    jwt,
    allowedOrigins,
    trustProxy,
    maxBodyBytes: posInt(env.AAL_MAX_BODY_BYTES, 1048576),
    maxTopUpUsd: posInt(env.AAL_MAX_TOPUP_USD, 500),
    globalRatePerMin: posInt(env.AAL_GLOBAL_RATE_PER_MIN, 300),
    rateLimits: {
      '/auth/callback': { limit: 10, windowMs: 60000 },
      '/auth/refresh': { limit: 30, windowMs: 60000 },
    },
  };
}

module.exports = { resolveSecurityConfig };
```

Note on the dev origins: in the dev branch the non-prod list is `PROD_ORIGINS` plus dev origins. The Task 2 test for dev asserts `toContain('http://localhost:5173')`; the prod test asserts exact equality with the three prod origins. Both hold.

- [ ] **Step 4: Run, see pass** (`npx jest orchestrator/test/security-config.test.js`, 7 passed).

- [ ] **Step 5: Commit**

```bash
git add orchestrator/security/config.js orchestrator/test/security-config.test.js
git commit -m "feat(security): fail-closed security config resolver

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Auth0 RS256 verifier (audience, issuer, kid refetch)

**Files:** create `orchestrator/security/auth0-verifier.js`, `orchestrator/test/auth0-verifier.test.js`.

Design: JWKS is fetched lazily on first use and again when a token carries an unknown `kid`, but at most once per `minRefetchMs` (default 60s) and concurrent callers share one in-flight fetch. A successful fetch REPLACES the key set (rotated-out keys stop verifying). Accepts only `RS256`, checks `aud === AUTH0_AUDIENCE`, `iss === https://<domain>/`. Tenant id is always derived from `sub` plus a hash (never trust a token-supplied `tenant_id`), which also fixes the collision where `google-oauth2|1` and `google-oauth2-1` slug to the same directory.

- [ ] **Step 1: Write the failing test** `orchestrator/test/auth0-verifier.test.js`:

```js
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { createAuth0Authenticator, tenantIdFromSub } = require('../security/auth0-verifier');
const { createTenantContext } = require('../tenant-scope');

const DOMAIN = 'tenant.us.auth0.com';
const AUD = 'https://api.greensidegaming.org';

function keypair(kid) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    kid,
    privateKey,
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }),
    jwk: { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' },
  };
}

function sign(kp, claims = {}, opts = {}) {
  return jwt.sign({ sub: 'google-oauth2|123', ...claims }, kp.privateKey, {
    algorithm: 'RS256', keyid: kp.kid, issuer: 'https://' + DOMAIN + '/', audience: AUD, expiresIn: '5m', ...opts,
  });
}

function setup(initialKeys) {
  const state = { keys: initialKeys, status: 200 };
  const fetchImpl = jest.fn(async () => ({
    ok: state.status === 200, status: state.status, json: async () => ({ keys: state.keys }),
  }));
  const clock = { t: 0 };
  const a = createAuth0Authenticator({ domain: DOMAIN, audience: AUD, fetchImpl, now: () => clock.t });
  return { state, fetchImpl, clock, a };
}

test('accepts a valid token and derives a safe tenant context', async () => {
  const kp = keypair('k1');
  const { a, fetchImpl } = setup([kp.jwk]);
  const out = await a.authenticate(sign(kp));
  expect(out.tenantContext.tenantId).toBe(tenantIdFromSub('google-oauth2|123'));
  expect(fetchImpl).toHaveBeenCalledWith('https://' + DOMAIN + '/.well-known/jwks.json');
});

test('rejects wrong audience, wrong issuer, expired, and bad signature', async () => {
  const kp = keypair('k1');
  const other = keypair('k1');
  const { a } = setup([kp.jwk]);
  await expect(a.authenticate(sign(kp, {}, { audience: 'someone-else' }))).rejects.toThrow();
  await expect(a.authenticate(sign(kp, {}, { issuer: 'https://evil.example/' }))).rejects.toThrow();
  await expect(a.authenticate(sign(kp, {}, { expiresIn: -60 }))).rejects.toThrow();
  await expect(a.authenticate(sign(other))).rejects.toThrow();
});

test('rejects the alg-confusion attack (HS256 signed with the public key)', async () => {
  const kp = keypair('k1');
  const { a } = setup([kp.jwk]);
  const forged = jwt.sign({ sub: 'x' }, kp.publicPem, {
    algorithm: 'HS256', keyid: 'k1', issuer: 'https://' + DOMAIN + '/', audience: AUD, expiresIn: '5m',
  });
  await expect(a.authenticate(forged)).rejects.toThrow();
});

test('unknown kid triggers one refetch that picks up a rotated key', async () => {
  const k1 = keypair('k1');
  const k2 = keypair('k2');
  const { a, state, fetchImpl, clock } = setup([k1.jwk]);
  await a.authenticate(sign(k1));
  expect(fetchImpl).toHaveBeenCalledTimes(1);

  state.keys = [k2.jwk];
  clock.t = 61000;
  await a.authenticate(sign(k2));
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  await expect(a.authenticate(sign(k1))).rejects.toThrow(/unknown signing key/);
});

test('unknown kid refetch is rate limited', async () => {
  const k1 = keypair('k1');
  const ghost = keypair('ghost');
  const { a, fetchImpl, clock } = setup([k1.jwk]);
  await a.authenticate(sign(k1));
  clock.t = 1000;
  await expect(a.authenticate(sign(ghost))).rejects.toThrow(/unknown signing key/);
  await expect(a.authenticate(sign(ghost))).rejects.toThrow(/unknown signing key/);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test('concurrent cold-cache requests share one JWKS fetch', async () => {
  const k1 = keypair('k1');
  const { a, fetchImpl } = setup([k1.jwk]);
  await Promise.all([a.authenticate(sign(k1)), a.authenticate(sign(k1)), a.authenticate(sign(k1))]);
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

test('a failing JWKS fetch fails closed', async () => {
  const k1 = keypair('k1');
  const { a, state } = setup([k1.jwk]);
  state.status = 500;
  await expect(a.authenticate(sign(k1))).rejects.toThrow(/JWKS fetch failed/);
});

test('tenant ids never collide for different subs and are filesystem-safe', () => {
  const a = tenantIdFromSub('google-oauth2|1');
  const b = tenantIdFromSub('google-oauth2-1');
  const c = tenantIdFromSub('Google-OAuth2|1');
  expect(new Set([a, b, c]).size).toBe(3);
  for (const id of [a, b, c, tenantIdFromSub('|||')]) {
    expect(() => createTenantContext(id)).not.toThrow();
  }
});

test('a token with no sub is rejected', async () => {
  const kp = keypair('k1');
  const { a } = setup([kp.jwk]);
  const t = jwt.sign({}, kp.privateKey, {
    algorithm: 'RS256', keyid: 'k1', issuer: 'https://' + DOMAIN + '/', audience: AUD, expiresIn: '5m',
  });
  await expect(a.authenticate(t)).rejects.toThrow(/sub/);
});
```

- [ ] **Step 2: Run, see failure** (`npx jest orchestrator/test/auth0-verifier.test.js`; module not found).

- [ ] **Step 3: Implement** `orchestrator/security/auth0-verifier.js`:

```js
'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { createTokenAuthenticator } = require('../auth');

// Auth0 `sub` values ("google-oauth2|123") are not filesystem-safe and the naive
// slug collides ("a|1" vs "a-1"). Slug for readability, hash for uniqueness.
function tenantIdFromSub(sub) {
  const slug = String(sub).replace(/[^a-z0-9_-]/gi, '-').replace(/^-+/, '').toLowerCase().slice(0, 40);
  const hash = crypto.createHash('sha256').update(String(sub)).digest('hex').slice(0, 10);
  return 'u-' + slug + '-' + hash;
}

function createAuth0Authenticator({
  domain,
  audience,
  fetchImpl = (...args) => fetch(...args),
  now = Date.now,
  minRefetchMs = 60000,
} = {}) {
  if (!domain) throw new Error('domain is required');
  if (!audience) throw new Error('audience is required');
  const issuer = 'https://' + domain + '/';

  let keys = new Map();
  let lastFetchAt = -Infinity;
  let inflight = null;

  function refresh() {
    if (inflight) return inflight;
    if (now() - lastFetchAt < minRefetchMs) return Promise.resolve();
    lastFetchAt = now();
    inflight = (async () => {
      const res = await fetchImpl(issuer + '.well-known/jwks.json');
      if (!res.ok) throw new Error('JWKS fetch failed: ' + res.status);
      const body = await res.json();
      const next = new Map();
      for (const jwk of body.keys || []) {
        if (jwk.kid && jwk.kty === 'RSA' && (!jwk.use || jwk.use === 'sig')) {
          next.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
        }
      }
      keys = next;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  async function verify(token) {
    const decoded = jwt.decode(token, { complete: true });
    if (!decoded || !decoded.header || typeof decoded.header.kid !== 'string') {
      throw new Error('malformed token');
    }
    const kid = decoded.header.kid;
    let key = keys.get(kid);
    if (!key) {
      await refresh();
      key = keys.get(kid);
    }
    if (!key) throw new Error('unknown signing key');

    const claims = jwt.verify(token, key, {
      algorithms: ['RS256'],
      audience,
      issuer,
      clockTolerance: 5,
    });
    if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
      throw new Error('token has no sub');
    }
    return { ...claims, tenant_id: tenantIdFromSub(claims.sub) };
  }

  async function authenticate(token) {
    if (typeof token !== 'string' || token.length === 0) throw new Error('token is required');
    const claims = await verify(token);
    return createTokenAuthenticator(() => claims).authenticate(token);
  }

  return { authenticate, verify };
}

module.exports = { createAuth0Authenticator, tenantIdFromSub };
```

- [ ] **Step 4: Run, see pass** (`npx jest orchestrator/test/auth0-verifier.test.js`, 9 passed). If the alg-confusion test throws at `jwt.sign` time (newer jsonwebtoken refusing a PEM as an HMAC secret), replace `kp.publicPem` with `Buffer.from(kp.publicPem)`; the rejection assertion is still the point.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/security/auth0-verifier.js orchestrator/test/auth0-verifier.test.js
git commit -m "feat(security): Auth0 RS256 verifier with aud/iss checks and rate-limited JWKS refetch

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Rate limiter and HTTP guards

**Files:** create `orchestrator/security/rate-limit.js`, `orchestrator/security/http-guards.js`, `orchestrator/test/security-http-guards.test.js`.

- [ ] **Step 1: Write the failing test**

```js
const { EventEmitter } = require('events');
const { createRateLimiter } = require('../security/rate-limit');
const { corsHeaders, securityHeaders, clientIp, readBodyLimited } = require('../security/http-guards');

test('rate limiter allows up to the limit then blocks with retryAfter', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  expect(rl.check('ip').allowed).toBe(true);
  expect(rl.check('ip').allowed).toBe(true);
  const third = rl.check('ip');
  expect(third.allowed).toBe(false);
  expect(third.retryAfterSec).toBe(1);
  expect(rl.check('other').allowed).toBe(true);
  t = 1000;
  expect(rl.check('ip').allowed).toBe(true);
});

test('rate limiter prunes expired entries when the map grows', () => {
  let t = 0;
  const rl = createRateLimiter({ limit: 1, windowMs: 10, now: () => t, maxKeys: 3 });
  rl.check('a'); rl.check('b'); rl.check('c');
  t = 100;
  rl.check('d');
  expect(rl.size()).toBe(1);
});

test('cors echoes only allow-listed origins', () => {
  const allowed = ['https://greensidegaming.org', 'null'];
  expect(corsHeaders('https://greensidegaming.org', allowed)['Access-Control-Allow-Origin']).toBe('https://greensidegaming.org');
  expect(corsHeaders('null', allowed)['Access-Control-Allow-Origin']).toBe('null');
  const evil = corsHeaders('https://evil.example', allowed);
  expect(evil['Access-Control-Allow-Origin']).toBeUndefined();
  expect(evil.Vary).toBe('Origin');
  expect(corsHeaders(undefined, allowed)['Access-Control-Allow-Origin']).toBeUndefined();
});

test('security headers: json gets CSP and no-store, prod adds HSTS', () => {
  const dev = securityHeaders({ isProd: false, contentType: 'application/json' });
  expect(dev['X-Content-Type-Options']).toBe('nosniff');
  expect(dev['X-Frame-Options']).toBe('DENY');
  expect(dev['Content-Security-Policy']).toMatch(/default-src 'none'/);
  expect(dev['Cache-Control']).toBe('no-store');
  expect(dev['Strict-Transport-Security']).toBeUndefined();
  const prod = securityHeaders({ isProd: true, contentType: 'application/json' });
  expect(prod['Strict-Transport-Security']).toMatch(/max-age=31536000/);
  const html = securityHeaders({ isProd: true, contentType: 'text/html' });
  expect(html['Content-Security-Policy']).toBeUndefined();
  expect(html['Cache-Control']).toBeUndefined();
});

test('clientIp honours trustProxy modes and ignores spoofable headers otherwise', () => {
  const req = (headers) => ({ headers, socket: { remoteAddress: '10.0.0.9' } });
  expect(clientIp(req({ 'cf-connecting-ip': '1.2.3.4' }), null)).toBe('10.0.0.9');
  expect(clientIp(req({ 'cf-connecting-ip': '1.2.3.4' }), 'cloudflare')).toBe('1.2.3.4');
  expect(clientIp(req({}), 'cloudflare')).toBe('10.0.0.9');
  expect(clientIp(req({ 'x-forwarded-for': '9.9.9.9, 5.6.7.8' }), 'xff')).toBe('5.6.7.8');
});

function fakeReq(chunks, headers = {}) {
  const req = new EventEmitter();
  req.headers = headers;
  req.pause = jest.fn();
  req.off = req.removeListener;
  setImmediate(() => {
    for (const c of chunks) req.emit('data', Buffer.from(c));
    req.emit('end');
  });
  return req;
}

test('readBodyLimited returns the body when under the cap', async () => {
  await expect(readBodyLimited(fakeReq(['{"a":', '1}']), 100)).resolves.toBe('{"a":1}');
});

test('readBodyLimited rejects 413 when streamed bytes exceed the cap', async () => {
  await expect(readBodyLimited(fakeReq(['x'.repeat(60), 'x'.repeat(60)]), 100))
    .rejects.toMatchObject({ status: 413, message: 'request body too large' });
});

test('readBodyLimited rejects early on a declared content-length over the cap', async () => {
  await expect(readBodyLimited(fakeReq([], { 'content-length': '5000' }), 100))
    .rejects.toMatchObject({ status: 413 });
});
```

- [ ] **Step 2: Run, see failure** (modules not found).

- [ ] **Step 3: Implement**

`orchestrator/security/rate-limit.js`:

```js
'use strict';

// Fixed-window in-memory limiter. Single-instance by design (see plan non-goals).
function createRateLimiter({ limit, windowMs, now = Date.now, maxKeys = 10000 } = {}) {
  const hits = new Map();

  function prune(t) {
    for (const [k, e] of hits) if (t >= e.resetAt) hits.delete(k);
  }

  function check(key) {
    const t = now();
    const e = hits.get(key);
    if (!e || t >= e.resetAt) {
      if (hits.size >= maxKeys) prune(t);
      hits.set(key, { count: 1, resetAt: t + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    e.count += 1;
    if (e.count > limit) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((e.resetAt - t) / 1000)) };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  return { check, size: () => hits.size };
}

module.exports = { createRateLimiter };
```

`orchestrator/security/http-guards.js`:

```js
'use strict';

const { HttpError } = require('./http-error');

const CORS_BASE = {
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Stripe-Signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '600',
};

function corsHeaders(origin, allowedOrigins) {
  if (origin && allowedOrigins.includes(origin)) {
    return { ...CORS_BASE, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return { Vary: 'Origin' };
}

function securityHeaders({ isProd = false, contentType = 'application/json' } = {}) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  };
  if (isProd) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (String(contentType).startsWith('application/json')) {
    h['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'";
    h['Cache-Control'] = 'no-store';
  }
  return h;
}

// CF-Connecting-IP / X-Forwarded-For are client-controlled unless the origin is
// only reachable through the proxy, so they are honoured ONLY when configured.
function clientIp(req, trustProxy) {
  const h = req.headers || {};
  if (trustProxy === 'cloudflare' && h['cf-connecting-ip']) return String(h['cf-connecting-ip']);
  if (trustProxy === 'xff' && h['x-forwarded-for']) {
    const parts = String(h['x-forwarded-for']).split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function readBodyLimited(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const declared = Number((req.headers || {})['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.pause();
      return reject(new HttpError(413, 'request body too large'));
    }
    const chunks = [];
    let total = 0;
    let done = false;
    function onData(c) {
      if (done) return;
      total += c.length;
      if (total > maxBytes) {
        done = true;
        req.off('data', onData);
        req.pause();
        return reject(new HttpError(413, 'request body too large'));
      }
      chunks.push(c);
    }
    req.on('data', onData);
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks).toString('utf8')); } });
    req.on('error', err => { if (!done) { done = true; reject(err); } });
  });
}

module.exports = { corsHeaders, securityHeaders, clientIp, readBodyLimited };
```

- [ ] **Step 4: Run, see pass** (`npx jest orchestrator/test/security-http-guards.test.js`, 9 passed).

- [ ] **Step 5: Commit**

```bash
git add orchestrator/security/rate-limit.js orchestrator/security/http-guards.js orchestrator/test/security-http-guards.test.js
git commit -m "feat(security): rate limiter, CORS allow-list, security headers, bounded body reader

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Top-up validation, cap, and client idempotency key

**Files:** create `orchestrator/security/topup-parse.js`, `orchestrator/test/security-topup.test.js`; modify `orchestrator/services.js`, `orchestrator/test/services.test.js`.

Rules: `amountUsd` must be a number or string matching `^\d{1,6}(\.\d{1,2})?$` (so `Infinity`, `NaN`, `1e21`, negatives, 3-decimal amounts are rejected); converted to integer cents by string arithmetic (no float rounding); `min <= cents <= max`; `idempotencyKey` required, `^[A-Za-z0-9_-]{16,64}$`.

- [ ] **Step 1: Write the failing test** `orchestrator/test/security-topup.test.js`:

```js
const { parseTopUp } = require('../security/topup-parse');
const { createServices } = require('../services');
const { createTenantContext } = require('../tenant-scope');

const KEY = 'abcd1234abcd1234';
const lim = { minTopUpUsd: 5, maxTopUpUsd: 500 };
const ok = (amountUsd, extra = {}) => parseTopUp({ amountUsd, idempotencyKey: KEY, ...extra }, lim);

test('parses valid amounts into integer cents', () => {
  expect(ok(10)).toEqual({ amountUsd: 10, cents: 1000, idempotencyKey: KEY });
  expect(ok('19.99').cents).toBe(1999);
  expect(ok(19.99).cents).toBe(1999);
  expect(ok(5).cents).toBe(500);
  expect(ok(500).cents).toBe(50000);
  expect(ok('0005.5').cents).toBe(550);
});

test.each([
  [Infinity], [-Infinity], [NaN], [1e21], [-10], [0], ['abc'], ['10.999'], [10.001],
  [''], [null], [undefined], [{}], [[10]], ['1e3'], ['10 '], ['1,000'], [true],
])('rejects invalid amount %p', (amt) => {
  expect(() => ok(amt)).toThrow(expect.objectContaining({ status: 400 }));
});

test('enforces min and max', () => {
  expect(() => ok(4.99)).toThrow(/minimum top-up/);
  expect(() => ok(500.01)).toThrow(/maximum top-up/);
});

test('requires a well-formed client idempotency key', () => {
  for (const k of [undefined, '', 'short', 'has spaces in it 1234', 'x'.repeat(65), 12345678901234567]) {
    expect(() => parseTopUp({ amountUsd: 10, idempotencyKey: k }, lim)).toThrow(/idempotencyKey/);
  }
});

test('a non-object body is rejected', () => {
  expect(() => parseTopUp(null, lim)).toThrow(expect.objectContaining({ status: 400 }));
});

test('services.createTopUp passes a client-derived, stable idempotency key to Stripe', () => {
  const calls = [];
  const stripeAdapter = { createTopUp: (a) => { calls.push(a); return { id: 'pi_1' }; } };
  const services = createServices({
    runsDir: 'runs-unused',
    config: { minTopUpUsd: 5, maxTopUpUsd: 500 },
    stripeAdapter,
    tenantStore: { customerIdFor: () => 'cus_1' },
  });
  const tenant = createTenantContext('tenant-a');
  services.createTopUp(tenant, { amountUsd: 12.5, idempotencyKey: KEY });
  services.createTopUp(tenant, { amountUsd: 12.5, idempotencyKey: KEY });
  expect(calls[0].idemKey).toBe('topup:tenant-a:1250:' + KEY);
  expect(calls[1].idemKey).toBe(calls[0].idemKey);
  expect(calls[0].amountUsd).toBe(12.5);
});

test('services.createTopUp rejects Infinity and over-cap before calling Stripe', () => {
  const stripeAdapter = { createTopUp: jest.fn() };
  const services = createServices({
    runsDir: 'runs-unused',
    config: { minTopUpUsd: 5, maxTopUpUsd: 500 },
    stripeAdapter,
    tenantStore: { customerIdFor: () => 'cus_1' },
  });
  const tenant = createTenantContext('tenant-a');
  expect(() => services.createTopUp(tenant, { amountUsd: Infinity, idempotencyKey: KEY })).toThrow();
  expect(() => services.createTopUp(tenant, { amountUsd: 100000, idempotencyKey: KEY })).toThrow();
  expect(stripeAdapter.createTopUp).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run, see failure** (`npx jest orchestrator/test/security-topup.test.js`; module not found).

- [ ] **Step 3: Implement** `orchestrator/security/topup-parse.js`:

```js
'use strict';

const { HttpError } = require('./http-error');

const AMOUNT_RE = /^\d{1,6}(\.\d{1,2})?$/;
const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

function toCentsExact(s) {
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

function parseTopUp(body, { minTopUpUsd, maxTopUpUsd }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'request body must be a JSON object');
  }
  const raw = body.amountUsd;
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    throw new HttpError(400, 'amountUsd is required');
  }
  const s = String(raw);
  if (!AMOUNT_RE.test(s)) {
    throw new HttpError(400, 'amountUsd must be a positive dollar amount with at most 2 decimals');
  }
  const cents = toCentsExact(s);
  const minCents = Math.round(minTopUpUsd * 100);
  const maxCents = Math.round(maxTopUpUsd * 100);
  if (cents < minCents) throw new HttpError(400, 'amountUsd is below the minimum top-up of $' + minTopUpUsd);
  if (cents > maxCents) throw new HttpError(400, 'amountUsd is above the maximum top-up of $' + maxTopUpUsd);

  const key = body.idempotencyKey;
  if (typeof key !== 'string' || !KEY_RE.test(key)) {
    throw new HttpError(400, 'idempotencyKey is required (16-64 chars of A-Z a-z 0-9 _ -)');
  }
  return { amountUsd: cents / 100, cents, idempotencyKey: key };
}

module.exports = { parseTopUp };
```

Note `String(1e21)` is `'1e+21'` and `String(Infinity)` is `'Infinity'`, both fail the regex; `String(10.001)` is `'10.001'` fails; `String(19.99)` is `'19.99'`.

In `orchestrator/services.js`:
1. Add near the top requires: `const { parseTopUp } = require('./security/topup-parse');` and `const { HttpError } = require('./security/http-error');`
2. Inside `createServices`, after `minTopUpUsd`, add: `const maxTopUpUsd = Number.isFinite(config.maxTopUpUsd) ? config.maxTopUpUsd : 500;`
3. Replace the whole `createTopUp` function with:

```js
  function createTopUp(tenantContext, body) {
    const { amountUsd, cents, idempotencyKey } = parseTopUp(body, { minTopUpUsd, maxTopUpUsd });
    if (!stripeAdapter || !tenantStore) {
      throw new HttpError(503, 'top-ups are not available');
    }
    const customerId = tenantStore.customerIdFor
      ? tenantStore.customerIdFor(tenantContext.tenantId)
      : null;
    if (!customerId) {
      throw new HttpError(409, 'no payment customer is linked to this account yet');
    }
    return stripeAdapter.createTopUp({
      customerId,
      amountUsd,
      paymentMethodId: stripeTestPaymentMethod,
      idemKey: 'topup:' + tenantContext.tenantId + ':' + cents + ':' + idempotencyKey,
    });
  }
```

(`idGen` is still used by `startRun`.) Keep the existing comment block above `createTopUp`.

In `orchestrator/test/services.test.js` update the two top-up tests: the min test (`createTopUp(tenant, { amountUsd: 1 })` with `toThrow(/minimum top-up/)`) still passes only if the key check does not run first; it does not, because amount is validated first. The Stripe-call test (`createTopUp(tenant, { amountUsd: 10 })`) must become `createTopUp(tenant, { amountUsd: 10, idempotencyKey: 'abcd1234abcd1234' })`.

- [ ] **Step 4: Run, see pass**

```bash
npx jest orchestrator/test/security-topup.test.js orchestrator/test/services.test.js
```

Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/security/topup-parse.js orchestrator/services.js orchestrator/test/security-topup.test.js orchestrator/test/services.test.js
git commit -m "fix(security): validate top-up amount, add cap, require client idempotency key

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Tenant-scoped /runs and /runs/:id

State today: `services.listRuns/getRun` already read `runsDir/<tenantId>/...` from the verified token (the unscoped route lived in the deleted `server/index.js`). Remaining holes to close and lock with tests: (a) `GET /runs/..%2Ftenant-a%2Frun-1` decodes to a traversal that escapes the caller's directory; (b) `resumeRun` does not check the run exists under the caller's tenant; (c) an end-to-end cross-tenant test through the real router.

- [ ] **Step 1: Write the failing test** `orchestrator/test/security-tenant-runs.test.js`:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServices } = require('../services');
const { createApiRouter } = require('../api-router');
const { createTenantContext } = require('../tenant-scope');
const { writeSnapshot } = require('../snapshot');

const A = createTenantContext('tenant-a');
const B = createTenantContext('tenant-b');

function setup() {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-sec-'));
  writeSnapshot(path.join(runsDir, 'tenant-a'), 'run-1', { state: 'BUILD_RUNNING', reason: null });
  const resumer = jest.fn(async () => {});
  const services = createServices({ runsDir, runExecutor: jest.fn(async () => {}), runResumer: resumer });
  const auth = (token) => {
    if (token === 'a') return { tenantContext: A };
    if (token === 'b') return { tenantContext: B };
    throw new Error('bad');
  };
  const handle = createApiRouter({ authenticate: auth, services });
  const call = (tok, method, p) => handle({ method, path: p, headers: { authorization: 'Bearer ' + tok }, body: {} });
  return { call, resumer, runsDir };
}

test('owner sees its run, other tenant sees none and cannot fetch it', async () => {
  const { call } = setup();
  expect((await call('a', 'GET', '/runs')).body.runs.map(r => r.runId)).toEqual(['run-1']);
  expect((await call('b', 'GET', '/runs')).body.runs).toEqual([]);
  const own = await call('a', 'GET', '/runs/run-1');
  expect(own.status).toBe(200);
  expect(own.body.found).toBe(true);
  const cross = await call('b', 'GET', '/runs/run-1');
  expect(cross.status).toBe(404);
});

test('path traversal in the run id is rejected as not found', async () => {
  const { call } = setup();
  for (const id of ['..%2Ftenant-a%2Frun-1', '..', '%2e%2e%2Ftenant-a%2Frun-1', 'run-1%00', 'a%5Cb']) {
    const out = await call('b', 'GET', '/runs/' + id);
    expect(out.status).toBe(404);
    expect(out.body).toEqual({ error: 'run not found' });
  }
});

test('resume only works for a run that exists under the caller tenant', async () => {
  const { call, resumer } = setup();
  const cross = await call('b', 'POST', '/runs/run-1/resume');
  expect(cross.status).toBe(404);
  expect(resumer).not.toHaveBeenCalled();
  const own = await call('a', 'POST', '/runs/run-1/resume');
  expect(own.status).toBe(200);
  expect(resumer).toHaveBeenCalledTimes(1);
  expect(resumer.mock.calls[0][0].tenantContext.tenantId).toBe('tenant-a');
});

test('unauthenticated requests never reach the run services', async () => {
  const { call } = setup();
  expect((await call('nope', 'GET', '/runs')).status).toBe(401);
  expect((await call('nope', 'GET', '/runs/run-1')).status).toBe(401);
});
```

The snapshot helper: confirm its signature before running with `grep -n "function writeSnapshot" -A6 orchestrator/snapshot.js`. `services.test.js` calls `writeSnapshot(...)` with the tenant dir convention; copy exactly how that test builds its fixture (first lines around its `listRuns and getRun read tenant-scoped snapshots` test) and mirror the argument order in `setup()` above if it differs.

- [ ] **Step 2: Run, see failure**

```bash
npx jest orchestrator/test/security-tenant-runs.test.js
```

Expected: the traversal test and the resume test FAIL (traversal returns 200 or `found:false` 200 instead of 404; resume of another tenant's run returns 200).

- [ ] **Step 3: Implement** in `orchestrator/services.js`.

Add (top of file, after requires):

```js
const SAFE_RUN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
```

Replace `getRun` and `resumeRun`:

```js
  function getRun(tenantContext, runId) {
    if (!SAFE_RUN_ID.test(String(runId))) throw new HttpError(404, 'run not found');
    const dir = path.join(runsDir, tenantContext.tenantId);
    const run = readRunState(dir, runId);
    if (!run) throw new HttpError(404, 'run not found');
    return { ...run, found: true };
  }
```

```js
  function resumeRun(tenantContext, runId) {
    if (typeof runResumer !== 'function') {
      throw new Error('runResumer is required to resume a run');
    }
    if (!SAFE_RUN_ID.test(String(runId)) ||
        !fs.existsSync(path.join(runsDir, tenantContext.tenantId, runId))) {
      throw new HttpError(404, 'run not found');
    }
    Promise.resolve()
      .then(() => runResumer({ runId, newCapUsd: defaultCapUsd, adapters, runsDir, tenantContext }))
      .catch(err => { console.error('[AAL] resume ' + runId + ' failed: ' + err.message); });
    return { runId, resuming: true };
  }
```

Behavior change to check: `getRun` for a missing run now throws 404 instead of returning `{ found:false }`. Update `orchestrator/test/services.test.js` line `expect(services.getRun(tenant, 'missing').found).toBe(false);` to `expect(() => services.getRun(tenant, 'missing')).toThrow(/run not found/);`. Then check consumers of `found:false`:

```bash
grep -rn "found" app/src --include=*.js --include=*.jsx | head
```

If the web/desktop client relies on `found === false`, change that code to treat a 404 error the same way (smallest edit); record any such file in the commit message.

Also validate `startRun` inputs so garbage cannot reach the executor: in `startRun`, before `const runId = idGen();` add:

```js
    if (prompt !== undefined && (typeof prompt !== 'string' || prompt.length > 20000)) {
      throw new HttpError(400, 'prompt must be a string of at most 20000 characters');
    }
```

- [ ] **Step 4: Run, see pass**

```bash
npx jest orchestrator/test/security-tenant-runs.test.js orchestrator/test/services.test.js orchestrator/test/tenant-run-integration.test.js
```

Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/services.js orchestrator/test/security-tenant-runs.test.js orchestrator/test/services.test.js
git commit -m "fix(security): tenant-scope run routes, reject traversal ids, 404 on foreign run

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Wire everything into orchestrator/server.js

**Files:** modify `orchestrator/server.js`; create `orchestrator/test/server-hardening.test.js`.

- [ ] **Step 1: Write the failing integration test** `orchestrator/test/server-hardening.test.js`:

```js
const { createServer, buildDeps } = require('../server');
const { resolveSecurityConfig } = require('../security/config');

function stubDeps(over = {}) {
  return {
    apiRouter: over.apiRouter || (async () => ({ status: 200, body: { ok: true } })),
    webhookHandler: over.webhookHandler || (async () => ({ status: 200, body: { received: true } })),
  };
}

function sec(over = {}) {
  return { ...resolveSecurityConfig({}), ...over };
}

async function boot(deps, security) {
  const server = createServer(deps, security);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  return { base, close: () => new Promise(r => server.close(r)) };
}

let errSpy;
beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => errSpy.mockRestore());

test('responses carry security headers and no wildcard CORS', async () => {
  const s = await boot(stubDeps(), sec({ isProd: true }));
  const res = await fetch(s.base + '/wallet', { headers: { Origin: 'https://greensidegaming.org' } });
  expect(res.headers.get('access-control-allow-origin')).toBe('https://greensidegaming.org');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-frame-options')).toBe('DENY');
  expect(res.headers.get('strict-transport-security')).toMatch(/max-age/);
  expect(res.headers.get('content-security-policy')).toMatch(/default-src 'none'/);
  await s.close();
});

test('a disallowed origin gets no CORS grant', async () => {
  const s = await boot(stubDeps(), sec());
  const res = await fetch(s.base + '/wallet', { headers: { Origin: 'https://evil.example' } });
  expect(res.headers.get('access-control-allow-origin')).toBeNull();
  const pre = await fetch(s.base + '/wallet', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  expect(pre.status).toBe(204);
  expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  await s.close();
});

test('an oversized body gets 413 before dispatch', async () => {
  const apiRouter = jest.fn(async () => ({ status: 200, body: {} }));
  const s = await boot(stubDeps({ apiRouter }), sec({ maxBodyBytes: 100 }));
  const res = await fetch(s.base + '/runs', { method: 'POST', body: JSON.stringify({ p: 'x'.repeat(300) }) });
  expect(res.status).toBe(413);
  expect(apiRouter).not.toHaveBeenCalled();
  await s.close();
});

test('auth routes are rate limited per client with Retry-After', async () => {
  const s = await boot(stubDeps(), sec({ rateLimits: { '/auth/callback': { limit: 2, windowMs: 60000 } } }));
  const hit = () => fetch(s.base + '/auth/callback', { method: 'POST', body: '{}' });
  expect((await hit()).status).toBe(200);
  expect((await hit()).status).toBe(200);
  const third = await hit();
  expect(third.status).toBe(429);
  expect(Number(third.headers.get('retry-after'))).toBeGreaterThan(0);
  expect(await third.json()).toEqual({ error: 'too many requests' });
  await s.close();
});

test('the global limiter applies to other routes but not the Stripe webhook', async () => {
  const s = await boot(stubDeps(), sec({ globalRatePerMin: 2 }));
  const wallet = () => fetch(s.base + '/wallet');
  expect((await wallet()).status).toBe(200);
  expect((await wallet()).status).toBe(200);
  expect((await wallet()).status).toBe(429);
  for (let i = 0; i < 5; i++) {
    expect((await fetch(s.base + '/stripe/webhook', { method: 'POST', body: '{}' })).status).toBe(200);
  }
  await s.close();
});

test('an unhandled dispatch error returns a generic 500', async () => {
  const apiRouter = async () => { throw new Error('postgres://user:pw@host/db exploded'); };
  const s = await boot(stubDeps({ apiRouter }), sec());
  const res = await fetch(s.base + '/wallet');
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: 'internal' });
  await s.close();
});

test('a dispatch result may supply its own headers and a raw body', async () => {
  const apiRouter = async () => ({ status: 200, body: '<html></html>', headers: { 'Content-Type': 'text/html' } });
  const s = await boot(stubDeps({ apiRouter }), sec());
  const res = await fetch(s.base + '/web');
  expect(res.headers.get('content-type')).toBe('text/html');
  expect(res.headers.get('content-security-policy')).toBeNull();
  expect(await res.text()).toBe('<html></html>');
  await s.close();
});

test('buildDeps fails closed in production without a JWT secret', () => {
  expect(() => buildDeps({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
});

test('buildDeps in production with a strong secret authenticates only valid tokens', async () => {
  const jwt = require('jsonwebtoken');
  const secret = 'p'.repeat(40);
  const deps = buildDeps({ NODE_ENV: 'production', JWT_SECRET: secret, AAL_RUNS_DIR: require('os').tmpdir() });
  const good = jwt.sign({ tenant_id: 'tenant-a' }, secret, { algorithm: 'HS256' });
  const bad = jwt.sign({ tenant_id: 'tenant-a' }, 'dev-insecure-secret', { algorithm: 'HS256' });
  const ok = await deps.apiRouter({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer ' + good }, body: {} });
  expect(ok.status).toBe(200);
  const no = await deps.apiRouter({ method: 'GET', path: '/wallet', headers: { authorization: 'Bearer ' + bad }, body: {} });
  expect(no.status).toBe(401);
});
```

- [ ] **Step 2: Run, see failure** (`npx jest orchestrator/test/server-hardening.test.js`; several FAIL on headers/limits/CORS).

- [ ] **Step 3: Implement** in `orchestrator/server.js`.

(a) Imports: add after the existing requires:

```js
const { resolveSecurityConfig } = require('./security/config');
const { createAuth0Authenticator } = require('./security/auth0-verifier');
const { createRateLimiter } = require('./security/rate-limit');
const { corsHeaders, securityHeaders, clientIp, readBodyLimited } = require('./security/http-guards');
```

(b) Delete the `const CORS = {...};` block entirely.

(c) Replace the `authenticate` construction in `buildDeps` and the signature. New head of `buildDeps`:

```js
function buildDeps(env = process.env, security = resolveSecurityConfig(env)) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const tenantStore = createTenantStore(
    env.AAL_TENANT_STORE || path.join(runsDir, 'tenant-store.json')
  );

  const authenticate = security.jwt.mode === 'auth0'
    ? createAuth0Authenticator({ domain: security.jwt.domain, audience: security.jwt.audience }).authenticate
    : createJwtAuthenticator({
        secretOrPublicKey: security.jwt.secret,
        algorithms: [security.jwt.alg],
      }).authenticate;
```

In the `config` object inside `buildDeps` add `maxTopUpUsd: security.maxTopUpUsd,` next to `minTopUpUsd`.

(d) Replace `createServer` and `start` entirely:

```js
const RATE_EXEMPT = new Set(['/stripe/webhook', '/webhooks/stripe', '/health']);

function createServer(deps, security = resolveSecurityConfig({})) {
  const routeLimiters = new Map(
    Object.entries(security.rateLimits).map(([p, c]) => [p, createRateLimiter(c)])
  );
  const globalLimiter = createRateLimiter({ limit: security.globalRatePerMin, windowMs: 60000 });

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const url = new URL(req.url, 'http://localhost');

    function send(status, body, extra = {}) {
      const isRaw = typeof body === 'string' || Buffer.isBuffer(body);
      const headers = { 'Content-Type': 'application/json', ...extra };
      const ct = headers['Content-Type'] || headers['content-type'];
      res.writeHead(status, {
        ...securityHeaders({ isProd: security.isProd, contentType: ct }),
        ...corsHeaders(origin, security.allowedOrigins),
        ...headers,
      });
      res.end(body == null ? '' : isRaw ? body : JSON.stringify(body));
    }

    const ip = clientIp(req, security.trustProxy);
    if (req.method !== 'OPTIONS' && !RATE_EXEMPT.has(url.pathname)) {
      const route = routeLimiters.get(url.pathname);
      const verdict = (route && route.check(ip)) || { allowed: true };
      const g = verdict.allowed ? globalLimiter.check(ip) : verdict;
      if (!g.allowed) {
        return send(429, { error: 'too many requests' }, { 'Retry-After': String(g.retryAfterSec) });
      }
    }

    let rawBody;
    try {
      rawBody = await readBodyLimited(req, security.maxBodyBytes);
    } catch (err) {
      const status = err && err.status ? err.status : 400;
      return send(status, { error: status === 413 ? 'request body too large' : 'bad request' }, { Connection: 'close' });
    }

    let out;
    try {
      out = await dispatch(
        { method: req.method, path: url.pathname, headers: req.headers, rawBody },
        deps
      );
    } catch (err) {
      console.error('[AAL] unhandled:', err);
      out = { status: 500, body: { error: 'internal' } };
    }
    send(out.status, out.body, out.headers || {});
  });
}

function start(env = process.env) {
  const security = resolveSecurityConfig(env);
  const port = Number(env.PORT) || 8080;
  const server = createServer(buildDeps(env, security), security);
  server.listen(port, () => console.log('[AAL] api listening on :' + port));
  return server;
}
```

Rate-limit semantics: a request to a route with its own limiter (`/auth/callback`, `/auth/refresh`) is checked against the route limiter first (blocking returns 429), and if allowed also counts against the global limiter. Other routes count only against the global limiter.

(e) Remove the S1-ported verifier. Find it:

```bash
grep -rn "loadJwks\|jwksKeys\|makeVerifyFn\|createPublicKey\|AUTH0_CLIENT_ID" orchestrator --include=*.js | grep -v "/test/" | grep -v "/security/"
```

Delete any JWKS loader/verify function that S1 ported and any call that preloads JWKS at startup (the new verifier loads lazily). Keep S1's code-exchange / refresh functions. Confirm `AUTH0_CLIENT_ID` is no longer used as a JWT audience anywhere (it is still legitimate for the code exchange and `/web/config.js`, where `AUTH0_AUDIENCE` should also be published as `auth0Audience`).

(f) Generic auth-route errors. Find S1's exchange/refresh error responses:

```bash
grep -rn "exchange failed\|refresh failed\|'unhandled'\|detail:" orchestrator --include=*.js | grep -v "/test/"
```

For each match in `/auth/callback` and `/auth/refresh` handling, replace the response with `{ status: 502, body: { error: 'authentication failed' } }` and add `console.error('[AAL] auth exchange failed:', err.message);` before it. Remove any remaining `detail:` field returned to clients. Missing-field 400s (`code and codeVerifier required`) stay as is.

- [ ] **Step 4: Run, see pass**

```bash
npx jest orchestrator/test/server-hardening.test.js orchestrator/test/server-dispatch.test.js
```

Expected: all PASS (server-dispatch tests exercise the unchanged `dispatch`).

- [ ] **Step 5: Commit**

```bash
git add orchestrator/server.js orchestrator/test/server-hardening.test.js
git commit -m "feat(security): wire config, verifier, limits, CORS, headers into canonical server

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Client idempotency key and env documentation

**Files:** modify `app/src/api/backendClient.js`, `.env.example`.

- [ ] **Step 1: Update the client.** The current line is:

```js
    createTopUp: ({ amountUsd }) => call('/wallet/topup', { method: 'POST', body: { amountUsd } }),
```

Replace with (caller may pass a stable key to make a retry idempotent; otherwise one is generated per call):

```js
    createTopUp: ({ amountUsd, idempotencyKey }) => call('/wallet/topup', {
      method: 'POST',
      body: { amountUsd, idempotencyKey: idempotencyKey || globalThis.crypto.randomUUID().replace(/-/g, '') },
    }),
```

(`randomUUID().replace(/-/g,'')` is 32 hex chars, inside the 16-64 server rule. `globalThis.crypto.randomUUID` exists in Electron renderers, modern browsers over HTTPS, and Node 20.)

Then check for a client test that asserts the exact request body:

```bash
grep -rn "wallet/topup\|createTopUp" app/src --include=*.js --include=*.jsx | grep -i test
```

If one asserts `body: { amountUsd }`, change it to `expect.objectContaining({ amountUsd: 10, idempotencyKey: expect.any(String) })`. Run it with `npx jest <that file>`; expected PASS.

- [ ] **Step 2: Document env vars.** Append to `.env.example` (ASCII only):

```
# --- Security (S2) ---
# NODE_ENV=production makes startup fail unless JWT_SECRET is >= 32 chars (or Auth0 is configured).
# NODE_ENV=production
# Auth0 mode (hosted): AUTH0_AUDIENCE is the API identifier, NOT the client id.
# AUTH0_DOMAIN=your-tenant.us.auth0.com
# AUTH0_AUDIENCE=https://api.greensidegaming.org
# Comma-separated; default is greensidegaming.org, www, and "null" (Electron file://).
# AAL_ALLOWED_ORIGINS=https://greensidegaming.org,https://www.greensidegaming.org,null
# AAL_MAX_BODY_BYTES=1048576
# AAL_MAX_TOPUP_USD=500
# AAL_GLOBAL_RATE_PER_MIN=300
# Behind Cloudflare set "cloudflare" (and firewall the origin to Cloudflare IPs).
# AAL_TRUST_PROXY=cloudflare
```

Also change the existing `JWT_SECRET=change-me` line to `JWT_SECRET=change-me-dev-only-use-32-plus-chars-in-prod`.

- [ ] **Step 3: Commit**

```bash
git add app/src/api/backendClient.js .env.example
git commit -m "feat(security): client sends top-up idempotency key; document security env vars

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Full verification

- [ ] **Step 1: Full test run, compare to Task 0 baseline**

```bash
npx jest --silent 2>&1 | tail -20
```

Expected: no failures beyond the Task 0 baseline; the seven new `security-*`, `auth0-verifier`, `server-hardening` test files all PASS. Read the summary; do not treat exit 0 alone as proof if the output shows suites failing to run.

- [ ] **Step 2: Encoding and secret scans**

```bash
node scripts/secret-scan.js
git diff --name-only main... | xargs grep -nP "[^\x00-\x7F]" || echo "ascii clean"
```

Expected: scan passes; `ascii clean`.

- [ ] **Step 3: Live smoke test of the running server** (prod-mode refusal, then dev behaviour)

```bash
NODE_ENV=production node -e "require('./orchestrator/server').start({NODE_ENV:'production'})" ; echo "exit=$?"
```

Expected: throws `JWT_SECRET is required in production ...` (non-zero exit).

```bash
PORT=18080 node -e "require('./orchestrator/server').start({PORT:'18080'})" &
sleep 1
curl -si -H "Origin: https://evil.example" http://127.0.0.1:18080/wallet | head -15
curl -s -X POST http://127.0.0.1:18080/runs -H "Authorization: Bearer x" -d "$(head -c 2000000 /dev/zero | tr '\0' 'x')" | head -c 200
kill %1
```

Expected: first response is `401` with `{"error":"unauthorized"}`, `X-Content-Type-Options: nosniff`, and NO `Access-Control-Allow-Origin`; the oversized POST returns `{"error":"request body too large"}` (status 413).

- [ ] **Step 4: Requirement checklist (each must be demonstrably covered by a named passing test)**

| Requirement | Test |
|---|---|
| Prod fails closed without strong JWT secret | `security-config.test.js`, `server-hardening.test.js` (buildDeps) |
| Auth0 audience + issuer enforced, HS256 confusion rejected | `auth0-verifier.test.js` |
| JWKS refetch on unknown kid, rate limited, single-flight | `auth0-verifier.test.js` |
| CORS allow-list, no `*` | `security-config.test.js`, `server-hardening.test.js` |
| 1MB body cap | `security-http-guards.test.js`, `server-hardening.test.js` |
| Rate limits on `/auth/callback`, `/auth/refresh` | `server-hardening.test.js` |
| Generic error bodies (500, webhook, auth 502) | `security-errors.test.js`, `server-hardening.test.js` |
| Tenant-scoped `/runs`, `/runs/:id`, resume, traversal | `security-tenant-runs.test.js` |
| Top-up: cap, integer cents, Infinity, idempotency | `security-topup.test.js` |
| Security headers | `security-http-guards.test.js`, `server-hardening.test.js` |

- [ ] **Step 5: Final commit and hand-off note**

If any fix-ups were needed, commit them. Do not push or merge from this plan. Hand-off to the wave coordinator: S4 must set `NODE_ENV=production`, `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `AAL_TRUST_PROXY=cloudflare`, and firewall the origin to Cloudflare; S5 must send `idempotencyKey` (reused on retry) and publish `auth0Audience` in `/web/config.js`; S6 must keep or replace the `null` origin in `AAL_ALLOWED_ORIGINS` to match how the packaged app loads.
