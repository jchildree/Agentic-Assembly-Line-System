# Health DB Probe, Env Docs and render.yaml DATABASE_URL Wiring Implementation Plan

> OVERRIDE (wave 5, owner): deploy target is a Raspberry Pi behind a Cloudflare Tunnel (see s4-deploy-infra.md override), Render optional. /health must ping the store (SELECT 1 via the store/pool when postgres, cheap no-op when file) and stay cheap (<1s timeout, no secrets in the body). Prefer deploy-agnostic env docs in .env.example; only touch render.yaml if it exists at the repo root. The store comes from deps.store (createStore, wired in D9). Money module orchestrator/money-math.js.

> For agentic workers: execute task by task. Steps use checkbox (`- [ ]`) syntax. Run every command from `E:\repos\AALS` (PowerShell 7 shown). ASCII only in every file you write. Do not start until Task 0 passes; if an input is missing, STOP and report which upstream plan has not landed.

**Goal:** Make `GET /health` in `orchestrator/server.js` report database connectivity when `STORAGE_BACKEND=postgres` (bounded `SELECT 1` through the storage factory, 200 when up, generic 503 when down), keep the file backend reporting `db: skipped`, document `STORAGE_BACKEND` / `DATABASE_URL` / the `TENANT_MAP` removal in `.env.example`, and wire `STORAGE_BACKEND=postgres` plus a `sync: false` `DATABASE_URL` into the root `render.yaml`.

**Architecture:** The health logic is a pure module, `orchestrator/health.js`, with injected dependencies (version, backend name, ping function, gateway probe). It has no knowledge of Postgres internals: the storage factory (s3) owns the pool and the `SELECT 1`; this module only applies the timeout and maps the result to the public body. `orchestrator/server.js` stays the composition root: `buildDeps()` builds the health handler, `dispatch()` routes `GET /health` to it before the JSON api-router. Config contracts are pinned by a new Jest file so drift fails `npm test`.

**Tech stack:** Node 20 built-in `http`, Jest 29.7, js-yaml (existing dependency), `fetch` and `AbortController` (Node 20 globals).

**Branch:** `feat/s3-health-env-render` (create from the integration branch after s1, s3 and s4 Task 2 and Task 4 are merged; never work on `main`).

**Commit attribution:** every commit ends with the line `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.

---

## Seam contracts

### Inputs (must already be merged; verified in Task 0)

| From | Contract this plan relies on |
|------|------------------------------|
| s1 (server consolidation) | `orchestrator/server.js` is the only server and exports `{ dispatch, buildDeps, createServer, start }`. `server/index.js` is deleted. A `GET /health` route exists in the canonical server (ported from `server/index.js`, which today returns `{ ok, version, gateway }`). `require('../package.json').version` is available from `orchestrator/`. |
| s3 (Neon data) | New module `orchestrator/storage-factory.js` exports `createStorage(env)` returning `{ backend, ping }`. `backend` is `'file'` or `'postgres'`. `ping()` returns a Promise that resolves when `SELECT 1` succeeds through the pool and rejects otherwise. For the `file` backend `createStorage` opens no sockets and `ping` may be absent. For `postgres`, the pool is created lazily or at construction without a live connection requirement at require time. The env var names are `STORAGE_BACKEND` (values `file` or `postgres`, default `file`) and `DATABASE_URL`. If s3 chose different names, stop and reconcile before Task 2. `TENANT_MAP` is no longer read by any code path (this plan asserts that in Task 0). |
| s2 (security hardening) | `/health` stays unauthenticated and outside the JWT gate. Generic error bodies are owned by s2; this plan only guarantees that the `/health` path never returns error text itself. |
| s4 (deploy and infra) | Root `render.yaml` exists (moved by s4 Task 4 with `git mv server/render.yaml render.yaml`) and already declares `DATABASE_URL` with `sync: false`. `orchestrator/test/deploy-config.test.js` exists and has a `REQUIRED_ENV` array. |

If an input is missing, STOP and report which contract is absent. Do not invent storage or server behavior in this plan.

### Outputs (other plans consume)

| To | Contract provided |
|----|-------------------|
| s4 (Docker, smoke, CI) | `GET /health` body and status codes exactly as defined in `docs/deploy/health-contract.md` (written by Task 6). `scripts/smoke-health.js --require-db` must treat `db: 'up'` as the pass condition. s4 Task 6 must also accept `db: 'skipped'` for the file backend. This is a deliberate change from the s4 seam text, which lists `'up'/'down'/'unconfigured'`. |
| s4 Dockerfile HEALTHCHECK | Probe target `http://127.0.0.1:8080/health`; any non-200 means unhealthy. |
| Cloudflare monitor (owner ops) | Probe `https://greensidegaming.org/health` (or the configured host) expecting 200 and body `ok: true`. Worst-case latency is about 3 s (gateway probe and DB probe run in parallel, each bounded). Monitor timeout must be at least 5 s. |
| s5 / s6 clients | None. The health route is not a client API. |
| Render | `healthCheckPath: /health` stays. Render uses the 503 to refuse promoting a new deploy while the DB is unreachable. This is accepted behavior. |

