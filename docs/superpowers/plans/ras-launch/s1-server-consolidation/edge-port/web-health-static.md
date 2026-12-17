# Web, Health and Static Serving on orchestrator/server.js - Implementation Plan

> **For agentic workers:** Execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax.
> Run every command from the repo root `E:\repos\AALS`. Do not touch `buildDeps`.

**Parent:** ADR-0002 section 1 (Server consolidation), item "edge-port" / "web-health-static".
**Goal:** Let `dispatch()` and `createServer()` in `orchestrator/server.js` return non-JSON
bodies (Buffer or text) with their own Content-Type; add `GET /health` (version from
`package.json`, optional gateway HEAD probe with a 3s timeout); add `GET /web/config.js`
(`window.AAL_CONFIG = {...};` built from env); add `orchestrator/static-web.js` that serves
files under `<repo>/web` with a traversal guard and SPA fallback. Ports the behaviour of
`server/index.js` lines 134-177 (the file itself is deleted by a later child, not here).

**Architecture:** `dispatch()` gains three GET routes ahead of the JSON body parse. Each
route returns `{ status, body, contentType? }`. When `contentType` is present the body is
written raw (Buffer or string); when absent the body is JSON-encoded as before. Static
serving lives in its own module (`createStaticWeb`) so the traversal logic is unit-tested
without a socket. All new dispatch dependencies (`env`, `fetchImpl`, `staticWeb`) default
to real values, so existing callers and tests keep working unchanged.

**Tech stack:** Node 20+ built-in `http`, `fs`, `path`; `fetch` and `AbortController`
(globals in Node 20); Jest 29 (`npm test` runs `jest`).

---

## Seam contracts

**Inputs this plan needs (read-only, from the environment or other modules):**
- Env vars read at request time: `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`,
  `APP_BASE_URL`, `GATEWAY_URL`. Defaults are empty strings / `'unconfigured'`.
- `package.json` at repo root (`version` field, currently `0.1.0`).
- `web/` directory at repo root (contains `index.html`, `app.js`, `style.css`, etc.).
- The existing `dispatch` / `createServer` / `buildDeps` / `start` exports and the existing
  `apiRouter` / `webhookHandler` deps (unchanged).

**Outputs this plan provides (consumed by sibling plans):**
- `dispatch(req, deps)` may now return `{ status, body, contentType? }`. Any route that
  sets `contentType` gets its body written raw. Stable contract for the Electron/web
  client and the static-serving sibling.
- `createServer(deps)` honours `contentType` and writes Buffer bodies raw.
- `GET /health` returns `{ ok: true, version: string, gateway: 'unconfigured' | 'up' | 'down' }`.
  Consumed by the Dockerfile HEALTHCHECK and render.yaml health path (section 4).
- `GET /web/config.js` returns `window.AAL_CONFIG = {...};` with keys `auth0Domain`,
  `auth0ClientId`, `auth0Audience`, `apiBase`. These key names match `web/app.js` lines 1-4
  and the fallback objects in `web/*.html`; do not rename.
- `orchestrator/static-web.js` exports `createStaticWeb({ webRoot })` and `isWebPath(pathname)`.
  `createStaticWeb` returns `serveWeb(pathname) -> { status, body, contentType }`.

**Ownership boundary:** the sibling plan `jwks-auth` owns the `buildDeps` authenticator
selection (`createJwtAuthenticator` / RS256 / JWKS). This plan does NOT edit `buildDeps`,
`createJwtAuthenticator` calls, or the `buildDeps` return shape. Edits here are limited to
the require block, `dispatch`, `createServer`, and nothing else.

## File structure

| Path | Action | Responsibility |
|------|--------|----------------|
| `orchestrator/static-web.js` | Create | `createStaticWeb`, `isWebPath`, MIME map, traversal guard, SPA fallback |
| `orchestrator/server.js` | Modify | Require block, new helpers (`probeGateway`, `healthResponse`, `webConfigResponse`), `dispatch` GET routes, `createServer` raw-body branch |
| `orchestrator/test/static-web.test.js` | Create | 9 unit tests for static serving |
| `orchestrator/test/server-dispatch.test.js` | Modify | Add 9 tests for health, config, raw bodies; import `createServer` |

No other file is touched. `buildDeps` is untouched. `server/index.js` is untouched.

---

## Task 0: Record baseline

- [ ] **Step 0.1: Confirm branch is not main**

Run:
```
git branch --show-current
```
Expected output: `feat/ouroboros-console` (any non-main branch is fine). If it prints `main`,
stop and create a feature branch first.

- [ ] **Step 0.2: Record the full test baseline**

