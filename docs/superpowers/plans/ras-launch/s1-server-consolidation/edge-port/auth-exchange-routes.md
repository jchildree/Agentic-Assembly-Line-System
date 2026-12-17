# Auth0 Exchange Routes Implementation Plan

> For agentic workers: execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax.
> Do not edit files outside the list in "File map". Do not touch JWKS, RS256, static web
> serving, or `server/index.js`; those belong to sibling plans in s1-server-consolidation.

**Goal:** Add `POST /auth/callback` and `POST /auth/refresh` to the canonical server
`orchestrator/server.js`, backed by a new `orchestrator/auth0-exchange.js` module that ports
the token logic of `server/auth.js` onto the openid-client v6 API. The routes are
unauthenticated and sit in `dispatch` before the `apiRouter` call (which is where
`authenticate` runs).

**Architecture:** `dispatch` gains two optional injected deps, `auth` (defaults to the new
module) and `env` (defaults to `process.env`). After the existing JSON parse, a POST to either
auth path goes to `authRoute`, which validates the body (400), checks Auth0 configuration
(503), calls the exchange module and maps upstream failures to a generic 502. Nothing in the
auth path reaches `apiRouter`.

**Tech Stack:** Node >= 20, CommonJS, Jest 29 (`npm test`), openid-client ^6.8.7 (already in
`package.json` dependencies; no `package.json` edit required).

## Critical finding: openid-client v6 API

`server/auth.js` is written against the openid-client v5 API (`Issuer.discover`,
`new issuer.Client`, `client.callback`, `client.refresh`). `package.json` pins
`openid-client` to `^6.8.7`, where `Issuer` was removed. This plan therefore uses the v6
functions `discovery`, `authorizationCodeGrant`, `refreshTokenGrant` and `ClientSecretPost`.
The owner's wording "Issuer.discover" is satisfied in intent (OIDC discovery against
`https://AUTH0_DOMAIN/` with client_secret_post) but not in literal API form. Task 1 verifies
the installed package exports before any code is written. If the verification fails, stop
and report (see Task 1, Step 3); do not fall back to `import()` because Jest's CommonJS VM
cannot run dynamic `import()` without `--experimental-vm-modules`.

## Seam contracts

Inputs this plan needs (already present in the repo):
- `orchestrator/server.js` exports `dispatch`, `buildDeps`, `createServer`, `start`. `dispatch`
  signature: `dispatch({ method, path, headers, rawBody }, { apiRouter, webhookHandler })`.
  The JSON parse block (400 on invalid JSON) runs before `apiRouter`.
- `package.json` has `"openid-client": "^6.8.7"`.
- `orchestrator/test/server-dispatch.test.js` exists and uses a `deps()` helper that supplies
  `apiRouter` and `webhookHandler` stubs with a `seen` record.

Outputs this plan provides (consumed by other plans):
- `orchestrator/auth0-exchange.js` exports:
  - `exchangeCode(code, codeVerifier, env = process.env, oidc = require('openid-client'))`
    returns `{ accessToken, refreshToken, expiresAt }` (expiresAt in epoch ms).
  - `refreshAccessToken(refreshToken, env = process.env, oidc = require('openid-client'))`
    returns `{ accessToken, refreshToken, expiresAt }`; refreshToken falls back to the input
    when Auth0 omits it.
  - `isAuth0Configured(env)` returns true only when `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID` and
    `AUTH0_CLIENT_SECRET` are all non-empty.
  - `clearConfigCache()` resets the cached OIDC configuration (used by tests).
- `orchestrator/server.js` `dispatch` accepts optional `auth` (object with the three functions
  above) and `env` (object) on its second argument. Routes:
  - `POST /auth/callback` body `{ code, codeVerifier }`:
    - 400 `{ error: 'code and codeVerifier are required' }` when either is missing or falsy.
    - 503 `{ error: 'auth not configured' }` when `isAuth0Configured(env)` is false.
    - 200 with the token object on success.
    - 502 `{ error: 'Auth0 exchange failed' }` on any upstream error. The error message is
      never echoed.
  - `POST /auth/refresh` body `{ refreshToken }`: same pattern; 400 message
    `'refreshToken is required'`.
- Downstream plans (s1 JWKS/RS256, s2 rate limits on auth routes) may wrap these routes but
  must not change their response bodies or status codes without updating this contract.