---

## Files touched (exact)

Create:
- `orchestrator/health.js`
- `orchestrator/test/health.test.js`
- `orchestrator/test/health-route.test.js`
- `orchestrator/test/render-health-config.test.js`
- `docs/deploy/health-contract.md`

Modify:
- `orchestrator/server.js` (imports, `dispatch` signature and one route line, `buildDeps` wiring and return value; no other change)
- `.env.example` (append a storage block)
- `render.yaml` (add `STORAGE_BACKEND`, remove `TENANT_MAP`; `DATABASE_URL` is already present from s4 and is verified, not duplicated)
- `orchestrator/test/deploy-config.test.js` (s4 file: one line in `REQUIRED_ENV`)
- `.gitignore` (add `!.env.production.example` negation if absent; see Task 6)

Do not touch: `Dockerfile`, `docker-compose.yml`, `server/index.js` (deleted by s1), `scripts/smoke-health.js` (s4), `orchestrator/tenant-store.js` (s3).

---

## Task 0: Branch and input verification

- [ ] **Step 1: Branch**

```powershell
git switch -c feat/s3-health-env-render
```

- [ ] **Step 2: Verify s1 and s4 inputs**

```powershell
Test-Path server/index.js
Select-String -Path orchestrator/server.js -Pattern "'/health'" -SimpleMatch
Test-Path render.yaml
Test-Path orchestrator/test/deploy-config.test.js
Select-String -Path render.yaml -Pattern "key: DATABASE_URL" -SimpleMatch
```

Expected: the first prints `False`. The second prints at least one match. The third through fifth print `True`, `True`, and at least one match. If `server/index.js` still exists, s1 has not landed: STOP. If `orchestrator/server.js` has no `/health` route, s1 has not ported it: STOP.

- [ ] **Step 3: Verify s3 input**

```powershell
Test-Path orchestrator/storage-factory.js
Select-String -Path orchestrator/storage-factory.js -Pattern "createStorage" -SimpleMatch
Select-String -Path orchestrator/storage-factory.js -Pattern "SELECT 1" -SimpleMatch
```

Expected: `True`, then a match for `createStorage`, then a match for `SELECT 1`. If missing, STOP and report s3 Task (storage factory) as not landed.

- [ ] **Step 4: Verify TENANT_MAP is dead in the canonical server**

```powershell
Select-String -Path orchestrator/*.js,adapters/*.js -Pattern "TENANT_MAP" -SimpleMatch
```

Expected: no output. If a match appears in `orchestrator/`, s3 has not retired it: STOP and report. (At the time this plan was written, `TENANT_MAP` is read only by the legacy `server/index.js`, which s1 deletes.)

- [ ] **Step 5: Baseline tests**

```powershell
npm ci
npm test 2>&1 | Select-Object -Last 15
```

Expected: all suites pass. Record the suite and test counts. Later tasks only add tests.

---

## Task 1: Health module (TDD, red then green)

- [ ] **Step 1: Write the failing test `orchestrator/test/health.test.js`**