Run:
```
npx jest 2>&1 | tail -n 15
```
Expected: a summary block with `Test Suites:` and `Tests:` lines. Write down the failing
suite names if any. Pre-existing failures are not this plan's responsibility; the goal is
that this plan adds no new failures. Do not start Task 1 until the baseline is recorded.

---

## Task 1: Static web module (TDD)

### Step 1.1: Write the failing test

- [ ] Create `orchestrator/test/static-web.test.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createStaticWeb } = require('../static-web');

let base;
let webRoot;
let serve;

beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-web-'));
  webRoot = path.join(base, 'web');
  fs.mkdirSync(path.join(webRoot, 'css'), { recursive: true });
  fs.writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
  fs.writeFileSync(path.join(webRoot, 'app.js'), 'console.log(1);');
  fs.writeFileSync(path.join(webRoot, 'css', 'site.css'), 'body{}');
  fs.writeFileSync(path.join(base, 'secret.txt'), 'SECRET-DO-NOT-SERVE');
  serve = createStaticWeb({ webRoot });
});

afterAll(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

test('/web and /web/ serve index.html as text/html', () => {
  for (const p of ['/web', '/web/']) {
    const out = serve(p);
    expect(out.status).toBe(200);
    expect(out.contentType).toBe('text/html; charset=utf-8');
    expect(out.body.toString()).toContain('<title>app</title>');
  }
});

test('known asset types get their MIME type', () => {
  expect(serve('/web/app.js').contentType).toBe('application/javascript; charset=utf-8');
  expect(serve('/web/css/site.css').contentType).toBe('text/css; charset=utf-8');
});

test('unknown /web/* paths fall back to index.html (SPA)', () => {
  const out = serve('/web/dashboard/deep/route');
  expect(out.status).toBe(200);
  expect(out.contentType).toBe('text/html; charset=utf-8');
  expect(out.body.toString()).toContain('<title>app</title>');
});

test('a directory path falls back to index.html instead of erroring', () => {
  expect(serve('/web/css').status).toBe(200);
});

test('a literal ../ escape returns 403 and never reads the file outside web', () => {
  const out = serve('/web/../secret.txt');
  expect(out.status).toBe(403);
  expect(out.body.toString()).not.toContain('SECRET');
});

test('a percent-encoded ../ escape returns 403', () => {
  const out = serve('/web/%2e%2e/secret.txt');
  expect(out.status).toBe(403);
});

test('a backslash escape never leaks the file outside web', () => {
  const out = serve('/web/..%5csecret.txt');
  expect(out.body.toString()).not.toContain('SECRET');
});

test('malformed percent-encoding returns 400', () => {
  const out = serve('/web/%E0%A4%A');
  expect(out.status).toBe(400);
});

test('returns 404 when web/index.html is absent', () => {
  const empty = createStaticWeb({ webRoot: path.join(base, 'missing') });
  expect(empty('/web/anything').status).toBe(404);
});
```

### Step 1.2: Run it and confirm it fails

- [ ] Run:
```
npx jest orchestrator/test/static-web.test.js 2>&1 | tail -n 12
```
Expected: suite FAILS with `Cannot find module '../static-web'`. Zero tests pass.

### Step 1.3: Implement the module

- [ ] Create `orchestrator/static-web.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};
const DEFAULT_MIME = 'application/octet-stream';
const TEXT = 'text/plain; charset=utf-8';

function text(status, body) {
  return { status, body, contentType: TEXT };
}

function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || DEFAULT_MIME;
}

function isWebPath(pathname) {
  return pathname === '/web' || pathname.startsWith('/web/');
}

function readFileIfPresent(filePath) {
  try {
    if (!fs.statSync(filePath).isFile()) return null;
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

function createStaticWeb({ webRoot }) {
  const root = path.resolve(webRoot);
  const indexPath = path.join(root, 'index.html');

  return function serveWeb(pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice('/web'.length));
    } catch {
      return text(400, 'bad request');
    }
    if (rel === '' || rel === '/') rel = '/index.html';

    const target = path.resolve(root, '.' + rel);
    if (target !== root && !target.startsWith(root + path.sep)) {
      return text(403, 'forbidden');
    }

    const file = readFileIfPresent(target);
    if (file) return { status: 200, body: file, contentType: mimeFor(target) };

    const index = readFileIfPresent(indexPath);
    if (index) return { status: 200, body: index, contentType: MIME['.html'] };

    return text(404, 'not found');
  };
}

module.exports = { createStaticWeb, isWebPath };
```

### Step 1.4: Run it and confirm it passes