## File map

| Action | Path | Responsibility |
|--------|------|----------------|
| Create | `orchestrator/auth0-exchange.js` | OIDC discovery cache, code exchange, refresh, config check |
| Create | `orchestrator/test/auth0-exchange.test.js` | Unit tests with an injected fake `oidc` module |
| Modify | `orchestrator/server.js` | Require the module, add `authRoute`, insert auth dispatch before `apiRouter` |
| Modify | `orchestrator/test/server-dispatch.test.js` | Route cases: 400, 503, 502, success, and no `apiRouter` call |

No other file is touched. `package.json` is checked (Task 1) but not edited unless the
installed package is missing, in which case `npm install` (not a manual edit) updates the lock
file; record that in the commit.

---

## Task 1: Verify the installed openid-client v6 API

**Files:** none modified.

- [ ] **Step 1: Confirm the dependency is declared**

Run from `E:\repos\AALS`:

```
node -e "console.log(require('./package.json').dependencies['openid-client'])"
```

Expected output: `^6.8.7`

- [ ] **Step 2: Confirm the package is installed and exports the v6 functions**

If `node_modules/openid-client` is missing, run `npm install` first (this may take a few
minutes and changes only `node_modules` and `package-lock.json`).

```
node -e "const o=require('openid-client'); console.log(require('openid-client/package.json').version, typeof o.discovery, typeof o.authorizationCodeGrant, typeof o.refreshTokenGrant, typeof o.ClientSecretPost)"
```

Expected output: a version starting with `6.` followed by
`function function function function`.

- [ ] **Step 3: Gate check**

If the Step 2 command throws `ERR_REQUIRE_ESM` or any export prints `undefined`, STOP. Do not
edit code. Report the exact output in the final message so the owner can decide between a v5
pin and an ESM shim. This plan assumes CommonJS `require` works.

- [ ] **Step 4: Confirm the discovery and grant signatures**

```
Select-String -Path node_modules/openid-client/types/index.d.ts -Pattern "function discovery|function authorizationCodeGrant|function refreshTokenGrant|function ClientSecretPost"
```

Use `grep -rn` in Git Bash if `Select-String` is unavailable. Expected: one declaration line
for each name. Confirm that `discovery` takes `(server: URL, clientId: string, clientMetadata
or secret, clientAuthentication?)`, that `authorizationCodeGrant` takes
`(config, currentUrl: URL, checks?)` with `pkceCodeVerifier` in `checks`, and that
`refreshTokenGrant` takes `(config, refreshToken: string)`. If any signature differs, stop and
report it; the code in Task 2 must match the installed types.

- [ ] **Step 5: Baseline test run**

```
npx jest orchestrator/test/server-dispatch.test.js
```

Expected output: `Tests:` line with `4 passed, 4 total` and exit code 0.

---

## Task 2: Create the Auth0 exchange module (TDD)

**Files:**
- Create: `orchestrator/test/auth0-exchange.test.js`
- Create: `orchestrator/auth0-exchange.js`

- [ ] **Step 1: Write the failing test file**

Create `orchestrator/test/auth0-exchange.test.js` with exactly this content:

```js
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
```

- [ ] **Step 2: Run the test to verify it fails**

```
npx jest orchestrator/test/auth0-exchange.test.js
```

Expected output: suite fails with `Cannot find module '../auth0-exchange'`, exit code 1.

- [ ] **Step 3: Write the module**

Create `orchestrator/auth0-exchange.js` with exactly this content:

```js
'use strict';

const DEFAULT_APP_BASE_URL = 'http://localhost:3000';
const DEFAULT_EXPIRES_IN = 3600;

const configCache = new Map();

function loadOpenIdClient() {
  return require('openid-client');
}

function isAuth0Configured(env) {
  return Boolean(env && env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_SECRET);
}

function redirectUriFor(env) {
  return (env.APP_BASE_URL || DEFAULT_APP_BASE_URL) + '/auth/callback';
}

function expiresAtFrom(tokens) {
  let expiresIn = tokens.expires_in;
  if (!expiresIn) {
    console.warn('[auth] expires_in missing from Auth0 response, defaulting to 3600s');
    expiresIn = DEFAULT_EXPIRES_IN;
  }
  return Date.now() + expiresIn * 1000;
}

function getConfig(env, oidc) {
  const key = env.AUTH0_DOMAIN + '|' + env.AUTH0_CLIENT_ID;
  if (!configCache.has(key)) {
    const pending = oidc.discovery(
      new URL('https://' + env.AUTH0_DOMAIN + '/'),
      env.AUTH0_CLIENT_ID,
      env.AUTH0_CLIENT_SECRET,
      oidc.ClientSecretPost(env.AUTH0_CLIENT_SECRET)
    );
    configCache.set(key, pending);
    pending.catch(() => configCache.delete(key));
  }
  return configCache.get(key);
}

async function exchangeCode(code, codeVerifier, env = process.env, oidc = loadOpenIdClient()) {
  const config = await getConfig(env, oidc);
  const currentUrl = new URL(redirectUriFor(env));
  currentUrl.searchParams.set('code', code);
  const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
    pkceCodeVerifier: codeVerifier,
  });
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: expiresAtFrom(tokens),
  };
}

async function refreshAccessToken(refreshToken, env = process.env, oidc = loadOpenIdClient()) {
  const config = await getConfig(env, oidc);
  const tokens = await oidc.refreshTokenGrant(config, refreshToken);
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || refreshToken,
    expiresAt: expiresAtFrom(tokens),
  };
}

function clearConfigCache() {
  configCache.clear();
}

module.exports = { exchangeCode, refreshAccessToken, isAuth0Configured, clearConfigCache };
```

- [ ] **Step 4: Run the test to verify it passes**

```
npx jest orchestrator/test/auth0-exchange.test.js
```

Expected output: `Tests:` line with `8 passed, 8 total`, exit code 0. If the
"refresh token fallback" or "expires_in default" test fails, check the `expiresAtFrom` and
`||` fallbacks before changing the test.

- [ ] **Step 5: Commit**

```
git add orchestrator/auth0-exchange.js orchestrator/test/auth0-exchange.test.js
git commit -m "feat(auth): add Auth0 code exchange and refresh module on openid-client v6" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Add auth routes to dispatch (TDD)

**Files:**
- Modify: `orchestrator/test/server-dispatch.test.js` (append cases)
- Modify: `orchestrator/server.js` (require line, `dispatch` function, new `authRoute` helper)

- [ ] **Step 1: Append failing route tests**

Append the following to the end of `orchestrator/test/server-dispatch.test.js` (leave the
existing four tests untouched). Also add `jest` usage only via the existing global.

```js

const CONFIGURED_ENV = {
  AUTH0_DOMAIN: 'tenant.example.com',
  AUTH0_CLIENT_ID: 'cid',
  AUTH0_CLIENT_SECRET: 'csec',
};

function authDeps(overrides = {}) {
  const calls = { exchange: [], refresh: [] };
  const auth = {
    isAuth0Configured: (env) => Boolean(env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_SECRET),
    exchangeCode: async (code, verifier) => {
      calls.exchange.push([code, verifier]);
      return { accessToken: 'at', refreshToken: 'rt', expiresAt: 1 };
    },
    refreshAccessToken: async (rt) => {
      calls.refresh.push(rt);
      return { accessToken: 'at2', refreshToken: rt, expiresAt: 2 };
    },
  };
  return { ...deps(), auth, env: CONFIGURED_ENV, calls, ...overrides };
}

const callbackReq = (rawBody) => ({ method: 'POST', path: '/auth/callback', headers: {}, rawBody });
const refreshReq = (rawBody) => ({ method: 'POST', path: '/auth/refresh', headers: {}, rawBody });

test('POST /auth/callback returns tokens and never reaches the authenticated api router', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq('{"code":"abc","codeVerifier":"v1"}'), d);
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ accessToken: 'at', refreshToken: 'rt', expiresAt: 1 });
  expect(d.calls.exchange).toEqual([['abc', 'v1']]);
  expect(d.seen.api).toBeNull();
});

test('POST /auth/callback without codeVerifier is 400 with a generic body', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq('{"code":"abc"}'), d);
  expect(out.status).toBe(400);
  expect(out.body).toEqual({ error: 'code and codeVerifier are required' });
  expect(d.calls.exchange).toEqual([]);
});

