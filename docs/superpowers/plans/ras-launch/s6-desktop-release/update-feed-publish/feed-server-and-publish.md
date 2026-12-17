# S6 Feed Server and Publish Tooling Implementation Plan

> OWNER OVERRIDE (wave 2): the API and update feed are served from the subdomain `https://api.greensidegaming.org` (Cloudflare Tunnel to the owner's Raspberry Pi), NOT `https://greensidegaming.org`. Feed base is `https://api.greensidegaming.org/releases/`. Release dir is a local disk path on the Pi (env RELEASES_DIR), not a Render disk. Replace hostnames in code, config, Cloudflare rules and docs accordingly. This plan edits orchestrator/server.js, so it runs LAST in the SERVER lane.

> For agentic workers: execute task by task. Steps use checkbox (`- [ ]`) syntax. Run every command from `E:\repos\AALS` (PowerShell 7 shown). ASCII only in every file you write. Do not use em-dashes or smart quotes anywhere, including comments and docs.

**Goal:** Serve the Electron update feed (`latest*.yml`, `beta*.yml`, installers, blockmaps) at `https://greensidegaming.org/releases/<file>` from the canonical `orchestrator/server.js`, with correct MIME types and Cache-Control policy, traversal-safe, GET/HEAD only; ship a publish script that validates the electron-builder feed against the artifacts on disk (sha512 and size) before copying them into the release directory; check in Cloudflare cache rules and a deploy note.

**Architecture:** A framework-free module `orchestrator/release-static.js` owns all feed/binary policy (path resolution, traversal rejection, content type, Cache-Control, method gate, streaming). `orchestrator/server.js` only routes `/releases/*` to it before the JSON API dispatch. `scripts/upload-release.js` is a standalone Node CLI that reuses the same sha512 rule (base64 SHA-512 as electron-builder writes it) and publishes to the local release directory (Render persistent disk). `config/cloudflare/releases-cache-rules.json` is the checked-in Cloudflare Ruleset body, applied by `scripts/apply-cloudflare-release-rules.js` (dry-run by default).

**Tech stack:** Node 20+ built-ins (`http`, `fs`, `path`, `crypto`), js-yaml 4 (already in `package.json`), Jest 29.7.0 (`npm test`).

**Branch:** `feat/s6-feed-server-publish`, created from the integration branch (s1 Task 0 names it; today that is `feat/ouroboros-console`). Never work on `main`.

**Decision recorded here (publish target): local copy to the release directory on the Render persistent disk.** Cloudflare R2 is NOT used at launch. Reasons: the desktop feed is small, the Render disk already exists in s4, and one origin keeps the URL layout `https://greensidegaming.org/releases/<file>` identical in dev and prod. R2 would need a second uploader and a public bucket domain. If R2 is chosen later, only `planUpload`/`applyUpload` change; the URL layout and yml names stay.

**Decision recorded here (releases are not baked into the image):** the Docker image does not `COPY` release binaries. Binaries are published onto the persistent disk at `/data/releases` (s4 render disk `mountPath: /data`). Reason: binaries are large, change per release, and would force an image rebuild per installer. s4 Dockerfile therefore needs no release `COPY`; s4 only needs the env var (see seam contracts).

---

## Seam contracts

### Inputs (must already be merged; verified in Task 0)

| From | Contract this plan relies on |
|------|------------------------------|
| s1 (server consolidation) | `orchestrator/server.js` is the only server. `createServer(deps)` and `start(env)` and `buildDeps(env)` are exported from it. `dispatch({method, path, headers, rawBody}, {apiRouter, webhookHandler})` exists. `server/index.js` is deleted. s1 adds a static-web hook; this plan inserts the `/releases/` branch BEFORE the static fallback and before `dispatch`. If s1 renamed `createServer`'s deps shape, adapt only the `deps` literal in `orchestrator/test/release-static.test.js` Task 3. |
| s2 (security hardening) | No request-body or auth behaviour is needed for `/releases/*` (public, read-only). Nothing in this plan depends on s2 beyond the server staying up. |
| s4 (deploy infra) | Render persistent disk mounted at `/data` (s4 `render.yaml` `disk.mountPath: /data`). s4 adds env `RELEASES_DIR=/data/releases` to `render.yaml` `envVars` and pins it in its contract test. Dockerfile needs no release `COPY` (see decision above). |

If an input is missing, STOP and report which contract is absent. Do not invent server behaviour in this plan.

### Outputs (other plans consume)

| To | Contract provided |
|----|-------------------|
| s6 desktop-updater-client | Feed base URL `https://greensidegaming.org/releases/`. Feed files exactly `latest.yml`, `latest-mac.yml`, `beta.yml`, `beta-mac.yml`. Installers `.exe`, `.dmg`, `.zip` and `.blockmap` live beside them with version in the file name (for example `AAL-1.4.2-setup.exe`). |
| s6 CI release workflow | CLI `node scripts/upload-release.js --artifacts <dir> --channel latest|beta [--releases <dir>] [--apply]`. Exit 0 on success, 1 on validation or conflict error, 2 on usage error. Dry run is the default. Env `RELEASES_DIR` selects the target when `--releases` is omitted. |
| s6 download page | Stable URL pattern `https://greensidegaming.org/releases/<installer>` for the versioned installer names listed in the yml feed. |
| s4 deploy runbook | `docs/deploy/releases-cloudflare.md` (Cloudflare rule apply steps) and `RELEASES_DIR` semantics. |
| s7 docs hygiene | Env var `RELEASES_DIR` (default `app/dist`) documented here; s7 may list it in its env reference. |

### Cache and naming policy (the contract the other plans and Cloudflare must match)

| Files | Origin Cache-Control | Cloudflare edge | Content-Type |
|-------|----------------------|-----------------|--------------|
| `*.yml` | `no-cache, must-revalidate` | bypass (never cached at edge) | `text/yaml; charset=utf-8` |
| `*.exe`, `*.dmg`, `*.zip`, `*.blockmap` | `public, max-age=31536000, immutable` | cache, edge TTL 1 year (override origin) | `application/octet-stream`, `application/x-apple-diskimage`, `application/zip`, `application/octet-stream` |

Anything else under `/releases/` is 404. Only `GET` and `HEAD` are served; other methods get 405 with `Allow: GET, HEAD`.

---

## File structure

| Path | Status | Responsibility |
|------|--------|----------------|
| `orchestrator/release-static.js` | new | Policy helpers (`cacheControlFor`, `contentTypeFor`), traversal-safe `resolveReleasePath`, `createReleaseServer({releasesDir})` with `serve(method, pathname, res)`. |
| `orchestrator/test/release-static.test.js` | new | Jest: header selection, traversal rejection, method gate, HEAD, integration over a real `createServer`, cache-rules JSON policy match. |
| `orchestrator/server.js` | modified | `buildDeps` adds `releases`; `createServer` routes `/releases/` to `deps.releases.serve` before dispatch. |
| `scripts/upload-release.js` | new | `validateFeed`, `planUpload`, `applyUpload`, `parseArgs`, `main`. CLI with dry-run default. |
| `orchestrator/test/upload-release.test.js` | new | Jest: sha512 and size validation, missing file, bare-filename, version-in-name, immutable conflict, copy ordering, idempotent apply, usage. |
| `config/cloudflare/releases-cache-rules.json` | new | Cloudflare `http_request_cache_settings` ruleset body (two rules). |
| `scripts/apply-cloudflare-release-rules.js` | new | Dry-run prints the ruleset; `--apply` PUTs it to the zone entrypoint using env `CF_ZONE_ID` and `CF_API_TOKEN`. |
| `docs/deploy/releases-cloudflare.md` | new | Deploy note: layout, env, release flow, Cloudflare rule steps, owner confirmation items. |
| `package.json` | modified | Adds script `"release:upload": "node scripts/upload-release.js"` and `"cf:release-rules": "node scripts/apply-cloudflare-release-rules.js"`. |

Do not touch any other file. If Task 0 shows s1 or s4 already changed a listed file in a conflicting way, STOP and report.

---

## Task 0: Preflight and branch

**Files:** none modified.

- [ ] **Step 1: Confirm the branch and clean tree for this plan**

Run:

```powershell
git -C E:\repos\AALS status --short
git -C E:\repos\AALS branch --show-current
```

Expected: current branch is the integration branch (for example `feat/ouroboros-console`). Untracked `docs/superpowers/` files may exist. No modified tracked files in `orchestrator/server.js`, `package.json` (other than s4/s7 edits that are already committed).

- [ ] **Step 2: Create the feature branch**

```powershell
git -C E:\repos\AALS switch -c feat/s6-feed-server-publish
```

Expected: `Switched to a new branch 'feat/s6-feed-server-publish'`.

- [ ] **Step 3: Verify the s1 server shape**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\server.js -Pattern "function createServer","function buildDeps","module.exports"
Test-Path E:\repos\AALS\server\index.js
```

Expected: `createServer(deps)`, `buildDeps(env)` and `module.exports` lines are found. `Test-Path` prints `False` (server/index.js deleted by s1). If `True`, STOP: s1 is not merged.

- [ ] **Step 4: Verify the s4 disk contract and js-yaml**

```powershell
Select-String -Path E:\repos\AALS\render.yaml -Pattern "mountPath","RELEASES_DIR"
npm ci --prefix E:\repos\AALS
node -e "require('E:/repos/AALS/node_modules/js-yaml'); console.log('js-yaml ok')"
```

Expected: `mountPath: /data` is present; `RELEASES_DIR` is present (added by s4). If `RELEASES_DIR` is missing from `render.yaml`, add it in Task 8 only after confirming s4 is merged; otherwise STOP and report. `js-yaml ok` printed.

- [ ] **Step 5: Baseline test run**

```powershell
npm --prefix E:\repos\AALS test -- --silent
```

Expected: all suites pass. Record the `Tests:` summary line. If anything fails before any change, STOP and report; do not proceed on a red baseline.

- [ ] **Step 6: Commit nothing yet.** Proceed to Task 1.

---

## Task 1: Release policy helpers (TDD)

**Files:**
- Create: `orchestrator/test/release-static.test.js`
- Create: `orchestrator/release-static.js`

- [ ] **Step 1: Write the failing tests for the pure helpers**

Create `orchestrator/test/release-static.test.js` with exactly this content:

```js
'use strict';

const { cacheControlFor, contentTypeFor, resolveReleasePath } = require('../release-static');

describe('cacheControlFor', () => {
  test('yml feeds revalidate every time', () => {
    for (const f of ['latest.yml', 'latest-mac.yml', 'beta.yml', 'beta-mac.yml']) {
      expect(cacheControlFor(f)).toBe('no-cache, must-revalidate');
    }
  });

  test('versioned binaries and blockmaps are immutable for one year', () => {
    for (const f of ['AAL-1.4.2-setup.exe', 'AAL-1.4.2.dmg', 'AAL-1.4.2-mac.zip', 'AAL-1.4.2-setup.exe.blockmap']) {
      expect(cacheControlFor(f)).toBe('public, max-age=31536000, immutable');
    }
  });

  test('extension match is case-insensitive', () => {
    expect(cacheControlFor('LATEST.YML')).toBe('no-cache, must-revalidate');
  });
});

describe('contentTypeFor', () => {
  test('maps each allowed extension', () => {
    expect(contentTypeFor('latest.yml')).toBe('text/yaml; charset=utf-8');
    expect(contentTypeFor('x.exe')).toBe('application/octet-stream');
    expect(contentTypeFor('x.dmg')).toBe('application/x-apple-diskimage');
    expect(contentTypeFor('x.zip')).toBe('application/zip');
    expect(contentTypeFor('x.exe.blockmap')).toBe('application/octet-stream');
  });

  test('returns null for anything not allowed', () => {
    expect(contentTypeFor('secret.txt')).toBeNull();
    expect(contentTypeFor('server.js')).toBeNull();
  });
});

describe('resolveReleasePath', () => {
  const root = require('path').resolve('/srv/releases');

  test('resolves a flat allowed file under the releases root', () => {
    const r = resolveReleasePath(root, '/releases/latest.yml');
    expect(r.ok).toBe(true);
    expect(r.name).toBe('latest.yml');
    expect(r.filePath).toBe(require('path').join(root, 'latest.yml'));
  });

  test.each([
    ['/releases/..%2Fsecret.yml', 404],
    ['/releases/%2e%2e%2fsecret.yml', 404],
    ['/releases/..%5Csecret.yml', 404],
    ['/releases/sub%2Flatest.yml', 404],
    ['/releases/latest.yml%00.txt', 404],
    ['/releases/a%00b.yml', 404],
    ['/releases/..', 404],
    ['/releases/.', 404],
    ['/releases/', 404],
    ['/releases/secret.txt', 404],
    ['/other/latest.yml', 404],
    ['/releases/%E0%A4%A', 400],
  ])('rejects %s with %i', (p, status) => {
    const r = resolveReleasePath(root, p);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(status);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js
```

Expected: FAIL with `Cannot find module '../release-static'`.

- [ ] **Step 3: Implement the helpers**

Create `orchestrator/release-static.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const path = require('path');

const ROUTE_PREFIX = '/releases/';
const YAML_CACHE = 'no-cache, must-revalidate';
const BINARY_CACHE = 'public, max-age=31536000, immutable';

const CONTENT_TYPES = {
  '.yml': 'text/yaml; charset=utf-8',
  '.exe': 'application/octet-stream',
  '.dmg': 'application/x-apple-diskimage',
  '.zip': 'application/zip',
  '.blockmap': 'application/octet-stream',
};

function extOf(name) {
  return path.extname(name).toLowerCase();
}

function cacheControlFor(name) {
  return extOf(name) === '.yml' ? YAML_CACHE : BINARY_CACHE;
}

function contentTypeFor(name) {
  return CONTENT_TYPES[extOf(name)] || null;
}

function resolveReleasePath(releasesDir, pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith(ROUTE_PREFIX)) {
    return { ok: false, status: 404 };
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname.slice(ROUTE_PREFIX.length));
  } catch (_) {
    return { ok: false, status: 400 };
  }
  if (!rel || rel.includes('\0') || rel.includes('/') || rel.includes('\\')) {
    return { ok: false, status: 404 };
  }
  if (rel === '.' || rel === '..') {
    return { ok: false, status: 404 };
  }
  if (!contentTypeFor(rel)) {
    return { ok: false, status: 404 };
  }
  const root = path.resolve(releasesDir);
  const filePath = path.resolve(root, rel);
  if (!filePath.startsWith(root + path.sep)) {
    return { ok: false, status: 404 };
  }
  return { ok: true, filePath, name: rel };
}

module.exports = { cacheControlFor, contentTypeFor, resolveReleasePath, ROUTE_PREFIX, YAML_CACHE, BINARY_CACHE };
```

- [ ] **Step 4: Run the tests and confirm they pass**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js
```

Expected: `Tests: 19 passed, 19 total` (3 + 2 + 12 cases for `resolveReleasePath` plus 1 ok case; the `test.each` table has 12 rows and the ok case is 1, so the total is 3 + 2 + 1 + 12 = 18; if the count differs, the counts printed by Jest are authoritative, and every test must show PASS).

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add orchestrator/release-static.js orchestrator/test/release-static.test.js
git -C E:\repos\AALS commit -m "feat(release): release path and cache policy helpers"
```

Commit message body must end with the attribution line from the session reminder, `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`.

---

## Task 2: Streaming GET/HEAD server (TDD)

**Files:**
- Modify: `orchestrator/test/release-static.test.js` (append)
- Modify: `orchestrator/release-static.js` (add `createReleaseServer`)

- [ ] **Step 1: Append failing tests for the HTTP handler**

Append to `orchestrator/test/release-static.test.js`:

```js
const fs = require('fs');
const os = require('os');
const pathMod = require('path');
const http = require('http');
const { createReleaseServer } = require('../release-static');

function fakeRes() {
  const res = { statusCode: null, headers: null, body: '', ended: false };
  res.writeHead = (status, headers) => { res.statusCode = status; res.headers = headers; };
  res.end = (chunk) => { if (chunk) res.body += chunk; res.ended = true; };
  res.destroy = () => { res.destroyed = true; };
  return res;
}

describe('createReleaseServer.serve (unit)', () => {
  let dir;
  let handler;
  beforeEach(() => {
    dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), 'rel-'));
    fs.writeFileSync(pathMod.join(dir, 'latest.yml'), 'version: 1.4.2\n');
    fs.writeFileSync(pathMod.join(dir, 'AAL-1.4.2-setup.exe'), 'EXE');
    handler = createReleaseServer({ releasesDir: dir });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('GET yml returns 200 with no-cache headers and Content-Length', async () => {
    const res = fakeRes();
    await handler.serve('GET', '/releases/latest.yml', res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-cache, must-revalidate');
    expect(res.headers['Content-Type']).toBe('text/yaml; charset=utf-8');
    expect(res.headers['Content-Length']).toBe(Buffer.byteLength('version: 1.4.2\n'));
    expect(res.body).toBe('version: 1.4.2\n');
  });

  test('GET installer returns immutable cache headers', async () => {
    const res = fakeRes();
    await handler.serve('GET', '/releases/AAL-1.4.2-setup.exe', res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(res.body).toBe('EXE');
  });

  test('HEAD returns headers and no body', async () => {
    const res = fakeRes();
    await handler.serve('HEAD', '/releases/AAL-1.4.2-setup.exe', res);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Length']).toBe(3);
    expect(res.body).toBe('');
    expect(res.ended).toBe(true);
  });

  test('POST and PUT get 405 with Allow header', async () => {
    for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = fakeRes();
      await handler.serve(m, '/releases/latest.yml', res);
      expect(res.statusCode).toBe(405);
      expect(res.headers.Allow).toBe('GET, HEAD');
    }
  });

  test('missing file is 404 with no cache-control leak', async () => {
    const res = fakeRes();
    await handler.serve('GET', '/releases/beta.yml', res);
    expect(res.statusCode).toBe(404);
    expect(res.headers['Cache-Control']).toBeUndefined();
  });

  test('a directory named like an allowed file is 404', async () => {
    fs.mkdirSync(pathMod.join(dir, 'dir.yml'));
    const res = fakeRes();
    await handler.serve('GET', '/releases/dir.yml', res);
    expect(res.statusCode).toBe(404);
  });

  test('traversal attempt never reads outside the releases dir', async () => {
    fs.writeFileSync(pathMod.join(pathMod.dirname(dir), 'leak.yml'), 'SECRET');
    const res = fakeRes();
    await handler.serve('GET', '/releases/..%2Fleak.yml', res);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('SECRET');
    fs.rmSync(pathMod.join(pathMod.dirname(dir), 'leak.yml'));
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js
```

Expected: FAIL on `createReleaseServer is not a function` (the helpers from Task 1 still pass).

- [ ] **Step 3: Implement the handler**

In `orchestrator/release-static.js`, add above `module.exports`:

```js
function sendJsonError(res, status, allow) {
  const headers = { 'Content-Type': 'application/json' };
  if (allow) headers.Allow = allow;
  res.writeHead(status, headers);
  res.end(JSON.stringify({ error: status === 405 ? 'method not allowed' : 'not found' }));
}

function createReleaseServer({ releasesDir }) {
  async function serve(method, pathname, res) {
    if (method !== 'GET' && method !== 'HEAD') {
      return sendJsonError(res, 405, 'GET, HEAD');
    }
    const r = resolveReleasePath(releasesDir, pathname);
    if (!r.ok) {
      return sendJsonError(res, r.status);
    }
    let st;
    try {
      st = await fs.promises.stat(r.filePath);
    } catch (_) {
      return sendJsonError(res, 404);
    }
    if (!st.isFile()) {
      return sendJsonError(res, 404);
    }
    res.writeHead(200, {
      'Content-Type': contentTypeFor(r.name),
      'Content-Length': st.size,
      'Cache-Control': cacheControlFor(r.name),
    });
    if (method === 'HEAD') {
      return res.end();
    }
    const stream = fs.createReadStream(r.filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
  return { serve };
}
```

Update the `module.exports` line to:

```js
module.exports = { cacheControlFor, contentTypeFor, resolveReleasePath, createReleaseServer, ROUTE_PREFIX, YAML_CACHE, BINARY_CACHE };
```

- [ ] **Step 4: Run and confirm pass**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js
```

Expected: every test PASS, zero failures.

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add orchestrator/release-static.js orchestrator/test/release-static.test.js
git -C E:\repos\AALS commit -m "feat(release): GET/HEAD streaming handler with 405 gate"
```

Add the `Co-Authored-By` attribution line.

---

## Task 3: Wire `/releases/` into the canonical server (TDD)

**Files:**
- Modify: `orchestrator/test/release-static.test.js` (append integration block)
- Modify: `orchestrator/server.js`

- [ ] **Step 1: Append the failing integration test**

Append to `orchestrator/test/release-static.test.js`:

```js
describe('server.js routes /releases/ before the API', () => {
  const { createServer } = require('../server');
  let dir;
  let server;
  let base;
  let apiCalls;

  beforeAll(async () => {
    dir = fs.mkdtempSync(pathMod.join(os.tmpdir(), 'relsrv-'));
    fs.writeFileSync(pathMod.join(dir, 'latest.yml'), 'version: 9.9.9\n');
    fs.writeFileSync(pathMod.join(dir, 'AAL-9.9.9-setup.exe'), 'BIN');
    apiCalls = 0;
    const deps = {
      apiRouter: async () => { apiCalls += 1; return { status: 200, body: { api: true } }; },
      webhookHandler: async () => ({ status: 503, body: {} }),
      releases: createReleaseServer({ releasesDir: dir }),
    };
    server = createServer(deps);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function request(method, p) {
    return new Promise((resolve, reject) => {
      const req = http.request(base + p, { method }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  test('GET latest.yml is served from disk, not the API', async () => {
    const before = apiCalls;
    const r = await request('GET', '/releases/latest.yml');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-cache, must-revalidate');
    expect(r.body).toBe('version: 9.9.9\n');
    expect(apiCalls).toBe(before);
  });

  test('GET installer has immutable cache headers', async () => {
    const r = await request('GET', '/releases/AAL-9.9.9-setup.exe');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });

  test('HEAD installer returns no body', async () => {
    const r = await request('HEAD', '/releases/AAL-9.9.9-setup.exe');
    expect(r.status).toBe(200);
    expect(r.body).toBe('');
  });

  test('encoded traversal does not escape to the filesystem or the API', async () => {
    const r = await request('GET', '/releases/..%2F..%2Fpackage.json');
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('"name"');
  });

  test('POST to a release is 405', async () => {
    const r = await request('POST', '/releases/latest.yml');
    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe('GET, HEAD');
  });

  test('non-release paths still reach the API', async () => {
    const r = await request('GET', '/api/anything');
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ api: true });
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js -t "server.js routes"
```

Expected: FAIL. `GET latest.yml` returns the API JSON (`{"api":true}`) instead of the yml, because `createServer` does not yet route `/releases/`.

- [ ] **Step 3: Wire `server.js`**

In `orchestrator/server.js`:

1. Add this require after `const { executeRun, resumeRun } = require('./index');`. `path` is already imported at the top of the file; do not add it again:

```js
const { createReleaseServer } = require('./release-static');
```

2. In `buildDeps`, replace the final return line:

```js
  return { apiRouter, webhookHandler, tenantStore };
```

with:

```js
  const releases = createReleaseServer({
    releasesDir: env.RELEASES_DIR || path.resolve(__dirname, '..', 'app', 'dist'),
  });

  return { apiRouter, webhookHandler, tenantStore, releases };
```

3. Replace the whole `createServer` function with the following. The release branch runs before the body is buffered and before `dispatch`. Do not add a `readBody` helper; the body is read only for API requests, as before:

```js
function createServer(deps) {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (deps.releases && url.pathname.startsWith('/releases/')) {
      deps.releases.serve(req.method, url.pathname, res).catch(() => {
        if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unhandled' }));
      });
      req.resume();
      return;
    }
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let out;
      try {
        out = await dispatch(
          { method: req.method, path: url.pathname, headers: req.headers, rawBody },
          deps
        );
      } catch (err) {
        out = { status: 500, body: { error: 'unhandled', detail: err.message } };
      }
      res.writeHead(out.status, { 'Content-Type': 'application/json', ...CORS });
      res.end(out.body == null ? '' : JSON.stringify(out.body));
    });
  });
}
```

Use this final shape. It does not require the `readBody` helper; do NOT add `readBody`. `req.resume()` drains any request body for GET/HEAD so the socket is released.

4. Leave `start`, the `require.main` guard, and `module.exports` unchanged.

- [ ] **Step 4: Run and confirm pass**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js
```

Expected: all tests PASS. Then the wider API tests must stay green:

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/api-router.test.js orchestrator/test/loopback.test.js
```

Expected: PASS. If a server-level test fails because `dispatch` behaviour changed, the change is a bug in Step 3; fix server.js, do not edit the old tests.

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add orchestrator/server.js orchestrator/test/release-static.test.js
git -C E:\repos\AALS commit -m "feat(server): serve /releases/ from canonical server before API dispatch"
```

Add the `Co-Authored-By` attribution line.

---

## Task 4: Cloudflare cache rules JSON, apply script, and policy test (TDD)

**Files:**
- Create: `config/cloudflare/releases-cache-rules.json`
- Create: `scripts/apply-cloudflare-release-rules.js`
- Modify: `orchestrator/test/release-static.test.js` (append policy test)

- [ ] **Step 1: Append the failing policy test**

Append to `orchestrator/test/release-static.test.js`:

```js
describe('checked-in Cloudflare cache rules match the origin policy', () => {
  const { loadRules, RULES_PATH } = require('../../scripts/apply-cloudflare-release-rules');

  test('rules file exists and parses', () => {
    expect(fs.existsSync(RULES_PATH)).toBe(true);
    const doc = loadRules();
    expect(Array.isArray(doc.rules)).toBe(true);
    expect(doc.rules.length).toBe(2);
  });

  test('yml rule bypasses the edge cache', () => {
    const yml = loadRules().rules.find((r) => /\.yml/.test(r.expression));
    expect(yml).toBeDefined();
    expect(yml.action).toBe('set_cache_settings');
    expect(yml.action_parameters.cache).toBe(false);
    expect(yml.expression).toContain('/releases/');
    expect(yml.expression).toContain('greensidegaming.org');
  });

  test('binary rule caches one year at edge and in browser', () => {
    const bin = loadRules().rules.find((r) => /\.exe/.test(r.expression));
    expect(bin).toBeDefined();
    expect(bin.action_parameters.cache).toBe(true);
    expect(bin.action_parameters.edge_ttl).toEqual({ mode: 'override_origin', default: 31536000 });
    expect(bin.action_parameters.browser_ttl).toEqual({ mode: 'override_origin', default: 31536000 });
    for (const ext of ['.exe', '.dmg', '.zip', '.blockmap']) {
      expect(bin.expression).toContain(`ends_with(http.request.uri.path, "${ext}")`);
    }
  });

  test('edge TTL equals the origin max-age in the header policy', () => {
    const bin = loadRules().rules.find((r) => /\.exe/.test(r.expression));
    expect(bin.action_parameters.edge_ttl.default).toBe(31536000);
    expect(cacheControlFor('x.exe')).toContain('max-age=31536000');
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js -t "Cloudflare"
```

Expected: FAIL with `Cannot find module '../../scripts/apply-cloudflare-release-rules'`.

- [ ] **Step 3: Create the rules JSON**

Create `config/cloudflare/releases-cache-rules.json` with exactly this content:

```json
{
  "rules": [
    {
      "description": "greensidegaming releases: feeds bypass edge cache",
      "expression": "(http.host eq \"greensidegaming.org\" and starts_with(http.request.uri.path, \"/releases/\") and ends_with(http.request.uri.path, \".yml\"))",
      "action": "set_cache_settings",
      "action_parameters": {
        "cache": false
      },
      "enabled": true
    },
    {
      "description": "greensidegaming releases: versioned binaries cache one year at edge and browser",
      "expression": "(http.host eq \"greensidegaming.org\" and starts_with(http.request.uri.path, \"/releases/\") and (ends_with(http.request.uri.path, \".exe\") or ends_with(http.request.uri.path, \".dmg\") or ends_with(http.request.uri.path, \".zip\") or ends_with(http.request.uri.path, \".blockmap\")))",
      "action": "set_cache_settings",
      "action_parameters": {
        "cache": true,
        "edge_ttl": {
          "mode": "override_origin",
          "default": 31536000
        },
        "browser_ttl": {
          "mode": "override_origin",
          "default": 31536000
        }
      },
      "enabled": true
    }
  ]
}
```

- [ ] **Step 4: Create the apply script**

Create `scripts/apply-cloudflare-release-rules.js` with exactly this content:

```js
#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const RULES_PATH = path.resolve(__dirname, '..', 'config', 'cloudflare', 'releases-cache-rules.json');

function loadRules(file = RULES_PATH) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!doc || !Array.isArray(doc.rules) || doc.rules.length === 0) {
    throw new Error(`no rules in ${file}`);
  }
  return doc;
}

async function main(argv) {
  const apply = argv.includes('--apply');
  const doc = loadRules();
  if (!apply) {
    console.log(JSON.stringify(doc, null, 2));
    console.log('dry run: nothing sent. Re-run with --apply and env CF_ZONE_ID and CF_API_TOKEN.');
    return 0;
  }
  const zone = process.env.CF_ZONE_ID;
  const token = process.env.CF_API_TOKEN;
  if (!zone || !token) {
    console.error('CF_ZONE_ID and CF_API_TOKEN are required for --apply');
    return 2;
  }
  const url = `https://api.cloudflare.com/client/v4/zones/${zone}/rulesets/phases/http_request_cache_settings/entrypoint`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(doc),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success !== true) {
    console.error(JSON.stringify(body.errors || body));
    return 1;
  }
  console.log('cache rules applied to zone entrypoint');
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => { console.error(err.message); process.exitCode = 1; }
  );
}

module.exports = { loadRules, RULES_PATH };
```

Note for the deploy doc (Task 8): the PUT replaces the entire `http_request_cache_settings` entrypoint ruleset on the zone. Any existing cache rules on that zone must be merged into the JSON first. The GET of the same URL shows the current rules.

- [ ] **Step 5: Run and confirm pass**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/release-static.test.js
node E:\repos\AALS\scripts\apply-cloudflare-release-rules.js
```

Expected: Jest all PASS. The script prints the JSON and `dry run: nothing sent.` and exits 0.

- [ ] **Step 6: Commit**

```powershell
git -C E:\repos\AALS add config/cloudflare/releases-cache-rules.json scripts/apply-cloudflare-release-rules.js orchestrator/test/release-static.test.js
git -C E:\repos\AALS commit -m "feat(release): checked-in Cloudflare cache rules with policy test"
```

Add the `Co-Authored-By` attribution line.

---

## Task 5: Feed validation in upload-release (TDD)

**Files:**
- Create: `orchestrator/test/upload-release.test.js`
- Create: `scripts/upload-release.js`

- [ ] **Step 1: Write the failing feed-validation tests**

Create `orchestrator/test/upload-release.test.js` with exactly this content:

```js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const yaml = require('js-yaml');
const { sha512Base64, validateFeed, planUpload, applyUpload, parseArgs, main } = require('../../scripts/upload-release');

const VERSION = '1.4.2';
const EXE = 'AAL-1.4.2-setup.exe';
const EXE_BYTES = Buffer.from('fake installer bytes');

function feedFor(dir, { feedName = 'latest.yml', version = VERSION, files } = {}) {
  const entries = files || [
    { url: EXE, sha512: sha512Base64(EXE_BYTES), size: EXE_BYTES.length },
  ];
  const doc = {
    version,
    files: entries,
    path: entries[0].url,
    sha512: entries[0].sha512,
    releaseDate: '2026-12-17T00:00:00.000Z',
  };
  const text = yaml.dump(doc);
  fs.writeFileSync(path.join(dir, feedName), text);
  return text;
}

describe('validateFeed', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upl-'));
    fs.writeFileSync(path.join(dir, EXE), EXE_BYTES);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('accepts a feed whose installer matches sha512 and size', () => {
    const text = feedFor(dir);
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.files).toEqual([EXE]);
  });

  test('rejects a sha512 mismatch', () => {
    const text = feedFor(dir, { files: [{ url: EXE, sha512: 'AAAA', size: EXE_BYTES.length }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/sha512 mismatch for AAL-1.4.2-setup.exe/);
  });

  test('rejects a size mismatch', () => {
    const text = feedFor(dir, { files: [{ url: EXE, sha512: sha512Base64(EXE_BYTES), size: 1 }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/size mismatch/);
  });

  test('rejects an installer referenced by the feed but absent on disk', () => {
    const text = feedFor(dir, { files: [{ url: 'AAL-1.4.2-mac.zip', sha512: 'x', size: 1 }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/AAL-1.4.2-mac.zip missing from artifacts dir/);
  });

  test('rejects a url that is not a bare filename (traversal and subdirs)', () => {
    for (const bad of ['../evil.exe', 'sub/evil.exe', 'sub\\evil.exe', '..']) {
      const text = feedFor(dir, { files: [{ url: bad, sha512: 'x', size: 1 }] });
      const r = validateFeed('latest.yml', text, dir);
      expect(r.ok).toBe(false);
      expect(r.errors.join('\n')).toMatch(/bare filename/);
    }
  });

  test('rejects a non-installer extension', () => {
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const text = feedFor(dir, { files: [{ url: 'notes.txt', sha512: sha512Base64(Buffer.from('x')), size: 1 }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/is not an installer/);
  });

  test('rejects an installer whose name lacks the feed version (immutable caching)', () => {
    fs.writeFileSync(path.join(dir, 'AAL-setup.exe'), EXE_BYTES);
    const text = feedFor(dir, { files: [{ url: 'AAL-setup.exe', sha512: sha512Base64(EXE_BYTES), size: EXE_BYTES.length }] });
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/not versioned with 1.4.2/);
  });

  test('rejects a feed with no version or no files', () => {
    const r = validateFeed('latest.yml', 'files: []\n', dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/missing version/);
    expect(r.errors.join('\n')).toMatch(/no files listed/);
  });

  test('rejects invalid YAML without throwing', () => {
    const r = validateFeed('latest.yml', 'version: [unclosed', dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/invalid YAML/);
  });

  test('includes a blockmap beside the installer when present', () => {
    fs.writeFileSync(path.join(dir, `${EXE}.blockmap`), 'bm');
    const text = feedFor(dir);
    const r = validateFeed('latest.yml', text, dir);
    expect(r.ok).toBe(true);
    expect(r.files).toEqual([EXE, `${EXE}.blockmap`]);
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/upload-release.test.js
```

Expected: FAIL with `Cannot find module '../../scripts/upload-release'`.

- [ ] **Step 3: Implement the validator (first half of the CLI file)**

Create `scripts/upload-release.js` with exactly this content:

```js
#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const yaml = require('js-yaml');

const CHANNEL_FEEDS = {
  latest: ['latest.yml', 'latest-mac.yml'],
  beta: ['beta.yml', 'beta-mac.yml'],
};
const PRIMARY_FEED = { latest: 'latest.yml', beta: 'beta.yml' };
const INSTALLER_EXTS = new Set(['.exe', '.dmg', '.zip']);

function sha512Base64(buf) {
  return crypto.createHash('sha512').update(buf).digest('base64');
}

function isBareFilename(name) {
  return typeof name === 'string'
    && name.length > 0
    && name !== '.'
    && name !== '..'
    && !name.includes('\\')
    && path.posix.basename(name) === name;
}

function feedEntries(doc) {
  if (Array.isArray(doc.files) && doc.files.length > 0) return doc.files;
  if (doc.path) return [{ url: doc.path, sha512: doc.sha512, size: doc.size }];
  return [];
}

function validateFeed(feedName, feedText, artifactsDir) {
  const errors = [];
  const files = [];
  let doc;
  try {
    doc = yaml.load(feedText);
  } catch (err) {
    return { ok: false, errors: [`${feedName}: invalid YAML: ${err.message}`], files };
  }
  if (!doc || typeof doc !== 'object') {
    return { ok: false, errors: [`${feedName}: not a mapping`], files };
  }
  if (typeof doc.version !== 'string' || doc.version.length === 0) {
    errors.push(`${feedName}: missing version`);
  }
  const entries = feedEntries(doc);
  if (entries.length === 0) {
    errors.push(`${feedName}: no files listed`);
  }
  for (const entry of entries) {
    const url = entry && entry.url;
    if (!isBareFilename(url)) {
      errors.push(`${feedName}: url must be a bare filename, got ${JSON.stringify(url)}`);
      continue;
    }
    if (!INSTALLER_EXTS.has(path.extname(url).toLowerCase())) {
      errors.push(`${feedName}: ${url} is not an installer (.exe .dmg .zip)`);
      continue;
    }
    if (doc.version && !url.includes(doc.version)) {
      errors.push(`${feedName}: ${url} is not versioned with ${doc.version} (immutable caching requires version in name)`);
    }
    let buf;
    try {
      buf = fs.readFileSync(path.join(artifactsDir, url));
    } catch (_) {
      errors.push(`${feedName}: ${url} missing from artifacts dir`);
      continue;
    }
    if (sha512Base64(buf) !== entry.sha512) {
      errors.push(`${feedName}: sha512 mismatch for ${url}`);
    }
    if (entry.size !== undefined && Number(entry.size) !== buf.length) {
      errors.push(`${feedName}: size mismatch for ${url}`);
    }
    files.push(url);
    const blockmap = `${url}.blockmap`;
    if (fs.existsSync(path.join(artifactsDir, blockmap))) files.push(blockmap);
  }
  return { ok: errors.length === 0, errors, files };
}

module.exports = { CHANNEL_FEEDS, PRIMARY_FEED, sha512Base64, validateFeed };
```

- [ ] **Step 4: Run and confirm pass**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/upload-release.test.js
```

Expected: all `validateFeed` tests PASS.

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add scripts/upload-release.js orchestrator/test/upload-release.test.js
git -C E:\repos\AALS commit -m "feat(release): validate electron-builder feed against artifacts (sha512, size, names)"
```

Add the `Co-Authored-By` attribution line.

---

## Task 6: Plan, apply, and CLI for upload-release (TDD)

**Files:**
- Modify: `orchestrator/test/upload-release.test.js` (append)
- Modify: `scripts/upload-release.js` (append plan/apply/CLI)

- [ ] **Step 1: Append failing tests for planUpload, applyUpload, parseArgs, main**

Append to `orchestrator/test/upload-release.test.js`:

```js
describe('planUpload / applyUpload / CLI', () => {
  let art;
  let rel;
  beforeEach(() => {
    art = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'));
    rel = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
    fs.writeFileSync(path.join(art, EXE), EXE_BYTES);
    fs.writeFileSync(path.join(art, `${EXE}.blockmap`), 'bm');
    feedFor(art);
  });
  afterEach(() => {
    fs.rmSync(art, { recursive: true, force: true });
    fs.rmSync(rel, { recursive: true, force: true });
  });

  test('plan lists binaries first and the feed yml last', () => {
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(true);
    expect(plan.ops.map((o) => o.name)).toEqual([EXE, `${EXE}.blockmap`, 'latest.yml']);
  });

  test('missing primary feed is an error', () => {
    fs.rmSync(path.join(art, 'latest.yml'));
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(false);
    expect(plan.errors.join('\n')).toMatch(/latest.yml not found/);
  });

  test('unknown channel is an error', () => {
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'nightly' });
    expect(plan.ok).toBe(false);
    expect(plan.errors.join('\n')).toMatch(/unknown channel/);
  });

  test('an existing versioned binary with different bytes is a conflict', () => {
    fs.writeFileSync(path.join(rel, EXE), 'DIFFERENT');
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(false);
    expect(plan.errors.join('\n')).toMatch(/different content/);
  });

  test('a corrupt artifact blocks the whole plan (no partial publish)', () => {
    fs.writeFileSync(path.join(art, EXE), 'tampered');
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(plan.ok).toBe(false);
    expect(plan.ops).toEqual([]);
  });

  test('apply copies every file and is idempotent on re-run', () => {
    const plan = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    applyUpload(plan.ops, rel);
    expect(fs.readFileSync(path.join(rel, EXE)).equals(EXE_BYTES)).toBe(true);
    expect(fs.existsSync(path.join(rel, 'latest.yml'))).toBe(true);
    expect(fs.readdirSync(rel).filter((n) => n.includes('.tmp-'))).toEqual([]);
    const again = planUpload({ artifactsDir: art, releasesDir: rel, channel: 'latest' });
    expect(again.ok).toBe(true);
    applyUpload(again.ops, rel);
    expect(fs.readdirSync(rel).sort()).toEqual([EXE, `${EXE}.blockmap`, 'latest.yml'].sort());
  });

  test('parseArgs reads flags and defaults to dry run', () => {
    const a = parseArgs(['--artifacts', 'x', '--channel', 'beta']);
    expect(a).toEqual({ apply: false, artifacts: 'x', channel: 'beta' });
    expect(parseArgs(['--apply']).apply).toBe(true);
    expect(() => parseArgs(['--bogus'])).toThrow(/unknown argument/);
  });

  test('main without required flags exits 2', () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(main([])).toBe(2);
    errSpy.mockRestore();
  });

  test('main dry run exits 0 and copies nothing', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const code = main(['--artifacts', art, '--channel', 'latest', '--releases', rel]);
    logSpy.mockRestore();
    expect(code).toBe(0);
    expect(fs.readdirSync(rel)).toEqual([]);
  });

  test('main with --apply publishes and exits 0; a tampered artifact exits 1', () => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(main(['--artifacts', art, '--channel', 'latest', '--releases', rel, '--apply'])).toBe(0);
    fs.writeFileSync(path.join(art, EXE), 'tampered');
    expect(main(['--artifacts', art, '--channel', 'latest', '--releases', rel, '--apply'])).toBe(1);
    logSpy.mockRestore();
    errSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run and confirm failure**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/upload-release.test.js
```

Expected: FAIL on `planUpload is not a function` (the validateFeed tests still pass).

- [ ] **Step 3: Implement plan, apply, CLI**

In `scripts/upload-release.js`, replace the final `module.exports = ...` line with the following block (keep everything above it):

```js
function planUpload({ artifactsDir, releasesDir, channel }) {
  const feeds = CHANNEL_FEEDS[channel];
  if (!feeds) {
    return { ok: false, errors: [`unknown channel ${channel}`], ops: [] };
  }
  const errors = [];
  const binaryOps = [];
  const feedOps = [];
  const seen = new Set();
  const present = feeds.filter((f) => fs.existsSync(path.join(artifactsDir, f)));
  if (!present.includes(PRIMARY_FEED[channel])) {
    errors.push(`${PRIMARY_FEED[channel]} not found in ${artifactsDir}`);
  }
  for (const feed of present) {
    const text = fs.readFileSync(path.join(artifactsDir, feed), 'utf8');
    const v = validateFeed(feed, text, artifactsDir);
    errors.push(...v.errors);
    if (!v.ok) continue;
    for (const name of v.files) {
      if (seen.has(name)) continue;
      seen.add(name);
      const from = path.join(artifactsDir, name);
      const to = path.join(releasesDir, name);
      if (fs.existsSync(to) && sha512Base64(fs.readFileSync(to)) !== sha512Base64(fs.readFileSync(from))) {
        errors.push(`${name} already exists in releases dir with different content (versioned binaries are immutable)`);
        continue;
      }
      binaryOps.push({ name, from, to });
    }
    feedOps.push({ name: feed, from: path.join(artifactsDir, feed), to: path.join(releasesDir, feed) });
  }
  if (errors.length > 0) {
    return { ok: false, errors, ops: [] };
  }
  return { ok: true, errors: [], ops: [...binaryOps, ...feedOps] };
}

function applyUpload(ops, releasesDir) {
  fs.mkdirSync(releasesDir, { recursive: true });
  for (const op of ops) {
    if (fs.existsSync(op.to) && sha512Base64(fs.readFileSync(op.to)) === sha512Base64(fs.readFileSync(op.from))) {
      continue;
    }
    const tmp = `${op.to}.tmp-${process.pid}`;
    fs.copyFileSync(op.from, tmp);
    fs.renameSync(tmp, op.to);
  }
}

function parseArgs(argv) {
  const out = { apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--artifacts') out.artifacts = argv[++i];
    else if (a === '--channel') out.channel = argv[++i];
    else if (a === '--releases') out.releases = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args.artifacts || !args.channel) {
    console.error('usage: upload-release.js --artifacts <dir> --channel latest|beta [--releases <dir>] [--apply]');
    return 2;
  }
  const artifactsDir = path.resolve(args.artifacts);
  const releasesDir = path.resolve(args.releases || process.env.RELEASES_DIR || path.join(__dirname, '..', 'app', 'dist'));
  const plan = planUpload({ artifactsDir, releasesDir, channel: args.channel });
  if (!plan.ok) {
    for (const e of plan.errors) console.error(`ERROR ${e}`);
    return 1;
  }
  for (const op of plan.ops) {
    console.log(`${args.apply ? 'copy' : 'would copy'} ${op.name} -> ${op.to}`);
  }
  if (!args.apply) {
    console.log('dry run: nothing copied. Re-run with --apply to publish.');
    return 0;
  }
  applyUpload(plan.ops, releasesDir);
  console.log(`published ${plan.ops.length} files to ${releasesDir}`);
  return 0;
}

module.exports = { CHANNEL_FEEDS, PRIMARY_FEED, sha512Base64, validateFeed, planUpload, applyUpload, parseArgs, main };

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}
```

Note: the earlier `module.exports` line from Step 3 of Task 5 is replaced by this block, so there is exactly one `module.exports` in the file.

- [ ] **Step 4: Run and confirm pass**

```powershell
npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/upload-release.test.js
```

Expected: every test PASS. Then a smoke check against a throwaway directory:

```powershell
node E:\repos\AALS\scripts\upload-release.js --artifacts E:\repos\AALS\app\dist --channel latest --releases E:\claude-tmp\claude\s\927604448525\scratchpad\rel-check
```

Expected: exit code 1 with `ERROR latest.yml not found in ...` if `app/dist` has no feed (a valid outcome: nothing is copied). Confirm the scratchpad path was not created with files.

- [ ] **Step 5: Commit**

```powershell
git -C E:\repos\AALS add scripts/upload-release.js orchestrator/test/upload-release.test.js
git -C E:\repos\AALS commit -m "feat(release): plan/apply publish with immutable-binary conflict check and CLI"
```

Add the `Co-Authored-By` attribution line.

---

## Task 7: package.json scripts and full suite

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Add scripts**

In `package.json` `"scripts"`, add these two entries (keep the existing entries; insert after the `"test"` entry and keep commas valid):

```json
    "release:upload": "node scripts/upload-release.js",
    "cf:release-rules": "node scripts/apply-cloudflare-release-rules.js",
```

Validate the JSON parses:

```powershell
node -e "JSON.parse(require('fs').readFileSync('E:/repos/AALS/package.json','utf8')); console.log('package.json ok')"
```

Expected: `package.json ok`.

- [ ] **Step 2: Run the full suite**

```powershell
npm --prefix E:\repos\AALS test -- --silent
```

Expected: all suites pass, including the new `release-static.test.js` and `upload-release.test.js`. Record the `Tests:` line. Any failure in a pre-existing suite means a regression: fix the code, not the test.

- [ ] **Step 3: Check encoding (ASCII only) in every touched file**

```powershell
Select-String -Path E:\repos\AALS\orchestrator\release-static.js,E:\repos\AALS\orchestrator\server.js,E:\repos\AALS\scripts\upload-release.js,E:\repos\AALS\scripts\apply-cloudflare-release-rules.js,E:\repos\AALS\config\cloudflare\releases-cache-rules.json,E:\repos\AALS\orchestrator\test\release-static.test.js,E:\repos\AALS\orchestrator\test\upload-release.test.js,E:\repos\AALS\package.json -Pattern "[^\x00-\x7F]"
```

Expected: no output. Any match must be replaced with ASCII before committing.

- [ ] **Step 4: Commit**

```powershell
git -C E:\repos\AALS add package.json
git -C E:\repos\AALS commit -m "chore(release): npm scripts for upload and Cloudflare rules"
```

Add the `Co-Authored-By` attribution line.

---

## Task 8: Deploy note and render.yaml env contract

**Files:**
- Create: `docs/deploy/releases-cloudflare.md`
- Modify: `render.yaml` only if s4 has not already added `RELEASES_DIR` (check first)

- [ ] **Step 1: Check render.yaml**

```powershell
Select-String -Path E:\repos\AALS\render.yaml -Pattern "RELEASES_DIR","mountPath"
```

Expected: `mountPath: /data` present. If `RELEASES_DIR` is present, skip the edit in Step 2. If absent and s4 is merged, add this env entry under `envVars` (match the existing indentation of the file):

```yaml
      - key: RELEASES_DIR
        value: /data/releases
```

Then re-run the s4 deploy-config test (`npx --prefix E:\repos\AALS jest --rootDir E:\repos\AALS orchestrator/test/deploy-config.test.js`). Expected: PASS. If that test pins the env list exactly, add the key to its expectation in the same commit.

- [ ] **Step 2: Write the deploy note**

Create `docs/deploy/releases-cloudflare.md` with this content (ASCII only):

```markdown
# Releases: update feed and Cloudflare rules

Scope: the Electron update feed served by `orchestrator/server.js` at
`https://greensidegaming.org/releases/<file>`.

## Layout

| Item | Value |
|------|-------|
| Feed files | `latest.yml`, `latest-mac.yml` (stable); `beta.yml`, `beta-mac.yml` (beta) |
| Installers | `.exe`, `.dmg`, `.zip`, each with version in the name, plus `.blockmap` |
| Origin directory | env `RELEASES_DIR`; production `/data/releases` on the Render persistent disk; local default `app/dist` |
| Methods | GET and HEAD only; others return 405 |

## Cache policy

- `*.yml`: origin `Cache-Control: no-cache, must-revalidate`; Cloudflare bypasses the edge cache.
- Versioned binaries and blockmaps: origin `Cache-Control: public, max-age=31536000, immutable`; Cloudflare caches with edge TTL 1 year (override origin).
- Versioned names mean a new release never collides with an old cached binary. The publish script refuses to overwrite a binary with different bytes.
- Cloudflare caches individual files up to a size limit that depends on the plan (512 MB on Free, Pro and Business at time of writing). Confirm the largest installer is under the limit before relying on edge caching; larger files are still served from origin.

## Release flow

1. Build installers with electron-builder into a clean artifacts directory (signed per s6 signing-notarization).
2. Dry run: `npm run release:upload -- --artifacts <dir> --channel latest` (or `beta`). Read the plan. Exit 1 means a feed does not match the files on disk.
3. Publish: add `--apply`. The script copies binaries and blockmaps first and the feed yml last, so the feed never points at a missing file. Writes use a temp file then rename.
4. Verify: `curl -I https://greensidegaming.org/releases/latest.yml` shows `cache-control: no-cache, must-revalidate`; `curl -I https://greensidegaming.org/releases/<installer>` shows `immutable`.

## Cloudflare rules (owner confirms at deploy time)

Production sits behind the Cloudflare proxy. This section applies only if the proxy is on for greensidegaming.org.

1. Dry run: `npm run cf:release-rules` prints `config/cloudflare/releases-cache-rules.json`.
2. Read the zone's current `http_request_cache_settings` entrypoint ruleset (GET on the same API URL as the script) and merge any existing rules into the JSON first. The apply step is a PUT that replaces the whole phase ruleset.
3. Apply: set `CF_ZONE_ID` and `CF_API_TOKEN` (token scope: Zone Rulesets Edit for this zone only), then `npm run cf:release-rules -- --apply`.
4. Purge the edge cache for `/releases/latest.yml` and the beta feed after any feed change if an older copy was cached before the rule existed.

## Owner items to confirm at deploy

- Cloudflare proxy is enabled for greensidegaming.org (and the origin is the Render service).
- Zone ID and an API token scoped to that zone exist; the token is stored only in the deployment secret store, never in the repo.
- Whether the beta channel is published publicly at launch.
- Publish target stays the Render disk; Cloudflare R2 is not in use.
```

- [ ] **Step 3: Verify ASCII and commit**

```powershell
Select-String -Path E:\repos\AALS\docs\deploy\releases-cloudflare.md -Pattern "[^\x00-\x7F]"
git -C E:\repos\AALS add docs/deploy/releases-cloudflare.md
git -C E:\repos\AALS commit -m "docs(release): feed layout, cache policy, publish and Cloudflare steps"
```

Expected: the `Select-String` prints nothing. Commit with the `Co-Authored-By` attribution line. If `render.yaml` was edited in Step 1, add it to the same commit with `git -C E:\repos\AALS add render.yaml`.

---

## Task 9: Final verification before handing off

**Files:** none modified.

- [ ] **Step 1: Full suite**

```powershell
npm --prefix E:\repos\AALS test -- --silent
```

Expected: all suites pass. Record the `Tests:` line.

- [ ] **Step 2: End-to-end local serve check**

Start the canonical server against a temp releases dir and fetch the feed. Use a scratchpad path for the releases directory:

```powershell
$rel = "E:\claude-tmp\claude\s\927604448525\scratchpad\rel-e2e"
New-Item -ItemType Directory -Force -Path $rel | Out-Null
Set-Content -Path "$rel\latest.yml" -Value "version: 0.0.1"
$p = Start-Process node -ArgumentList "E:\repos\AALS\orchestrator\server.js" -PassThru -Environment @{ PORT = "18080"; RELEASES_DIR = $rel; JWT_SECRET = "local-check-secret-32-bytes-long-xx" } -WindowStyle Hidden
Start-Sleep -Seconds 2
Invoke-WebRequest -Method Head -Uri http://127.0.0.1:18080/releases/latest.yml -UseBasicParsing | Select-Object StatusCode, @{n='cc';e={$_.Headers['Cache-Control']}}
Invoke-WebRequest -Method Post -Uri http://127.0.0.1:18080/releases/latest.yml -UseBasicParsing -ErrorAction SilentlyContinue | Select-Object -ExpandProperty StatusCode
Stop-Process -Id $p.Id
```

Expected: HEAD prints `200` and `no-cache, must-revalidate`; POST prints `405`. The server process is stopped by the last line. Note: `Start-Process -Environment` requires PowerShell 7.4+; if unsupported, set `$env:` variables in a child shell instead and report that.

- [ ] **Step 3: Hand-off notes**

Report to the coordinator: the commit list on `feat/s6-feed-server-publish`, the Jest summary line, and the owner items from the deploy note.

---

## Self-review

- Spec coverage: release route under configurable dir (Task 2, `RELEASES_DIR`); `latest.yml`, `latest-mac.yml`, `beta.yml`, `beta-mac.yml`, `.exe`/`.dmg`/`.zip`, `.blockmap` MIME types (Task 1); `Cache-Control` split (Tasks 1, 2, 3); traversal rejection with resolve-prefix check (Tasks 1, 2, 3); GET/HEAD only (Task 2, 3); Cloudflare cache rules JSON and deploy note (Tasks 4, 8); `scripts/upload-release.js` sha512 validation (Tasks 5, 6); tests for header selection, traversal, sha512 (Tasks 1-6); server.js canonical wiring (Task 3); s1/s4 seams (Task 0, seam table).
- Placeholder scan: no TBD; the only conditional steps (render.yaml env, deploy-config test) state the exact condition and action.
- Type/name consistency: `createReleaseServer({releasesDir})` returns `{serve(method, pathname, res)}` used identically in Tasks 2 and 3; `planUpload` returns `{ok, errors, ops}` used identically in Tasks 6 and CLI; `RULES_PATH` and `loadRules` exported from the apply script and used by Task 4 test.
- Known deviation from the parent task text: releases are not copied into the Docker image (see Decision). The `Dockerfile COPY of release dir` input is therefore dropped; s4 must not add one.