- [ ] Run:
```
npx jest orchestrator/test/static-web.test.js 2>&1 | tail -n 12
```
Expected: `Tests: 9 passed, 9 total`.

- [ ] Commit is deferred to Task 4 (one commit for the whole plan).

---

## Task 2: Dispatch tests for health, config and raw bodies (TDD, red)

### Step 2.1: Extend the test file

- [ ] In `orchestrator/test/server-dispatch.test.js`, replace line 3:

Old:
```js
const { dispatch } = require('../server');
```
New:
```js
const http = require('http');
const { dispatch, createServer } = require('../server');
```

- [ ] Append these tests to the end of the same file (after the existing last test):

```js
function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

async function withServer(d, fn) {
  const server = createServer(d);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await fn('http://127.0.0.1:' + server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

const PKG_VERSION = require('../../package.json').version;

test('GET /health reports gateway unconfigured when GATEWAY_URL is unset', async () => {
  const d = { ...deps(), env: {} };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ ok: true, version: PKG_VERSION, gateway: 'unconfigured' });
  expect(d.seen.api).toBeNull();
});

test('GET /health probes GATEWAY_URL/health with HEAD and reports up on 2xx', async () => {
  const calls = [];
  const d = {
    ...deps(),
    env: { GATEWAY_URL: 'http://gw.test' },
    fetchImpl: async (url, opts) => { calls.push({ url, opts }); return { ok: true }; },
  };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.body.gateway).toBe('up');
  expect(calls[0].url).toBe('http://gw.test/health');
  expect(calls[0].opts.method).toBe('HEAD');
  expect(calls[0].opts.signal.aborted).toBe(false);
});

test('GET /health reports gateway down when the probe rejects', async () => {
  const d = {
    ...deps(),
    env: { GATEWAY_URL: 'http://gw.test' },
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
  };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.body.gateway).toBe('down');
});

test('GET /health reports gateway down on a non-2xx probe response', async () => {
  const d = {
    ...deps(),
    env: { GATEWAY_URL: 'http://gw.test' },
    fetchImpl: async () => ({ ok: false, status: 503 }),
  };
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
  expect(out.body.gateway).toBe('down');
});

test('a hung gateway probe is aborted at 3000ms and reports down', async () => {
  jest.useFakeTimers();
  try {
    let probeSignal;
    const d = {
      ...deps(),
      env: { GATEWAY_URL: 'http://gw.test' },
      fetchImpl: (url, opts) => {
        probeSignal = opts.signal;
        return new Promise((_, reject) => {
          opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
        });
      },
    };
    const pending = dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
    jest.advanceTimersByTime(2999);
    expect(probeSignal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    const out = await pending;
    expect(probeSignal.aborted).toBe(true);
    expect(out.body.gateway).toBe('down');
  } finally {
    jest.useRealTimers();
  }
});

test('the probe timer is cleared once the probe resolves', async () => {
  jest.useFakeTimers();
  try {
    const d = {
      ...deps(),
      env: { GATEWAY_URL: 'http://gw.test' },
      fetchImpl: async () => ({ ok: true }),
    };
    await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, d);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('GET /web/config.js returns window.AAL_CONFIG built from env', async () => {
  const env = {
    AUTH0_DOMAIN: 'tenant.example.auth0.com',
    AUTH0_CLIENT_ID: 'cid',
    AUTH0_AUDIENCE: 'https://api.example',
    APP_BASE_URL: 'https://greensidegaming.org',
  };
  const out = await dispatch({ method: 'GET', path: '/web/config.js', headers: {}, rawBody: '' }, { ...deps(), env });
  expect(out.contentType).toBe('application/javascript; charset=utf-8');
  expect(out.body).toBe(
    'window.AAL_CONFIG = {"auth0Domain":"tenant.example.auth0.com","auth0ClientId":"cid",' +
    '"auth0Audience":"https://api.example","apiBase":"https://greensidegaming.org"};'
  );
});

test('createServer writes a contentType body raw with its own Content-Type and CORS', async () => {
  const d = { ...deps(), env: { APP_BASE_URL: 'https://greensidegaming.org' } };
  const res = await withServer(d, (base) => get(base + '/web/config.js'));
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/javascript; charset=utf-8');
  expect(res.headers['access-control-allow-origin']).toBe('*');
  expect(res.body.toString()).toContain('"apiBase":"https://greensidegaming.org"');
});

test('createServer writes a Buffer body unmodified with the handler Content-Type', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
  const d = { ...deps(), staticWeb: () => ({ status: 200, body: png, contentType: 'image/png' }) };
  const res = await withServer(d, (base) => get(base + '/web/logo.png'));
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('image/png');
  expect(Buffer.compare(res.body, png)).toBe(0);
});
```