test('POST /auth/callback with an empty body is 400', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq(''), d);
  expect(out.status).toBe(400);
});

test('POST /auth/callback with JSON null is 400, not 500', async () => {
  const d = authDeps();
  const out = await dispatch(callbackReq('null'), d);
  expect(out.status).toBe(400);
});

test('POST /auth/callback is 503 when Auth0 env is missing', async () => {
  const d = authDeps({ env: {} });
  const out = await dispatch(callbackReq('{"code":"abc","codeVerifier":"v1"}'), d);
  expect(out.status).toBe(503);
  expect(out.body).toEqual({ error: 'auth not configured' });
  expect(d.calls.exchange).toEqual([]);
});

test('POST /auth/callback maps upstream failure to a generic 502 that does not echo the cause', async () => {
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const d = authDeps();
  d.auth.exchangeCode = async () => {
    throw new Error('invalid_grant: secret-detail');
  };
  const out = await dispatch(callbackReq('{"code":"abc","codeVerifier":"v1"}'), d);
  expect(out.status).toBe(502);
  expect(out.body).toEqual({ error: 'Auth0 exchange failed' });
  expect(JSON.stringify(out.body)).not.toContain('secret-detail');
  errSpy.mockRestore();
});

test('POST /auth/refresh returns refreshed tokens', async () => {
  const d = authDeps();
  const out = await dispatch(refreshReq('{"refreshToken":"old-rt"}'), d);
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ accessToken: 'at2', refreshToken: 'old-rt', expiresAt: 2 });
  expect(d.calls.refresh).toEqual(['old-rt']);
  expect(d.seen.api).toBeNull();
});

test('POST /auth/refresh without refreshToken is 400', async () => {
  const d = authDeps();
  const out = await dispatch(refreshReq('{}'), d);
  expect(out.status).toBe(400);
  expect(out.body).toEqual({ error: 'refreshToken is required' });
  expect(d.calls.refresh).toEqual([]);
});

test('POST /auth/refresh is 503 when Auth0 env is missing', async () => {
  const d = authDeps({ env: {} });
  const out = await dispatch(refreshReq('{"refreshToken":"r"}'), d);
  expect(out.status).toBe(503);
});