```js
'use strict';

const {
  resolveStorageBackend,
  probeDb,
  createHealthCheck,
  makeGatewayProbe,
} = require('../health');

describe('resolveStorageBackend', () => {
  test('defaults to file when STORAGE_BACKEND is unset', () => {
    expect(resolveStorageBackend({})).toBe('file');
  });

  test('accepts postgres when DATABASE_URL is set', () => {
    expect(resolveStorageBackend({
      STORAGE_BACKEND: 'postgres',
      DATABASE_URL: 'postgresql://u:p@h/db?sslmode=require',
    })).toBe('postgres');
  });

  test('refuses postgres without DATABASE_URL (fail closed at boot)', () => {
    expect(() => resolveStorageBackend({ STORAGE_BACKEND: 'postgres' }))
      .toThrow('DATABASE_URL is required when STORAGE_BACKEND=postgres');
  });

  test('refuses an unknown backend name', () => {
    expect(() => resolveStorageBackend({ STORAGE_BACKEND: 'sqlite' }))
      .toThrow('STORAGE_BACKEND must be one of: file, postgres');
  });
});

describe('probeDb', () => {
  test('file backend is skipped and never pings', async () => {
    const ping = jest.fn(async () => {});
    expect(await probeDb({ backend: 'file', ping })).toBe('skipped');
    expect(ping).not.toHaveBeenCalled();
  });

  test('postgres with a resolving ping is up', async () => {
    expect(await probeDb({ backend: 'postgres', ping: async () => {} })).toBe('up');
  });

  test('postgres with a rejecting ping is down', async () => {
    expect(await probeDb({
      backend: 'postgres',
      ping: async () => { throw new Error('connect ECONNREFUSED 10.0.0.5'); },
    })).toBe('down');
  });

  test('postgres with a synchronously throwing ping is down', async () => {
    expect(await probeDb({
      backend: 'postgres',
      ping: () => { throw new Error('boom'); },
    })).toBe('down');
  });

  test('a hung ping is cut off at timeoutMs', async () => {
    const started = Date.now();
    const result = await probeDb({
      backend: 'postgres',
      ping: () => new Promise(() => {}),
      timeoutMs: 25,
    });
    expect(result).toBe('down');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  test('postgres without a ping function is down, not a crash', async () => {
    expect(await probeDb({ backend: 'postgres', ping: undefined })).toBe('down');
  });
});

describe('createHealthCheck', () => {
  const gatewayUnconfigured = async () => 'unconfigured';

  test('postgres up returns 200 with ok true and db up', async () => {
    const health = createHealthCheck({
      version: '1.2.3',
      backend: 'postgres',
      ping: async () => {},
      gatewayProbe: gatewayUnconfigured,
    });
    expect(await health()).toEqual({
      status: 200,
      body: { ok: true, version: '1.2.3', gateway: 'unconfigured', db: 'up' },
    });
  });

  test('postgres down returns a generic 503 with no error text', async () => {
    const health = createHealthCheck({
      version: '1.2.3',
      backend: 'postgres',
      ping: async () => { throw new Error('password=hunter2 host=ep-xyz.neon.tech'); },
      gatewayProbe: gatewayUnconfigured,
      timeoutMs: 50,
    });
    const out = await health();
    expect(out.status).toBe(503);
    expect(out.body).toEqual({ ok: false, version: '1.2.3', gateway: 'unconfigured', db: 'down' });
    expect(JSON.stringify(out)).not.toMatch(/hunter2|neon|password|ECONNREFUSED/);
  });

  test('file backend reports db skipped with 200', async () => {
    const health = createHealthCheck({
      version: '1.2.3',
      backend: 'file',
      ping: undefined,
      gatewayProbe: gatewayUnconfigured,
    });
    const out = await health();
    expect(out.status).toBe(200);
    expect(out.body.db).toBe('skipped');
  });

  test('a down gateway does not flip readiness to 503', async () => {
    const health = createHealthCheck({
      version: '1.2.3',
      backend: 'file',
      gatewayProbe: async () => 'down',
    });
    const out = await health();
    expect(out.status).toBe(200);
    expect(out.body.gateway).toBe('down');
  });
});

describe('makeGatewayProbe', () => {
  test('returns unconfigured when no URL is set', async () => {
    expect(await makeGatewayProbe(undefined)()).toBe('unconfigured');
  });
});
```