### Step 2.2: Run and confirm red

- [ ] Run:
```
npx jest orchestrator/test/server-dispatch.test.js 2>&1 | tail -n 40
```
Expected: the 4 original tests PASS. The 9 new tests FAIL (health returns the api-router
body or 401/404 from the stub, config.js is not routed, Buffer body is JSON-encoded). Any
original test failing means Task 2 broke something - fix the test file, not server.js.

---

## Task 3: Implement dispatch, health, config, raw bodies in orchestrator/server.js (TDD, green)

### Step 3.1: Add requires

- [ ] In `orchestrator/server.js`, replace this exact block (lines 17-20, the last require lines):

Old:
```js
const { createStub } = require('../adapters/stub');
const { executeRun, resumeRun } = require('./index');
```
New:
```js
const { createStub } = require('../adapters/stub');
const { executeRun, resumeRun } = require('./index');
const { createStaticWeb, isWebPath } = require('./static-web');
const pkg = require('../package.json');
```

### Step 3.2: Add helpers and the default static handler

- [ ] Replace this exact block (the `CORS` constant, lines 31-35, followed by the dispatch
comment and function header, lines 37-57). Replace the whole range from `const CORS = {`
through the closing brace of `dispatch` with the following. Do not change `buildDeps`, which
starts at `function buildDeps(env = process.env) {` and must remain byte-identical.

Old (verbatim, lines 31-57):
```js
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Stripe-Signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

// Pure dispatch: split the raw HTTP request into the webhook edge (raw body +
// signature) vs the JSON api-router. Returns { status, body }. Exported so the
// routing contract is unit-testable without binding a socket.
async function dispatch({ method, path: reqPath, headers = {}, rawBody = '' }, { apiRouter, webhookHandler }) {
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
  return apiRouter({ method, path: reqPath, headers, body });
}
```

New:
```js
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Stripe-Signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const WEB_ROOT = path.join(__dirname, '..', 'web');
const GATEWAY_PROBE_TIMEOUT_MS = 3000;

async function probeGateway(gatewayUrl, fetchImpl) {
  if (!gatewayUrl) return 'unconfigured';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GATEWAY_PROBE_TIMEOUT_MS);
  try {
    const r = await fetchImpl(gatewayUrl + '/health', { method: 'HEAD', signal: ctrl.signal });
    return r.ok ? 'up' : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

async function healthResponse(env, fetchImpl) {
  const gateway = await probeGateway(env.GATEWAY_URL || '', fetchImpl);
  return { status: 200, body: { ok: true, version: pkg.version, gateway } };
}

function webConfigResponse(env) {
  const cfg = {
    auth0Domain: env.AUTH0_DOMAIN || '',
    auth0ClientId: env.AUTH0_CLIENT_ID || '',
    auth0Audience: env.AUTH0_AUDIENCE || '',
    apiBase: env.APP_BASE_URL || '',
  };
  return {
    status: 200,
    body: 'window.AAL_CONFIG = ' + JSON.stringify(cfg) + ';',
    contentType: 'application/javascript; charset=utf-8',
  };
}

const defaultStaticWeb = createStaticWeb({ webRoot: WEB_ROOT });

// Pure dispatch: split the raw HTTP request into the GET edge (health, config,
// static web), the webhook edge (raw body + signature) and the JSON api-router.
// Returns { status, body, contentType? }; a contentType makes createServer write
// the body raw. Exported so the routing contract is unit-testable without a socket.
async function dispatch(
  { method, path: reqPath, headers = {}, rawBody = '' },
  {
    apiRouter,
    webhookHandler,
    staticWeb = defaultStaticWeb,
    env = process.env,
    fetchImpl = globalThis.fetch,
  }
) {
  if (method === 'OPTIONS') return { status: 204, body: null };

  if (method === 'POST' && reqPath === '/stripe/webhook') {
    const sig = headers['stripe-signature'] || headers['Stripe-Signature'] || '';
    return webhookHandler(rawBody, sig);
  }

  if (method === 'GET') {
    if (reqPath === '/health') return healthResponse(env, fetchImpl);
    if (reqPath === '/web/config.js') return webConfigResponse(env);
    if (isWebPath(reqPath)) return staticWeb(reqPath);
  }

  let body = {};
  if (rawBody) {
    try {
      body = JSON.parse(rawBody);
    } catch (err) {
      return { status: 400, body: { error: 'invalid JSON body' } };
    }
  }
  return apiRouter({ method, path: reqPath, headers, body });
}
```

### Step 3.3: Make createServer honour contentType

- [ ] Replace this exact block in `createServer` (the last two statements inside the
`req.on('end', ...)` callback).