test('POST /auth/refresh maps upstream failure to a generic 502', async () => {
  const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const d = authDeps();
  d.auth.refreshAccessToken = async () => {
    throw new Error('upstream detail');
  };
  const out = await dispatch(refreshReq('{"refreshToken":"r"}'), d);
  expect(out.status).toBe(502);
  expect(out.body).toEqual({ error: 'Auth0 exchange failed' });
  errSpy.mockRestore();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

```
npx jest orchestrator/test/server-dispatch.test.js
```

Expected output: the four original tests pass; the new auth tests fail (the `/auth/*` POSTs
reach `apiRouter`, which returns 200 with `{ ok: true }`). Exit code 1.

- [ ] **Step 3: Add the require in `orchestrator/server.js`**

Insert this line directly after the existing line
`const { executeRun, resumeRun } = require('./index');` (currently line 20):

```js
const auth0Exchange = require('./auth0-exchange');
```

- [ ] **Step 4: Replace the `dispatch` function and add `authRoute`**

In `orchestrator/server.js`, replace the whole `dispatch` function (currently lines 37-57,
starting at the comment `// Pure dispatch:` through its closing brace) with the following. The
comment block above it stays as is.

```js
async function authRoute(reqPath, body, { auth, env }) {
  const isCallback = reqPath === '/auth/callback';
  const fields = body && typeof body === 'object' ? body : {};
  const valid = isCallback
    ? Boolean(fields.code && fields.codeVerifier)
    : Boolean(fields.refreshToken);
  if (!valid) {
    return {
      status: 400,
      body: { error: isCallback ? 'code and codeVerifier are required' : 'refreshToken is required' },
    };
  }
  if (!auth.isAuth0Configured(env)) {
    return { status: 503, body: { error: 'auth not configured' } };
  }
  try {
    const tokens = isCallback
      ? await auth.exchangeCode(fields.code, fields.codeVerifier, env)
      : await auth.refreshAccessToken(fields.refreshToken, env);
    return { status: 200, body: tokens };
  } catch (err) {
    console.error('[auth] upstream token request failed', err && err.code);
    return { status: 502, body: { error: 'Auth0 exchange failed' } };
  }
}

async function dispatch(
  { method, path: reqPath, headers = {}, rawBody = '' },
  { apiRouter, webhookHandler, auth = auth0Exchange, env = process.env }
) {
  if (method === 'OPTIONS') return { status: 204, body: null };

  if (method === 'POST' && reqPath === '/stripe/webhook') {
    const sig = headers['stripe-signature'] || headers['Stripe-Signature'] || '';
    return webhookHandler(rawBody, sig);
  }

  let body = {};
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch (err) {
      return { status: 400, body: { error: 'invalid JSON body' } };
    }
  }

  if (method === 'POST' && (reqPath === '/auth/callback' || reqPath === '/auth/refresh')) {
    return authRoute(reqPath, body, { auth, env });
  }

  return apiRouter({ method, path: reqPath, headers, body });
}
```

Placement of `authRoute` relative to `dispatch` does not matter (function declarations are
hoisted). The `auth` and `env` defaults are evaluated per call.

- [ ] **Step 5: Run the dispatch tests to verify they pass**

```
npx jest orchestrator/test/server-dispatch.test.js
```

Expected output: `Tests:` line with `15 passed, 15 total`, exit code 0. (4 original + 11 new.)

- [ ] **Step 6: Run the full suite**

```
npm test
```

Expected output: `Test Suites:` and `Tests:` lines with zero failed. Any failure outside the
four touched files must be reported, not fixed in this plan's scope. Note: the server module
also requires `./services`, `./tenant-store`, and the Stripe adapter; those are unchanged.

- [ ] **Step 7: Smoke check the real module wiring without a socket**

```
node -e "const s=require('./orchestrator/server'); s.dispatch({method:'POST',path:'/auth/refresh',headers:{},rawBody:'{}'},{apiRouter:async()=>({status:200,body:{}}),webhookHandler:async()=>({status:200,body:{}}),env:{}}).then(o=>console.log(o.status, JSON.stringify(o.body)))"
```

Expected output: `400 {"error":"refreshToken is required"}`.

- [ ] **Step 8: Commit**

```
git add orchestrator/server.js orchestrator/test/server-dispatch.test.js
git commit -m "feat(server): add POST /auth/callback and /auth/refresh routes" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Verification and handoff

**Files:** none modified.

- [ ] **Step 1: Scan the touched files for non-ASCII characters**

```
node -e "const fs=require('fs');for(const f of ['orchestrator/auth0-exchange.js','orchestrator/server.js','orchestrator/test/auth0-exchange.test.js','orchestrator/test/server-dispatch.test.js']){const t=fs.readFileSync(f,'utf8');const bad=[...t].filter(c=>c.charCodeAt(0)>127);console.log(f,bad.length)}"
```

Expected output: four lines, each ending in `0`. (`server.js` already contains no non-ASCII
characters per the ADR review; a nonzero count there must be fixed before commit.)

- [ ] **Step 2: Confirm no JWKS or static-web code was touched**

```
git diff --stat HEAD~2 -- orchestrator/server.js orchestrator/auth0-exchange.js
```

Expected: only the two files above appear, with insertions in `server.js` and the new
module. No change to `server/index.js` or `server/auth.js`.

- [ ] **Step 3: Report**

Report to the parent plan: routes live at `POST /auth/callback` and `POST /auth/refresh`;
`dispatch` accepts `auth` and `env` overrides; `server/auth.js` is still present and still
uses the openid-client v5 API, so it must be deleted with `server/index.js` in the
consolidation step and must not be imported again.

## Self-review checklist

- Spec coverage: module exports (exchangeCode, refreshAccessToken) with env argument; discovery
  against `https://AUTH0_DOMAIN/` with client_secret_post; redirect `APP_BASE_URL + /auth/callback`;
  expiresAt default 3600 with console.warn; 400/503/502 generic bodies; routes before
  authenticate; openid-client already present; tests for 400, 503, 502 in dispatch and mocked
  Issuer equivalent in the module test.
- Placeholders: none. Every step has the exact command and expected output.
- Names: `exchangeCode`, `refreshAccessToken`, `isAuth0Configured`, `clearConfigCache`,
  `authRoute`, `auth0Exchange` are used consistently across tasks.