- [ ] **Step 2: Run it red**

```powershell
npx jest orchestrator/test/health.test.js --no-coverage 2>&1 | Select-Object -Last 12
```

Expected: FAIL with `Cannot find module '../health'`.

- [ ] **Step 3: Create `orchestrator/health.js`**

```js
'use strict';

// Public health contract. Consumed by Render healthCheckPath, the Dockerfile
// HEALTHCHECK, scripts/smoke-health.js and the Cloudflare monitor. The body is
// deliberately generic: no error text, no connection strings, no hostnames.

const BACKENDS = ['file', 'postgres'];
const DEFAULT_DB_TIMEOUT_MS = 2000;
const GATEWAY_TIMEOUT_MS = 3000;

function resolveStorageBackend(env = process.env) {
  const backend = (env.STORAGE_BACKEND || 'file').trim();
  if (!BACKENDS.includes(backend)) {
    throw new Error('STORAGE_BACKEND must be one of: ' + BACKENDS.join(', '));
  }
  if (backend === 'postgres' && !(env.DATABASE_URL || '').trim()) {
    throw new Error('DATABASE_URL is required when STORAGE_BACKEND=postgres');
  }
  return backend;
}

function boundedPing(ping, timeoutMs) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('db ping timeout')), timeoutMs);
  });
  const attempt = Promise.resolve().then(() => ping());
  return Promise.race([attempt, timeout]).finally(() => clearTimeout(timer));
}

async function probeDb({ backend, ping, timeoutMs = DEFAULT_DB_TIMEOUT_MS }) {
  if (backend !== 'postgres') return 'skipped';
  if (typeof ping !== 'function') return 'down';
  try {
    await boundedPing(ping, timeoutMs);
    return 'up';
  } catch (_err) {
    return 'down';
  }
}

function makeGatewayProbe(url) {
  if (!url) return async () => 'unconfigured';
  return async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), GATEWAY_TIMEOUT_MS);
    try {
      const r = await fetch(url + '/health', { method: 'HEAD', signal: ctrl.signal });
      return r.ok ? 'up' : 'down';
    } catch (_err) {
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  };
}

function createHealthCheck({ version, backend, ping, gatewayProbe, timeoutMs }) {
  return async function healthCheck() {
    const [db, gateway] = await Promise.all([
      probeDb({ backend, ping, timeoutMs }),
      gatewayProbe(),
    ]);
    const ok = db !== 'down';
    return { status: ok ? 200 : 503, body: { ok, version, gateway, db } };
  };
}

module.exports = {
  BACKENDS,
  DEFAULT_DB_TIMEOUT_MS,
  resolveStorageBackend,
  probeDb,
  makeGatewayProbe,
  createHealthCheck,
};
```

- [ ] **Step 4: Run it green**

```powershell
npx jest orchestrator/test/health.test.js --no-coverage 2>&1 | Select-Object -Last 12
```

Expected: `Tests: 15 passed, 15 total` (the count of `test(` blocks above; a different count means a block was dropped, so re-check the file).

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/health.js orchestrator/test/health.test.js
git commit -m "feat(health): bounded DB probe and generic health contract module" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Route `GET /health` through dispatch and wire buildDeps (TDD)

- [ ] **Step 1: Write the failing route test `orchestrator/test/health-route.test.js`**