Old:
```js
      res.writeHead(out.status, { 'Content-Type': 'application/json', ...CORS });
      res.end(out.body == null ? '' : JSON.stringify(out.body));
```
New:
```js
      res.writeHead(out.status, { 'Content-Type': out.contentType || 'application/json', ...CORS });
      if (out.body == null) return res.end();
      if (out.contentType) return res.end(out.body);
      res.end(JSON.stringify(out.body));
```

### Step 3.4: Run the dispatch and static tests

- [ ] Run:
```
npx jest orchestrator/test/server-dispatch.test.js orchestrator/test/static-web.test.js 2>&1 | tail -n 30
```
Expected: `Test Suites: 2 passed, 2 total` and `Tests: 22 passed, 22 total` (13 in
server-dispatch: 4 original + 9 new; 9 in static-web).

If the abort test fails with the signal not aborted at 2999ms or 3000ms, check that
`setTimeout` is called synchronously inside `dispatch` (it is, because `probeGateway` runs
synchronously up to its first await). Do not change the 3000 value.

---

## Task 4: Full verification, ASCII check, commit

- [ ] **Step 4.1: Full suite must match the Step 0.2 baseline plus zero new failures**

Run:
```
npx jest 2>&1 | tail -n 15
```
Expected: `Tests:` count equals the baseline count plus 18 (9 new static-web, 9 new dispatch).
Every suite that passed at baseline still passes. Any failing suite must be one that also
failed at baseline.

- [ ] **Step 4.2: Confirm the package still loads with no network**

Run:
```
node -e "const s=require('./orchestrator/server'); s.dispatch({method:'GET',path:'/health',headers:{},rawBody:''},{apiRouter:async()=>({status:404,body:{}}),webhookHandler:async()=>({status:200,body:{}}),env:{}}).then(o=>console.log(JSON.stringify(o.body)))"
```
Expected output (one line):
`{"ok":true,"version":"0.1.0","gateway":"unconfigured"}`

- [ ] **Step 4.3: ASCII-only check on touched files**

Run:
```
node -e "const fs=require('fs');for(const f of ['orchestrator/server.js','orchestrator/static-web.js','orchestrator/test/static-web.test.js','orchestrator/test/server-dispatch.test.js']){const bad=[...fs.readFileSync(f,'utf8')].filter(c=>c.charCodeAt(0)>127);console.log(f,bad.length?'NON-ASCII':'ok')}"
```
Expected: four lines, each ending in `ok`. If any says `NON-ASCII`, replace the offending
character with an ASCII equivalent (`-` for dashes, straight quotes) and rerun.

- [ ] **Step 4.4: Confirm only the four intended files changed**

Run:
```
git status --short orchestrator/
```
Expected: exactly
```
 M orchestrator/server.js
 M orchestrator/test/server-dispatch.test.js
?? orchestrator/static-web.js
?? orchestrator/test/static-web.test.js
```
Anything else means a stray edit; revert it before committing.

- [ ] **Step 4.5: Commit**

Run:
```
git add orchestrator/server.js orchestrator/static-web.js orchestrator/test/server-dispatch.test.js orchestrator/test/static-web.test.js
git commit -m "feat(server): non-JSON dispatch bodies, /health, /web/config.js, static /web serving" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```
Expected: a commit on `feat/ouroboros-console` listing four files. Do not push; the push is a separate, owner-approved step.

---

## Edge cases and decisions (for reviewers)

- Traversal: the guard runs on `path.resolve(root, '.' + rel)` after percent-decoding, so
  literal, encoded and backslash escapes all resolve before the `root + path.sep` check.
  Malformed percent-encoding returns 400 instead of throwing.
- SPA fallback: any unknown path under `/web` (including a missing `.js` asset) returns
  `index.html`, per the ADR and the source behaviour. Asset URLs that must 404 belong to a
  later hardening pass, not this plan.
- Health probe: `setTimeout` is cleared in `finally`, so a fast gateway does not leave a
  3s timer pending. The source file leaked that timer; this port does not.
- `GET /health` is answered before the body parse, so a malformed body on GET cannot 400 it.
- `fetchImpl`, `env`, `staticWeb` default to real values, so `buildDeps` and the production
  `start()` path need no change.
- Non-GET requests to `/health` or `/web` fall through to `apiRouter`, which returns its
  existing 404 for unknown routes.
- Merge note for `jwks-auth`: this plan edits only the require block, the CORS/dispatch
  region (lines 31-57 of the pre-edit file), and the `res.writeHead` / `res.end` pair in
  `createServer`. Do not add or move code inside `buildDeps`.