```js
'use strict';

const { dispatch } = require('../server');
const { createHealthCheck } = require('../health');

const never = async () => { throw new Error('must not be reached'); };

function deps(healthCheck) {
  return { apiRouter: never, webhookHandler: never, healthCheck };
}

test('GET /health returns the health handler result and skips the api router', async () => {
  const health = createHealthCheck({
    version: '9.9.9',
    backend: 'file',
    gatewayProbe: async () => 'unconfigured',
  });
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, deps(health));
  expect(out.status).toBe(200);
  expect(out.body).toEqual({ ok: true, version: '9.9.9', gateway: 'unconfigured', db: 'skipped' });
});

test('GET /health with postgres down returns 503 and no internals', async () => {
  const health = createHealthCheck({
    version: '9.9.9',
    backend: 'postgres',
    ping: async () => { throw new Error('postgresql://user:secret@host/db'); },
    gatewayProbe: async () => 'unconfigured',
    timeoutMs: 50,
  });
  const out = await dispatch({ method: 'GET', path: '/health', headers: {}, rawBody: '' }, deps(health));
  expect(out.status).toBe(503);
  expect(out.body).toEqual({ ok: false, version: '9.9.9', gateway: 'unconfigured', db: 'down' });
  expect(JSON.stringify(out.body)).not.toMatch(/secret|postgresql/);
});

test('POST /health is not the health route', async () => {
  const seen = [];
  const apiRouter = async (req) => { seen.push(req.method); return { status: 404, body: { error: 'not found' } }; };
  const health = createHealthCheck({ version: '1', backend: 'file', gatewayProbe: async () => 'unconfigured' });
  await dispatch({ method: 'POST', path: '/health', headers: {}, rawBody: '' },
    { apiRouter, webhookHandler: never, healthCheck: health });
  expect(seen).toEqual(['POST']);
});
```

- [ ] **Step 2: Run it red**

```powershell
npx jest orchestrator/test/health-route.test.js --no-coverage 2>&1 | Select-Object -Last 20
```

Expected: the first and second tests FAIL (the request reaches `never` and throws, or returns the api-router result). The third test passes already. Note the failure output.

- [ ] **Step 3: Edit `orchestrator/server.js`**

3a. Add these two lines directly after `const { executeRun, resumeRun } = require('./index');`:

```js
const { createStorage } = require('./storage-factory');
const { resolveStorageBackend, createHealthCheck, makeGatewayProbe } = require('./health');
```

3b. Replace the dispatch signature and add the route line. Old:

```js
async function dispatch({ method, path: reqPath, headers = {}, rawBody = '' }, { apiRouter, webhookHandler }) {
  if (method === 'OPTIONS') return { status: 204, body: null };
```

New:

```js
async function dispatch({ method, path: reqPath, headers = {}, rawBody = '' }, { apiRouter, webhookHandler, healthCheck }) {
  if (method === 'OPTIONS') return { status: 204, body: null };

  if (method === 'GET' && reqPath === '/health' && healthCheck) return healthCheck();
```

3c. In `buildDeps`, make the first statement resolve the backend (fail closed at boot). Old:

```js
function buildDeps(env = process.env) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
```

New:

```js
function buildDeps(env = process.env) {
  const storageBackend = resolveStorageBackend(env);
  const runsDir = env.AAL_RUNS_DIR || 'runs';
```

3d. Replace the final return of `buildDeps`. Old:

```js
  return { apiRouter, webhookHandler, tenantStore };
}
```

New:

```js
  const storage = createStorage(env);
  const healthCheck = createHealthCheck({
    version: require('../package.json').version,
    backend: storageBackend,
    ping: () => storage.ping(),
    gatewayProbe: makeGatewayProbe(env.GATEWAY_URL),
  });

  return { apiRouter, webhookHandler, tenantStore, healthCheck };
}
```

3e. If s1 left an inline `/health` branch anywhere in `createServer` or `dispatch`, delete it so that the `dispatch` route is the only one. Verify:

```powershell
Select-String -Path orchestrator/server.js -Pattern "'/health'" -SimpleMatch
```

Expected: exactly one match, the line added in 3b.

- [ ] **Step 4: Run the route test green and the existing dispatch tests**

```powershell
npx jest orchestrator/test/health-route.test.js orchestrator/test/server-dispatch.test.js --no-coverage 2>&1 | Select-Object -Last 12
```

Expected: `Tests: 3 passed` for the new file and all existing `server-dispatch` tests still pass. If an existing dispatch test fails because `buildDeps` now calls `createStorage`, the failure is in the test's env (no `DATABASE_URL`); do not weaken `resolveStorageBackend`. Only fix the test if it calls `buildDeps` with `STORAGE_BACKEND=postgres` and no `DATABASE_URL`.

- [ ] **Step 5: Boot-time fail-closed check**

```powershell
node -e "process.env.STORAGE_BACKEND='postgres'; delete process.env.DATABASE_URL; try { require('./orchestrator/server').buildDeps(process.env); console.log('NO THROW (bad)'); } catch (e) { console.log('THREW:', e.message); }"
```

Expected: `THREW: DATABASE_URL is required when STORAGE_BACKEND=postgres`.

- [ ] **Step 6: Commit**

```powershell
git add orchestrator/server.js orchestrator/test/health-route.test.js
git commit -m "feat(server): route GET /health through dispatch with DB probe" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Live smoke of the file backend (no DB needed)

- [ ] **Step 1: Start the server on the file backend**

```powershell
$env:PORT = "8091"; $env:STORAGE_BACKEND = "file"; Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
$p = Start-Process -FilePath node -ArgumentList "orchestrator/server.js" -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2
Invoke-RestMethod -Uri http://localhost:8091/health -Method Get | ConvertTo-Json -Compress
Stop-Process -Id $p.Id -Force
```

Expected: JSON `{"ok":true,"version":"<package version>","gateway":"unconfigured","db":"skipped"}`. If the process exits before the request, read the console output; a crash is not a pass.

- [ ] **Step 2: Start the server on postgres with an unreachable DB**

```powershell
$env:PORT = "8092"; $env:STORAGE_BACKEND = "postgres"; $env:DATABASE_URL = "postgresql://u:p@127.0.0.1:1/aal?sslmode=require"
$p = Start-Process -FilePath node -ArgumentList "orchestrator/server.js" -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 2
try { Invoke-WebRequest -Uri http://localhost:8092/health -Method Get -UseBasicParsing } catch { $_.Exception.Response.StatusCode.value__; $_.ErrorDetails.Message }
Stop-Process -Id $p.Id -Force
Remove-Item Env:STORAGE_BACKEND,Env:DATABASE_URL,Env:PORT
```

Expected: status `503` and body `{"ok":false,"version":"...","gateway":"unconfigured","db":"down"}`. This depends on the s3 factory being present; the real Neon round trip is verified by the owner runbook (s4 Task 10), not here.

---

## Task 4: `.env.example` storage block

- [ ] **Step 1: Append to `.env.example`**

Use the Edit tool on `.env.example`. Old string: the final line `AAL_DAILY_CEILING_USD=0`. New string is that same line followed by this block (ASCII only):

```
AAL_DAILY_CEILING_USD=0

# Storage backend for the money ledger and tenant state.
#   file     (default) JSON files under AAL_RUNS_DIR. Local development only.
#   postgres Postgres on Neon. Required for hosted/production use.
STORAGE_BACKEND=file

# Required when STORAGE_BACKEND=postgres. Use the Neon POOLED connection string
# and keep sslmode=require. Never commit a real value; this is the shape only.
# DATABASE_URL=postgresql://USER:PASSWORD@ep-xxxx-pooler.REGION.aws.neon.tech/aal?sslmode=require

# TENANT_MAP was removed. Stripe customer to tenant resolution now lives in the
# database (STORAGE_BACKEND=postgres) or the tenant store file. Do not set it.
```

- [ ] **Step 2: Verify**

```powershell
Select-String -Path .env.example -Pattern "^TENANT_MAP=" 
Select-String -Path .env.example -Pattern "^STORAGE_BACKEND=file$","^# DATABASE_URL=postgresql://.*sslmode=require$"
```

Expected: the first prints nothing. The second prints two matches.

---

## Task 5: render.yaml wiring and deploy-config pin (TDD)

- [ ] **Step 1: Write the failing test `orchestrator/test/render-health-config.test.js`**

```js
'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('render.yaml storage and health wiring', () => {
  const raw = read('render.yaml');
  const svc = yaml.load(raw).services[0];
  const env = Object.fromEntries(svc.envVars.map(e => [e.key, e]));

  test('healthCheckPath is /health', () => {
    expect(svc.healthCheckPath).toBe('/health');
  });

  test('STORAGE_BACKEND is postgres in production', () => {
    expect(env.STORAGE_BACKEND).toEqual({ key: 'STORAGE_BACKEND', value: 'postgres' });
  });

  test('DATABASE_URL is declared sync:false with no committed value', () => {
    expect(env.DATABASE_URL).toEqual({ key: 'DATABASE_URL', sync: false });
  });

  test('TENANT_MAP is removed', () => {
    expect(env.TENANT_MAP).toBeUndefined();
  });

  test('no postgres connection string is committed in render.yaml', () => {
    expect(raw).not.toMatch(/postgres(ql)?:\/\//);
  });
});

describe('.env.example storage docs', () => {
  const ex = read('.env.example');

  test('documents STORAGE_BACKEND with file default', () => {
    expect(ex).toMatch(/^STORAGE_BACKEND=file$/m);
  });

  test('documents DATABASE_URL with sslmode=require, commented out', () => {
    expect(ex).toMatch(/^# DATABASE_URL=postgresql:\/\/.*sslmode=require$/m);
  });

  test('has no active TENANT_MAP line', () => {
    expect(ex).not.toMatch(/^TENANT_MAP=/m);
  });

  test('is ASCII only', () => {
    expect(ex).not.toMatch(/[^\x00-\x7F]/);
  });
});
```

- [ ] **Step 2: Run it red**

```powershell
npx jest orchestrator/test/render-health-config.test.js --no-coverage 2>&1 | Select-Object -Last 25
```

Expected: FAIL on `STORAGE_BACKEND is postgres`, `TENANT_MAP is removed`, and possibly `no postgres connection string`. The `.env.example` tests pass if Task 4 is done.

- [ ] **Step 3: Edit `render.yaml`**

3a. Replace the `TENANT_MAP` entry. Old:

```yaml
      - key: TENANT_MAP
        sync: false
```

New: delete these two lines entirely (replace with nothing). Use the Edit tool with an empty new_string, so no blank lines are left behind.

3b. Add the storage backend after the `AAL_TRUST_PROXY` entry. Old:

```yaml
      - key: AAL_TRUST_PROXY
        value: cloudflare
```

New:

```yaml
      - key: AAL_TRUST_PROXY
        value: cloudflare
      - key: STORAGE_BACKEND
        value: postgres
```

3c. Confirm `DATABASE_URL` is unchanged from s4 (`sync: false`, no value). Do not add a second entry.

- [ ] **Step 4: Edit the s4 pin `orchestrator/test/deploy-config.test.js`**

In the `REQUIRED_ENV` array, replace the token `'TENANT_MAP'` with `'STORAGE_BACKEND'`. Old line:

```js
  'GATEWAY_URL', 'LITELLM_MASTER_KEY', 'TENANT_MAP',
```

New line:

```js
  'GATEWAY_URL', 'LITELLM_MASTER_KEY', 'STORAGE_BACKEND',
```

- [ ] **Step 5: Run green**

```powershell
npx jest orchestrator/test/render-health-config.test.js orchestrator/test/deploy-config.test.js --no-coverage 2>&1 | Select-Object -Last 15
```

Expected: all tests in both files pass. If `deploy-config.test.js` has other failing blocks that are unrelated to render.yaml (Dockerfile, CI), they belong to s4 and are not this plan's failures; report them but do not fix them here.

- [ ] **Step 6: Commit**

```powershell
git add render.yaml .env.example orchestrator/test/render-health-config.test.js orchestrator/test/deploy-config.test.js
git commit -m "feat(deploy): render.yaml STORAGE_BACKEND=postgres, drop TENANT_MAP, pin env docs" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Health contract doc and gitignore negation

- [ ] **Step 1: Check the gitignore trap**

`.gitignore` contains `.env.*` followed by `!.env.example`. That pattern also ignores `.env.production.example`, which s4 Task 4 must commit.

```powershell
git check-ignore -v .env.production.example
```

Expected: if it prints a match from `.gitignore` line 43, add the negation. Use the Edit tool on `.gitignore`: old string `!.env.example`, new string `!.env.example` followed by a new line `!.env.production.example`. If `.env.production.example` is already un-ignored (no output), skip this edit.

- [ ] **Step 2: Create `docs/deploy/health-contract.md`**

Write this file (ASCII only) with the Write tool:

```markdown
# Health Contract

`GET /health` on the canonical server (`orchestrator/server.js`). Public, unauthenticated.
Used by Render `healthCheckPath`, the Dockerfile HEALTHCHECK, `scripts/smoke-health.js`,
and the Cloudflare monitor for greensidegaming.org.

## Response

| Condition | HTTP | Body |
|-----------|------|------|
| Backend reachable (or file backend) | 200 | `{"ok":true,"version":"<pkg version>","gateway":"up\|down\|unconfigured","db":"up\|skipped"}` |
| `STORAGE_BACKEND=postgres` and `SELECT 1` fails or times out | 503 | `{"ok":false,"version":"<pkg version>","gateway":"...","db":"down"}` |

- `db` is `skipped` for `STORAGE_BACKEND=file`, `up` or `down` for `postgres`.
- `gateway` reflects `GATEWAY_URL` only. A down gateway never changes the status code.
- `ok` is `false` exactly when the response is 503.

## Guarantees

- The body never contains error text, hostnames, connection strings, or stack traces.
- The DB probe is bounded (2 s default, `DEFAULT_DB_TIMEOUT_MS` in `orchestrator/health.js`).
  The gateway probe is bounded at 3 s. Both run in parallel, so worst-case latency is about 3 s.
- A `postgres` backend with no `DATABASE_URL` fails at boot, not at request time.

## Cloudflare proxy (production)

- Production sits behind the Cloudflare proxy. Keep `/health` out of any Cloudflare Access
  or WAF rule that requires authentication, or the monitor will see 403 and report false outages.
- Monitor expects HTTP 200 and `"ok":true`. Use a timeout of at least 5 s.
- Do not cache `/health` at the Cloudflare edge.
- `AAL_TRUST_PROXY=cloudflare` is set in `render.yaml`; health does not depend on it.

## Render

- `healthCheckPath: /health`. A 503 means the DB is unreachable. Render will not promote a new
  deploy while that holds. This is accepted: a server without its ledger must not take traffic.

## Changing this contract

Any change to field names or status codes must update `orchestrator/health.js`,
`orchestrator/test/health.test.js`, `scripts/smoke-health.js`, and this document in one commit.
```

- [ ] **Step 3: ASCII check on new and edited files**

```powershell
Get-ChildItem orchestrator/health.js,orchestrator/test/health.test.js,orchestrator/test/health-route.test.js,orchestrator/test/render-health-config.test.js,docs/deploy/health-contract.md,render.yaml,.env.example | ForEach-Object { if ((Get-Content $_.FullName -Raw) -match '[^\x00-\x7F]') { "NON-ASCII: $($_.FullName)" } }
```

Expected: no output.

- [ ] **Step 4: Commit**

```powershell
git add docs/deploy/health-contract.md .gitignore
git commit -m "docs(deploy): health contract for Render, Docker and Cloudflare monitor" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Full verification

- [ ] **Step 1: Full test suite**

```powershell
npm test 2>&1 | Select-Object -Last 15
```

Expected: all suites pass. Test count is the Task 0 baseline plus the new tests (health 15, health-route 3, render-health-config 9). Exit code 0 is not enough on its own: read the `Tests:` summary line.

- [ ] **Step 2: Confirm no leftover references to the retired variable**

```powershell
Select-String -Path render.yaml,.env.example,docker-compose.yml,.env.production.example,orchestrator/*.js -Pattern "TENANT_MAP" -SimpleMatch
```

Expected: only the explanatory comment line in `.env.example` (`TENANT_MAP was removed`). If `docker-compose.yml` or `.env.production.example` still has `TENANT_MAP`, it belongs to s4 Task 4 and must be removed there; report it.

- [ ] **Step 3: Report the seam decision to s4**

Record in the s4 Task 6 notes (do not edit s4 here): `smoke-health.js --require-db` passes on `db: 'up'`; `db: 'skipped'` is valid for the file backend; `db: 'unconfigured'` from the s4 seam text no longer occurs.

---

## Self-review checklist (for the executor)

- Health body keys are exactly `ok`, `version`, `gateway`, `db`. No other keys were added.
- The 503 path never includes `err.message`. The `probeDb` catch swallows the error by design.
- `resolveStorageBackend` runs first in `buildDeps`, so a bad config throws before any socket or pool is created.
- `render.yaml` has exactly one `DATABASE_URL` entry, `sync: false`, and no `postgres://` literal.
- No em-dashes, smart quotes, or other non-ASCII characters in any touched file.
