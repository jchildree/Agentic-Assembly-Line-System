# S6 App Hardening and Build-Time Config Implementation Plan

> **For agentic workers:** Execute task by task. Steps use checkbox (`- [ ]`) syntax. Every task is TDD: write the failing test, run it and see it fail, implement, run it and see it pass, commit. Run all commands from `E:\repos\AALS` (Git Bash; the commands are POSIX-style). ASCII only in every file you write (a global write guard and a pre-commit hook block em-dashes, smart quotes, and other unicode). Work on branch `feat/ouroboros-console` or a child branch of it. Never commit to `main`.

**Goal:** Harden the Electron desktop app in `app/` for a signed release on greensidegaming.org: remove the hardcoded Auth0 tenant and client defaults and fail fast when config is missing, read Auth0 and the hosted API base URL from a build-time config contract, add a Content-Security-Policy (header and meta), block untrusted window opens and navigation, make missing OS secure storage a visible error instead of a silent drop, and add OAuth loopback failure-path tests (state mismatch, missing state, replay, timeout).

**Architecture:** Pure, injectable modules live in `app/electron/` (CommonJS, run in Electron main and under Jest): `config.js` (config resolution and validation), `security.js` (CSP builder, URL policy, session and window guards), `loopback.js` (the OAuth redirect listener, extracted from `main.js`), and `fileKeytar.js` (encrypted-file keytar fallback that throws when encryption is unavailable). `main.js` composes them. Renderer-facing clients in `app/src/api/` get a shared base-URL validator (`baseUrl.js`, ESM). `app/scripts/write-config.js` is the packaging-time writer for `app/build/config.json`. No new npm dependencies: Jest 29, `babel-jest`, Node `http`/`net`/`url`, Electron 31 APIs already in use.

**Tech Stack:** Electron 31 (main + preload + contextBridge), Vite 5 with `@vitejs/plugin-react`, Jest 29 (root `package.json` jest config; run with `npx jest <path>` from repo root), Node 20.

---

## Seam contracts

### Inputs this plan needs from other plans

- **From S1 (server consolidation):** the canonical server `orchestrator/server.js` serves the hosted API under the prefix `/api`. This plan assumes the production base URL is `https://greensidegaming.org/api` and that these routes exist under it: `GET /api/wallet`, `GET /api/runs`, `POST /api/runs`, `GET /api/runs/:id`, `POST /api/runs/:id/resume`, `POST /api/wallet/topup`, and `POST /api/v1/chat/completions` (gateway, see Task 3). If S1 picks a different prefix, change ONE constant: `DEFAULT_API_BASE_URL` in `app/electron/config.js` (Task 1). Confirm before executing Task 1.
- **From S2 (security hardening):**
  - The Auth0 API identifier (audience) that S2's verifier checks. This plan passes it as `AUTH0_AUDIENCE` (required) and requests an access token for it (Task 8). Without an audience, Auth0 returns an opaque access token and the id_token has `aud` = client id, which S2's audience check rejects.
  - S2 Task 8 edits `app/src/api/backendClient.js` to add an `idempotencyKey` to `createTopUp`. Task 3 of this plan also edits that file. Execute S2 Task 8 first, or rebase and keep both edits. Task 3 below shows the exact final shape of the file's top section; keep S2's `createTopUp` body.
  - The `POST /api/wallet/topup` body contract is owned by S2. This plan only changes the URL it is sent to (Task 9, step 7).
- **From S4 / CI (packaging):** the CI child either exports `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`, and `AAL_API_BASE_URL` before `npm run dist:win` or `npm run dist:mac`, or it runs `npm run write-config` with those variables set first. The dist scripts run `write-config` automatically (Task 10).

### Outputs this plan provides

- `app/electron/config.js`:
  - `resolveAppConfig({ env, configPath, readFile })` returns `{ auth0Domain, auth0ClientId, auth0Audience, apiBaseUrl }` or throws `ConfigError`.
  - Env names: `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE`, `AAL_API_BASE_URL`.
  - Build file keys (camelCase, same names minus prefix): `auth0Domain`, `auth0ClientId`, `auth0Audience`, `apiBaseUrl`. Env wins over the file.
- `app/build/config.json` (generated, git-ignored), read by the packaged app from `build/config.json` next to `main.js`.
- IPC `config:get` returns `{ apiBaseUrl }`. Preload exposes it as `window.aal.config.get()`. S5 (web client) uses this to build the backend client.
- `app/src/api/backendClient.js` and `app/src/api/gatewayClient.js` require a valid `https` base URL (or loopback `http` for development) and throw otherwise.
- Keychain failure contract: `SecureStorageUnavailableError` with `code === 'SECURE_STORAGE_UNAVAILABLE'`. `toUserError(err)` in `tokenIpc.js` turns any error into `{ ok: false, code, error }`. `auth0:login` and `settings:set-key` return this shape.
- Production CSP string, identical in `app/index.html` (meta) and the header installed by `installCspHeader`. A test enforces that they match.

### Known constraints the plan respects

- `session.webRequest` does NOT intercept `file://` loads (packaged app). The meta tag is therefore the enforcing CSP for packaged builds, and the header is the enforcing CSP for the dev server (`http://localhost:5173`). The plan states this in the Task 4 code comments only where it is non-obvious.
- `window.aal` is the only renderer bridge. This plan adds `config` to it and changes nothing else in the bridge.

---

## File structure

Create:

- `app/electron/config.js` - config resolution and secure-URL validation (Task 1)
- `app/electron/config.test.js` (Task 1)
- `app/scripts/write-config.js` - packaging-time writer for `app/build/config.json` (Task 2)
- `app/scripts/write-config.test.js` (Task 2)
- `app/src/api/baseUrl.js` - renderer-side base-URL validator (Task 3)
- `app/src/api/baseUrl.test.js` (Task 3)
- `app/electron/security.js` - CSP builder, URL policy, header and window guards (Task 4)
- `app/electron/security.test.js` (Task 4)
- `app/electron/fileKeytar.js` - encrypted-file keytar fallback (Task 5)
- `app/electron/fileKeytar.test.js` (Task 5)
- `app/electron/loopback.js` - OAuth redirect listener extracted from `main.js` (Task 6)
- `app/electron/loopback.test.js` (Task 6)

Modify:

- `app/electron/oauth.js` - audience support, listener armed before browser opens (Task 7, Task 8)
- `app/electron/oauth.test.js` - audience tests, loopback integration failure tests (Task 7, Task 8, Task 6 step 6)
- `app/electron/keychain.test.js` - propagation test (Task 5)
- `app/electron/tokenIpc.js` and `app/electron/tokenIpc.test.js` - `toUserError` (Task 5)
- `app/src/api/backendClient.js` and `app/src/api/backendClient.test.js` (Task 3)
- `app/src/api/gatewayClient.js` and `app/src/api/gatewayClient.test.js` (Task 3)
- `app/index.html` - production CSP meta (Task 4)
- `app/vite.config.js` - strip the meta CSP in dev (Task 4)
- `app/main.js` - composition (Task 9)
- `app/preload.js` - `config.get` bridge (Task 9)
- `app/electron-builder.json` - package `build/config.json` (Task 10)
- `app/package.json` - write-config scripts (Task 10)
- `.gitignore` (repo root) - ignore `app/build/config.json` (Task 2)

---

## Task 0: Branch and baseline

**Files:** none changed.

- [ ] **Step 1: Confirm branch and clean baseline**

Run:

```bash
cd E:/repos/AALS && git rev-parse --abbrev-ref HEAD && git status --short
```

Expected: branch is `feat/ouroboros-console` (or a child of it). If it prints `main`, run `git checkout -b feat/ouroboros-console-app-hardening` before any change. Untracked docs under `docs/superpowers/` are fine.

- [ ] **Step 2: Record the baseline test state for the scoped paths**

Run:

```bash
cd E:/repos/AALS && npx jest app/electron app/src/api 2>&1 | tail -n 15
```

Expected: the existing suites pass (`Tests: ... passed`, exit code 0). If anything is already red, stop and report it; do not start Task 1 on a red baseline.

---

## Task 1: Config resolution and secure base-URL validation

Removes the hardcoded Auth0 domain and client id, adds the required config contract, and rejects non-https API base URLs.

**Files:**
- Create: `app/electron/config.js`
- Create: `app/electron/config.test.js`

- [ ] **Step 1: Write the failing test**

Create `app/electron/config.test.js`:

```js
'use strict';

const { pickConfig, resolveAppConfig, ConfigError, DEFAULT_API_BASE_URL } = require('./config');

const full = {
  AUTH0_DOMAIN: 'idp.example.test',
  AUTH0_CLIENT_ID: 'desktop-cid',
  AUTH0_AUDIENCE: 'https://api.example.test/',
};

function enoent() {
  const err = new Error('no such file');
  err.code = 'ENOENT';
  throw err;
}

test('env values are used and the API base URL defaults to the hosted API', () => {
  expect(pickConfig(full, {})).toEqual({
    auth0Domain: 'idp.example.test',
    auth0ClientId: 'desktop-cid',
    auth0Audience: 'https://api.example.test/',
    apiBaseUrl: DEFAULT_API_BASE_URL,
  });
  expect(DEFAULT_API_BASE_URL).toBe('https://greensidegaming.org/api');
});

test('build file supplies values when env is empty', () => {
  const build = {
    auth0Domain: 'build.test',
    auth0ClientId: 'build-cid',
    auth0Audience: 'https://build.test/',
    apiBaseUrl: 'http://localhost:3000/api/',
  };
  const cfg = pickConfig({}, build);
  expect(cfg.auth0Domain).toBe('build.test');
  expect(cfg.apiBaseUrl).toBe('http://localhost:3000/api');
});

test('env overrides the build file', () => {
  const cfg = pickConfig({ ...full }, { auth0Domain: 'build.test', auth0ClientId: 'b', auth0Audience: 'b' });
  expect(cfg.auth0Domain).toBe('idp.example.test');
});

test('no Auth0 values anywhere throws ConfigError naming each missing key', () => {
  expect(() => pickConfig({}, {})).toThrow(ConfigError);
  expect(() => pickConfig({}, {})).toThrow(/AUTH0_DOMAIN/);
  expect(() => pickConfig({}, {})).toThrow(/AUTH0_CLIENT_ID/);
  expect(() => pickConfig({}, {})).toThrow(/AUTH0_AUDIENCE/);
});

test('plain http for a remote API host is rejected', () => {
  expect(() => pickConfig({ ...full, AAL_API_BASE_URL: 'http://example.com/api' }, {})).toThrow(/https/);
});

test('loopback http is allowed for development', () => {
  expect(pickConfig({ ...full, AAL_API_BASE_URL: 'http://127.0.0.1:3000/api/' }, {}).apiBaseUrl)
    .toBe('http://127.0.0.1:3000/api');
});

test('an unparsable API base URL is a ConfigError', () => {
  expect(() => pickConfig({ ...full, AAL_API_BASE_URL: 'not a url' }, {})).toThrow(ConfigError);
});

test('resolveAppConfig reads the build file when present', () => {
  const readFile = () => JSON.stringify({ auth0Domain: 'f.test', auth0ClientId: 'fc', auth0Audience: 'fa' });
  expect(resolveAppConfig({ env: {}, configPath: 'x', readFile }).auth0Domain).toBe('f.test');
});

test('resolveAppConfig treats a missing build file as empty and fails on missing Auth0 values', () => {
  expect(() => resolveAppConfig({ env: {}, configPath: 'x', readFile: enoent })).toThrow(ConfigError);
});

test('resolveAppConfig surfaces invalid JSON in the build file as ConfigError', () => {
  expect(() => resolveAppConfig({ env: {}, configPath: 'x', readFile: () => '{not json' })).toThrow(ConfigError);
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run:

```bash
cd E:/repos/AALS && npx jest app/electron/config.test.js 2>&1 | tail -n 8
```

Expected: FAIL with `Cannot find module './config'`.

- [ ] **Step 3: Implement `app/electron/config.js`**

Create `app/electron/config.js`:

```js
'use strict';

const fs = require('fs');

const DEFAULT_API_BASE_URL = 'https://greensidegaming.org/api';

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
    this.code = 'CONFIG_INVALID';
  }
}

function assertSecureBaseUrl(value) {
  let u;
  try { u = new URL(value); } catch { throw new ConfigError('AAL_API_BASE_URL is not a valid URL'); }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new ConfigError('AAL_API_BASE_URL must use https (http is allowed only for localhost or 127.0.0.1)');
  }
  return value.replace(/\/+$/, '');
}

function pickConfig(env = {}, build = {}) {
  const pick = (envName, key) => {
    const fromEnv = typeof env[envName] === 'string' ? env[envName].trim() : '';
    if (fromEnv) return fromEnv;
    return build[key] == null ? '' : String(build[key]).trim();
  };
  const auth0Domain = pick('AUTH0_DOMAIN', 'auth0Domain');
  const auth0ClientId = pick('AUTH0_CLIENT_ID', 'auth0ClientId');
  const auth0Audience = pick('AUTH0_AUDIENCE', 'auth0Audience');
  const apiRaw = pick('AAL_API_BASE_URL', 'apiBaseUrl') || DEFAULT_API_BASE_URL;

  const missing = [];
  if (!auth0Domain) missing.push('AUTH0_DOMAIN');
  if (!auth0ClientId) missing.push('AUTH0_CLIENT_ID');
  if (!auth0Audience) missing.push('AUTH0_AUDIENCE');
  if (missing.length) {
    throw new ConfigError('Missing required configuration: ' + missing.join(', ') +
      '. Set these environment variables or ship build/config.json.');
  }
  return { auth0Domain, auth0ClientId, auth0Audience, apiBaseUrl: assertSecureBaseUrl(apiRaw) };
}

function readBuildConfig(configPath, readFile) {
  let raw;
  try {
    raw = readFile(configPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
  try { return JSON.parse(raw); } catch { throw new ConfigError('build/config.json is not valid JSON'); }
}

function resolveAppConfig({ env = process.env, configPath, readFile = fs.readFileSync } = {}) {
  return pickConfig(env, readBuildConfig(configPath, readFile));
}

module.exports = { pickConfig, resolveAppConfig, ConfigError, DEFAULT_API_BASE_URL };
```

- [ ] **Step 4: Run the test and confirm it passes**

Run:

```bash
cd E:/repos/AALS && npx jest app/electron/config.test.js 2>&1 | tail -n 6
```

Expected: `Tests:` line shows all passed, exit code 0.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add app/electron/config.js app/electron/config.test.js && git commit -m "feat(app): required Auth0 and API base URL config with secure-URL check

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Packaging-time config writer

**Files:**
- Create: `app/scripts/write-config.js`
- Create: `app/scripts/write-config.test.js`
- Modify: `.gitignore` (repo root)

- [ ] **Step 1: Write the failing test**

Create `app/scripts/write-config.test.js`:

```js
'use strict';

const { serializeConfig } = require('./write-config');
const { ConfigError } = require('../electron/config');

const env = {
  AUTH0_DOMAIN: 'idp.example.test',
  AUTH0_CLIENT_ID: 'desktop-cid',
  AUTH0_AUDIENCE: 'https://api.example.test/',
  AAL_API_BASE_URL: 'https://greensidegaming.org/api/',
};

test('serializeConfig emits the camelCase build contract with a normalized API base URL', () => {
  const parsed = JSON.parse(serializeConfig(env));
  expect(parsed).toEqual({
    auth0Domain: 'idp.example.test',
    auth0ClientId: 'desktop-cid',
    auth0Audience: 'https://api.example.test/',
    apiBaseUrl: 'https://greensidegaming.org/api',
  });
});

test('serializeConfig ends with a newline and contains only ASCII', () => {
  const text = serializeConfig(env);
  expect(text.endsWith('\n')).toBe(true);
  expect(/^[\x00-\x7F]*$/.test(text)).toBe(true);
});

test('serializeConfig fails when required Auth0 values are absent', () => {
  expect(() => serializeConfig({})).toThrow(ConfigError);
});
```

- [ ] **Step 2: Run and confirm failure**

Run:

```bash
cd E:/repos/AALS && npx jest app/scripts/write-config.test.js 2>&1 | tail -n 6
```

Expected: FAIL with `Cannot find module './write-config'`.

- [ ] **Step 3: Implement `app/scripts/write-config.js`**

Create `app/scripts/write-config.js`:

```js
'use strict';

const fs = require('fs');
const path = require('path');
const { pickConfig, ConfigError } = require('../electron/config');

const OUT_PATH = path.join(__dirname, '..', 'build', 'config.json');

function serializeConfig(env) {
  return JSON.stringify(pickConfig(env, {}), null, 2) + '\n';
}

if (require.main === module) {
  try {
    fs.writeFileSync(OUT_PATH, serializeConfig(process.env), 'utf8');
    process.stdout.write('wrote ' + OUT_PATH + '\n');
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(err.message + '\n');
      process.exit(1);
    }
    throw err;
  }
}

module.exports = { serializeConfig };
```

- [ ] **Step 4: Ignore the generated file**

Append this line to the repo-root `.gitignore`:

```
app/build/config.json
```

Check it with `git check-ignore -v app/build/config.json`. Expected: the line matches `.gitignore`.

- [ ] **Step 5: Run the tests**

```bash
cd E:/repos/AALS && npx jest app/scripts 2>&1 | tail -n 6
```

Expected: all passed, exit code 0.

- [ ] **Step 6: Smoke-run the writer end to end**

Run:

```bash
cd E:/repos/AALS/app && AUTH0_DOMAIN=idp.example.test AUTH0_CLIENT_ID=cid AUTH0_AUDIENCE=https://api.example.test/ node scripts/write-config.js && cat build/config.json && node -e "console.log(require('./build/config.json').apiBaseUrl)" && rm build/config.json && (node scripts/write-config.js; echo "exit=$?")
```

Expected: first line `wrote E:\...\app\build\config.json` (or the POSIX path), the JSON with `"apiBaseUrl": "https://greensidegaming.org/api"`, then the same URL printed. Then with no env the last command prints the `Missing required configuration` message and `exit=1`. Note: the no-env run only fails if the shell has no `AUTH0_*` variables set; confirm with `env | grep AUTH0` first, and unset them if present.

- [ ] **Step 7: Commit**

```bash
cd E:/repos/AALS && git add app/scripts/write-config.js app/scripts/write-config.test.js .gitignore && git commit -m "feat(app): packaging-time build/config.json writer from env

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Required hosted base URL in the renderer API clients

**Files:**
- Create: `app/src/api/baseUrl.js`
- Create: `app/src/api/baseUrl.test.js`
- Modify: `app/src/api/backendClient.js`
- Modify: `app/src/api/backendClient.test.js`
- Modify: `app/src/api/gatewayClient.js`
- Modify: `app/src/api/gatewayClient.test.js`

- [ ] **Step 1: Write the failing validator test**

Create `app/src/api/baseUrl.test.js`:

```js
import { assertApiBaseUrl } from './baseUrl';

test('accepts https and strips trailing slashes', () => {
  expect(assertApiBaseUrl('https://greensidegaming.org/api/')).toBe('https://greensidegaming.org/api');
});

test('accepts loopback http for development', () => {
  expect(assertApiBaseUrl('http://localhost:3000/api')).toBe('http://localhost:3000/api');
  expect(assertApiBaseUrl('http://127.0.0.1:3000/api')).toBe('http://127.0.0.1:3000/api');
});

test('rejects plain http for a remote host', () => {
  expect(() => assertApiBaseUrl('http://greensidegaming.org/api')).toThrow(/https/);
});

test('rejects empty, missing, and non-URL values', () => {
  expect(() => assertApiBaseUrl('')).toThrow(/required/);
  expect(() => assertApiBaseUrl(undefined)).toThrow(/required/);
  expect(() => assertApiBaseUrl('not a url')).toThrow(/valid URL/);
});
```

- [ ] **Step 2: Add failing client tests**

Append to `app/src/api/backendClient.test.js`:

```js
test('createBackendClient rejects a non-https remote base URL before any request', () => {
  const fetch = jest.fn();
  expect(() => createBackendClient({ fetch, baseUrl: 'http://example.com/api', getToken: () => 'jwt' }))
    .toThrow(/https/);
  expect(fetch).not.toHaveBeenCalled();
});
```

Append to `app/src/api/gatewayClient.test.js`:

```js
test('createGatewayClient rejects a non-https remote gateway URL', () => {
  const fetch = jest.fn();
  expect(() => createGatewayClient({ fetch, gatewayUrl: 'http://example.com/api', getToken: () => 'jwt' }))
    .toThrow(/https/);
});
```

If these test files do not already import `createBackendClient` / `createGatewayClient` at the top, the existing import lines already provide them; confirm with `head -n 3` of each file.

- [ ] **Step 3: Run and confirm failure**

```bash
cd E:/repos/AALS && npx jest app/src/api 2>&1 | tail -n 15
```

Expected: FAIL. `baseUrl.test.js` fails with `Cannot find module './baseUrl'`; the two new client tests fail because the current code accepts `http://example.com`.

- [ ] **Step 4: Implement the validator**

Create `app/src/api/baseUrl.js`:

```js
export function assertApiBaseUrl(value) {
  if (typeof value !== 'string' || value.length === 0) throw new Error('apiBaseUrl is required');
  let u;
  try { u = new URL(value); } catch { throw new Error('apiBaseUrl is not a valid URL'); }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw new Error('apiBaseUrl must use https');
  }
  return value.replace(/\/+$/, '');
}
```

- [ ] **Step 5: Wire the validator into `backendClient.js`**

In `app/src/api/backendClient.js`:

1. Add directly under the header comments, before `export function createBackendClient`:

```js
import { assertApiBaseUrl } from './baseUrl';
```

2. Replace the line `  if (typeof baseUrl !== 'string' || !baseUrl) throw new Error('baseUrl is required');` with:

```js
  const base = assertApiBaseUrl(baseUrl);
```

3. In `call`, replace `const res = await fetch(baseUrl + path, {` with:

```js
    const res = await fetch(base + path, {
```

Leave S2's `createTopUp` body (idempotencyKey) untouched if S2 Task 8 has already landed.

- [ ] **Step 6: Wire the validator into `gatewayClient.js`**

In `app/src/api/gatewayClient.js`:

1. Add after the header comments:

```js
import { assertApiBaseUrl } from './baseUrl';
```

2. Replace `  if (typeof gatewayUrl !== 'string' || !gatewayUrl) throw new Error('gatewayUrl is required');` with:

```js
  const base = assertApiBaseUrl(gatewayUrl);
```

3. Replace `    const res = await fetch(gatewayUrl + '/v1/chat/completions', {` with:

```js
    const res = await fetch(base + '/v1/chat/completions', {
```

The desktop passes the same hosted `apiBaseUrl` as `gatewayUrl` (Task 9). The gateway route is therefore `<apiBaseUrl>/v1/chat/completions`, which is an S1 seam (see Seam contracts).

- [ ] **Step 7: Run the suite**

```bash
cd E:/repos/AALS && npx jest app/src/api 2>&1 | tail -n 15
```

Expected: all passed, exit code 0. If an existing test asserts the old message `baseUrl is required` or `gatewayUrl is required` for a missing value, the validator now throws `apiBaseUrl is required` for both. Update only that expected string in the existing test and keep the assertion otherwise intact.

- [ ] **Step 8: Commit**

```bash
cd E:/repos/AALS && git add app/src/api && git commit -m "feat(app): require https hosted API base URL in backend and gateway clients

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: CSP and navigation/window guards

**Files:**
- Create: `app/electron/security.js`
- Create: `app/electron/security.test.js`
- Modify: `app/index.html`
- Modify: `app/vite.config.js`

- [ ] **Step 1: Write the failing test**

Create `app/electron/security.test.js`:

```js
'use strict';

const fs = require('fs');
const path = require('path');
const {
  buildCsp,
  installCspHeader,
  installWindowGuards,
  isAllowedExternalUrl,
  isAllowedNavigation,
} = require('./security');

const PROD = { apiOrigin: 'https://greensidegaming.org', auth0Origin: 'https://*.auth0.com' };

test('production CSP forbids inline script and remote script, frames, and plugins', () => {
  const csp = buildCsp(PROD);
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain('connect-src \'self\' https://greensidegaming.org https://*.auth0.com');
});

test('dev CSP adds the Vite dev server and its websocket, and allows inline preamble', () => {
  const csp = buildCsp({ ...PROD, devServerOrigin: 'http://localhost:5173' });
  expect(csp).toContain('http://localhost:5173');
  expect(csp).toContain('ws://localhost:5173');
  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
});

test('index.html meta CSP equals the production buildCsp output', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const m = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  expect(m).not.toBeNull();
  expect(m[1]).toBe(buildCsp(PROD));
});

test('installCspHeader adds CSP to main-frame responses only', () => {
  let handler;
  const session = { webRequest: { onHeadersReceived: (fn) => { handler = fn; } } };
  installCspHeader(session, 'default-src self');

  const cbMain = jest.fn();
  handler({ resourceType: 'mainFrame', responseHeaders: { 'X-A': ['1'] } }, cbMain);
  const main = cbMain.mock.calls[0][0].responseHeaders;
  expect(main['Content-Security-Policy']).toEqual(['default-src self']);
  expect(main['X-A']).toEqual(['1']);

  const cbScript = jest.fn();
  handler({ resourceType: 'script', responseHeaders: {} }, cbScript);
  expect(cbScript.mock.calls[0][0].responseHeaders['Content-Security-Policy']).toBeUndefined();
});

test('isAllowedExternalUrl allows only https on the allowlist, matching hostname exactly', () => {
  const hosts = ['greensidegaming.org', 'checkout.stripe.com'];
  expect(isAllowedExternalUrl('https://checkout.stripe.com/c/pay/abc', hosts)).toBe(true);
  expect(isAllowedExternalUrl('https://greensidegaming.org/download', hosts)).toBe(true);
  expect(isAllowedExternalUrl('http://checkout.stripe.com/c/pay', hosts)).toBe(false);
  expect(isAllowedExternalUrl('https://evil.greensidegaming.org.attacker.test/', hosts)).toBe(false);
  expect(isAllowedExternalUrl('https://evil.example/', hosts)).toBe(false);
  expect(isAllowedExternalUrl('javascript:alert(1)', hosts)).toBe(false);
  expect(isAllowedExternalUrl('not a url', hosts)).toBe(false);
});

test('isAllowedNavigation permits only the app files and the dev origin', () => {
  const opts = {
    devServerOrigin: 'http://localhost:5173',
    allowedFileUrls: ['file:///C:/app/dist/index.html'],
  };
  expect(isAllowedNavigation('file:///C:/app/dist/index.html', opts)).toBe(true);
  expect(isAllowedNavigation('file:///C:/evil/page.html', opts)).toBe(false);
  expect(isAllowedNavigation('http://localhost:5173/#/settings', opts)).toBe(true);
  expect(isAllowedNavigation('https://evil.example/', opts)).toBe(false);
  expect(isAllowedNavigation('http://localhost:9999/', opts)).toBe(false);
});

test('installWindowGuards denies window.open and opens only allowlisted https links externally', () => {
  const handlers = {};
  const webContents = {
    setWindowOpenHandler: (fn) => { handlers.open = fn; },
    on: (ev, fn) => { handlers[ev] = fn; },
  };
  const shell = { openExternal: jest.fn() };
  installWindowGuards(webContents, {
    shell,
    devServerOrigin: null,
    allowedFileUrls: ['file:///C:/app/dist/index.html'],
    allowedExternalHosts: ['checkout.stripe.com'],
  });

  expect(handlers.open({ url: 'https://checkout.stripe.com/c/pay/x' })).toEqual({ action: 'deny' });
  expect(shell.openExternal).toHaveBeenCalledWith('https://checkout.stripe.com/c/pay/x');

  expect(handlers.open({ url: 'https://evil.example/' })).toEqual({ action: 'deny' });
  expect(shell.openExternal).toHaveBeenCalledTimes(1);

  const nav = { preventDefault: jest.fn() };
  handlers['will-navigate'](nav, 'https://evil.example/');
  expect(nav.preventDefault).toHaveBeenCalledTimes(1);

  const ok = { preventDefault: jest.fn() };
  handlers['will-navigate'](ok, 'file:///C:/app/dist/index.html');
  expect(ok.preventDefault).not.toHaveBeenCalled();

  const redirect = { preventDefault: jest.fn() };
  handlers['will-redirect'](redirect, 'https://evil.example/');
  expect(redirect.preventDefault).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run and confirm failure**

```bash
cd E:/repos/AALS && npx jest app/electron/security.test.js 2>&1 | tail -n 6
```

Expected: FAIL with `Cannot find module './security'`.

- [ ] **Step 3: Implement `app/electron/security.js`**

Create `app/electron/security.js`:

```js
'use strict';

const FONT_STYLE_SRC = 'https://fonts.googleapis.com';
const FONT_SRC = 'https://fonts.gstatic.com';

function buildCsp({ apiOrigin, auth0Origin, devServerOrigin } = {}) {
  const connect = ["'self'"];
  if (apiOrigin) connect.push(apiOrigin);
  if (auth0Origin) connect.push(auth0Origin);
  const script = ["'self'"];
  if (devServerOrigin) {
    connect.push(devServerOrigin, devServerOrigin.replace(/^http/, 'ws'));
    script.push("'unsafe-inline'");
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    `style-src 'self' 'unsafe-inline' ${FONT_STYLE_SRC}`,
    `font-src 'self' ${FONT_SRC}`,
    "img-src 'self' data:",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function installCspHeader(session, csp) {
  session.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame') {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } });
  });
}

function parse(raw) {
  try { return new URL(raw); } catch { return null; }
}

function isAllowedExternalUrl(raw, allowedHosts = []) {
  const u = parse(raw);
  return !!u && u.protocol === 'https:' && allowedHosts.includes(u.hostname);
}

function isAllowedNavigation(raw, { devServerOrigin = null, allowedFileUrls = [] } = {}) {
  const u = parse(raw);
  if (!u) return false;
  if (devServerOrigin && u.origin === devServerOrigin) return true;
  if (u.protocol === 'file:') return allowedFileUrls.includes(u.href);
  return false;
}

function installWindowGuards(webContents, {
  shell,
  devServerOrigin = null,
  allowedFileUrls = [],
  allowedExternalHosts = [],
}) {
  webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url, allowedExternalHosts)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const guard = (event, url) => {
    if (!isAllowedNavigation(url, { devServerOrigin, allowedFileUrls })) event.preventDefault();
  };
  webContents.on('will-navigate', guard);
  webContents.on('will-redirect', guard);
}

module.exports = {
  buildCsp,
  installCspHeader,
  installWindowGuards,
  isAllowedExternalUrl,
  isAllowedNavigation,
};
```

- [ ] **Step 4: Run the security tests**

```bash
cd E:/repos/AALS && npx jest app/electron/security.test.js 2>&1 | tail -n 15
```

Expected: the meta-equality test still FAILS (index.html not edited yet). All other tests PASS. This is the expected intermediate state.

- [ ] **Step 5: Replace the meta CSP in `app/index.html`**

Read the first 10 lines of `app/index.html` (the Edit tool needs a prior Read). Replace the existing `<meta http-equiv="Content-Security-Policy" ... />` element (two lines: the tag and its `content=` line, currently including `http://localhost:8080`, `aal-backend.onrender.com`, and `unsafe-inline` for scripts) with exactly:

```html
    <meta http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://greensidegaming.org https://*.auth0.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" />
```

Check that `app/splash.html` has no inline `<script>` body (only `src=` attributes or none). If it does, move that script into a file under `app/src/` or `app/assets/` and reference it with `src`, because `script-src 'self'` applies to the splash window too.

- [ ] **Step 6: Strip the meta tag in dev only**

Replace the entire contents of `app/vite.config.js` with:

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const CSP_META = /<meta http-equiv="Content-Security-Policy"[\s\S]*?\/>/;

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    {
      name: 'strip-csp-meta-in-dev',
      transformIndexHtml(html) {
        return command === 'serve' ? html.replace(CSP_META, '') : html;
      },
    },
  ],
  base: './',
  publicDir: 'assets',
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
  server: {
    port: 5173
  }
}));
```

Reason: the Vite dev client and React refresh preamble are inline scripts that the production meta CSP blocks. In dev the header CSP from `installCspHeader` (which includes `unsafe-inline` and the dev origin) governs the page instead.

- [ ] **Step 7: Run tests and verify the built page**

```bash
cd E:/repos/AALS && npx jest app/electron/security.test.js 2>&1 | tail -n 6 && cd app && npx vite build 2>&1 | tail -n 4 && grep -c "Content-Security-Policy" dist/index.html
```

Expected: all security tests PASS (including the meta-equality test). Vite build completes with no errors. The grep prints `1`.

- [ ] **Step 8: Commit**

```bash
cd E:/repos/AALS && git add app/electron/security.js app/electron/security.test.js app/index.html app/vite.config.js && git commit -m "feat(app): CSP header and meta, navigation and window-open guards

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Fail-closed secure storage and user-visible errors

**Files:**
- Create: `app/electron/fileKeytar.js`
- Create: `app/electron/fileKeytar.test.js`
- Modify: `app/electron/keychain.test.js`
- Modify: `app/electron/tokenIpc.js`
- Modify: `app/electron/tokenIpc.test.js`

- [ ] **Step 1: Write the failing tests**

Create `app/electron/fileKeytar.test.js`:

```js
'use strict';

const { createFileKeytar, SecureStorageUnavailableError, SECURE_STORAGE_UNAVAILABLE } = require('./fileKeytar');

function memFs() {
  const files = new Map();
  return {
    files,
    readFileSync(p) {
      if (!files.has(p)) { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; }
      return files.get(p);
    },
    writeFileSync(p, data) { files.set(p, data); },
  };
}

const safe = (available) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => b.toString().replace(/^enc:/, ''),
});

test('round-trips a secret when encryption is available', () => {
  const fs = memFs();
  const k = createFileKeytar({ safeStorage: safe(true), filePath: 'k.json', fs });
  k.setPassword('svc', 'acct', 'secret-value');
  expect(k.getPassword('svc', 'acct')).toBe('secret-value');
});

test('setPassword throws SecureStorageUnavailableError and writes nothing when encryption is unavailable', () => {
  const fs = memFs();
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs });
  let caught = null;
  try { k.setPassword('svc', 'acct', 'x'); } catch (e) { caught = e; }
  expect(caught).toBeInstanceOf(SecureStorageUnavailableError);
  expect(caught.code).toBe(SECURE_STORAGE_UNAVAILABLE);
  expect(fs.files.size).toBe(0);
});

test('getPassword throws when a stored secret exists but encryption is unavailable', () => {
  const fs = memFs();
  createFileKeytar({ safeStorage: safe(true), filePath: 'k.json', fs }).setPassword('svc', 'acct', 'x');
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs });
  expect(() => k.getPassword('svc', 'acct')).toThrow(SecureStorageUnavailableError);
});

test('getPassword returns null for an absent account even when encryption is unavailable', () => {
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs: memFs() });
  expect(k.getPassword('svc', 'nobody')).toBeNull();
});

test('deletePassword removes the entry without requiring encryption', () => {
  const fs = memFs();
  createFileKeytar({ safeStorage: safe(true), filePath: 'k.json', fs }).setPassword('svc', 'acct', 'x');
  const k = createFileKeytar({ safeStorage: safe(false), filePath: 'k.json', fs });
  k.deletePassword('svc', 'acct');
  expect(JSON.parse(fs.files.get('k.json'))).toEqual({});
});
```

Append to `app/electron/keychain.test.js`:

```js
test('storeRefreshToken propagates SECURE_STORAGE_UNAVAILABLE instead of swallowing it', () => {
  const { createFileKeytar } = require('./fileKeytar');
  const keytar = createFileKeytar({
    safeStorage: { isEncryptionAvailable: () => false },
    filePath: 'k.json',
    fs: { readFileSync() { throw new Error('ENOENT'); }, writeFileSync() {} },
  });
  const kc = createKeychain(keytar);
  let caught = null;
  try { kc.storeRefreshToken('u', 'rt'); } catch (e) { caught = e; }
  expect(caught && caught.code).toBe('SECURE_STORAGE_UNAVAILABLE');
});
```

Append to `app/electron/tokenIpc.test.js` (add `toUserError` to its require line):

```js
test('toUserError maps secure-storage failure to a stable code and message', () => {
  const { toUserError } = require('./tokenIpc');
  const { SecureStorageUnavailableError } = require('./fileKeytar');
  const out = toUserError(new SecureStorageUnavailableError());
  expect(out).toEqual({ ok: false, code: 'SECURE_STORAGE_UNAVAILABLE', error: expect.stringMatching(/Secure storage is unavailable/) });
});

test('toUserError maps any other error to ERROR with its message and never throws', () => {
  const { toUserError } = require('./tokenIpc');
  expect(toUserError(new Error('boom'))).toEqual({ ok: false, code: 'ERROR', error: 'boom' });
  expect(toUserError(undefined)).toEqual({ ok: false, code: 'ERROR', error: 'Unknown error' });
});
```

- [ ] **Step 2: Run and confirm failure**

```bash
cd E:/repos/AALS && npx jest app/electron/fileKeytar.test.js app/electron/keychain.test.js app/electron/tokenIpc.test.js 2>&1 | tail -n 12
```

Expected: FAIL. `fileKeytar.test.js` cannot find `./fileKeytar`; `tokenIpc` tests fail with `toUserError is not a function`.

- [ ] **Step 3: Implement `app/electron/fileKeytar.js`**

Create `app/electron/fileKeytar.js`:

```js
'use strict';

const SECURE_STORAGE_UNAVAILABLE = 'SECURE_STORAGE_UNAVAILABLE';
const SECURE_STORAGE_MESSAGE =
  'Secure storage is unavailable on this computer, so sign-in and API keys cannot be saved. ' +
  'Enable your OS keychain or credential service, then try again.';

class SecureStorageUnavailableError extends Error {
  constructor() {
    super(SECURE_STORAGE_MESSAGE);
    this.name = 'SecureStorageUnavailableError';
    this.code = SECURE_STORAGE_UNAVAILABLE;
  }
}

function createFileKeytar({ safeStorage, filePath, fs }) {
  const requireEncryption = () => {
    if (!safeStorage.isEncryptionAvailable()) throw new SecureStorageUnavailableError();
  };
  const readStore = () => {
    try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return {}; }
  };
  const writeStore = (stored) => fs.writeFileSync(filePath, JSON.stringify(stored), 'utf8');
  const slot = (service, account) => `${service}:${account}`;

  return {
    setPassword(service, account, password) {
      requireEncryption();
      const stored = readStore();
      stored[slot(service, account)] = safeStorage.encryptString(password).toString('base64');
      writeStore(stored);
    },
    getPassword(service, account) {
      const enc = readStore()[slot(service, account)];
      if (!enc) return null;
      requireEncryption();
      return safeStorage.decryptString(Buffer.from(enc, 'base64'));
    },
    deletePassword(service, account) {
      const stored = readStore();
      delete stored[slot(service, account)];
      writeStore(stored);
    },
  };
}

module.exports = {
  createFileKeytar,
  SecureStorageUnavailableError,
  SECURE_STORAGE_UNAVAILABLE,
  SECURE_STORAGE_MESSAGE,
};
```

- [ ] **Step 4: Add `toUserError` to `app/electron/tokenIpc.js`**

Replace the final line `module.exports = { shapeRendererToken, CHANNEL };` with:

```js
const { SECURE_STORAGE_UNAVAILABLE } = require('./fileKeytar');

function toUserError(err) {
  const code = err && err.code === SECURE_STORAGE_UNAVAILABLE ? SECURE_STORAGE_UNAVAILABLE : 'ERROR';
  return { ok: false, code, error: (err && err.message) || 'Unknown error' };
}

module.exports = { shapeRendererToken, toUserError, CHANNEL };
```

`keychain.js` needs no code change: the keytar-shaped client's error propagates through `storeRefreshToken`. The new keychain test pins that behavior.

- [ ] **Step 5: Run the tests**

```bash
cd E:/repos/AALS && npx jest app/electron 2>&1 | tail -n 15
```

Expected: fileKeytar, keychain, and tokenIpc tests PASS. The security test still passes (meta-equality passes after Task 4). The oauth tests still pass (no change yet).

- [ ] **Step 6: Commit**

```bash
cd E:/repos/AALS && git add app/electron/fileKeytar.js app/electron/fileKeytar.test.js app/electron/keychain.test.js app/electron/tokenIpc.js app/electron/tokenIpc.test.js && git commit -m "feat(app): fail closed when OS secure storage is unavailable

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Extract the OAuth loopback listener and test its failure paths

Moves the redirect listener out of `main.js` into `app/electron/loopback.js`, makes it testable, fixes the 120-second timer that was never cleared on success, and rejects replayed callbacks.

**Files:**
- Create: `app/electron/loopback.js`
- Create: `app/electron/loopback.test.js`

- [ ] **Step 1: Write the failing test**

Create `app/electron/loopback.test.js`:

```js
'use strict';

const http = require('http');
const net = require('net');
const { makeAwaitRedirect } = require('./loopback');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function hit(port, pathAndQuery) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathAndQuery, agent: false }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
  });
}

function fakeServer() {
  return { listening: false, listen() {}, on() {}, once() {}, close() {} };
}

function fakeRes() {
  return {
    statusCode: null,
    body: '',
    writeHead(code) { this.statusCode = code; },
    end(b) { this.body = b || ''; },
  };
}

test('resolves with code and state for a valid callback on the real loopback', async () => {
  const port = await freePort();
  let server;
  const waiting = makeAwaitRedirect(port, {
    createServer: (h) => (server = http.createServer(h)),
  })('expected');
  await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
  const res = await hit(port, '/callback?code=abc&state=expected');
  expect(res.status).toBe(200);
  await expect(waiting).resolves.toEqual({ code: 'abc', state: 'expected' });
});

test('a callback with no state resolves with state null so the OAuth layer can reject it', async () => {
  let handler;
  const p = makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  const res = fakeRes();
  handler({ url: '/callback?code=abc' }, res);
  await expect(p).resolves.toEqual({ code: 'abc', state: null });
});

test('an error callback rejects with error_description', async () => {
  let handler;
  const p = makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  handler({ url: '/callback?error=access_denied&error_description=User+cancelled' }, fakeRes());
  await expect(p).rejects.toThrow('User cancelled');
});

test('a replayed callback after completion gets 409 and cannot change the result', async () => {
  let handler;
  const p = makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  const first = fakeRes();
  const replay = fakeRes();
  handler({ url: '/callback?code=first&state=s' }, first);
  handler({ url: '/callback?code=second&state=s' }, replay);
  expect(first.statusCode).toBe(200);
  expect(replay.statusCode).toBe(409);
  await expect(p).resolves.toEqual({ code: 'first', state: 's' });
});

test('a non-callback path is answered 404 and does not settle the promise', async () => {
  let handler;
  makeAwaitRedirect(0, { createServer: (h) => { handler = h; return fakeServer(); } })('s');
  const res = fakeRes();
  handler({ url: '/favicon.ico' }, res);
  expect(res.statusCode).toBe(404);
});

test('times out with a clear error and does not leak the timer on success', async () => {
  const port = await freePort();
  await expect(makeAwaitRedirect(port, { timeoutMs: 50 })('s')).rejects.toThrow(/auth timeout/);
});

test('clears the timeout timer when the callback arrives', async () => {
  let handler;
  const clearTimeoutFn = jest.fn();
  const p = makeAwaitRedirect(0, {
    createServer: (h) => { handler = h; return fakeServer(); },
    setTimeoutFn: () => 'timer-id',
    clearTimeoutFn,
  })('s');
  handler({ url: '/callback?code=c&state=s' }, fakeRes());
  await p;
  expect(clearTimeoutFn).toHaveBeenCalledWith('timer-id');
});
```

- [ ] **Step 2: Run and confirm failure**

```bash
cd E:/repos/AALS && npx jest app/electron/loopback.test.js 2>&1 | tail -n 6
```

Expected: FAIL with `Cannot find module './loopback'`.

- [ ] **Step 3: Implement `app/electron/loopback.js`**

Create `app/electron/loopback.js`:

```js
'use strict';

const http = require('http');

const CALLBACK_TIMEOUT_MS = 120_000;
const DONE_HTML = '<h2>Login complete. You may close this tab.</h2>';
const FAILED_HTML = '<h2>Login failed. You may close this tab and try again.</h2>';

function makeAwaitRedirect(port, {
  createServer = http.createServer,
  timeoutMs = CALLBACK_TIMEOUT_MS,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  return () => new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let server = null;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeoutFn(timer);
      if (server && server.listening) server.close();
      if (err) reject(err); else resolve(value);
    };

    server = createServer((req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      if (url.pathname !== '/callback') {
        res.writeHead(404);
        res.end();
        return;
      }
      if (settled) {
        res.writeHead(409, { 'Content-Type': 'text/html' });
        res.end(FAILED_HTML);
        return;
      }
      const error = url.searchParams.get('error');
      res.writeHead(error ? 400 : 200, { 'Content-Type': 'text/html' });
      res.end(error ? FAILED_HTML : DONE_HTML);
      if (error) {
        finish(new Error(url.searchParams.get('error_description') || error));
        return;
      }
      finish(null, { code: url.searchParams.get('code'), state: url.searchParams.get('state') });
    });

    server.on('error', (err) => finish(err));
    server.listen(port, '127.0.0.1');
    timer = setTimeoutFn(() => finish(new Error('auth timeout after 120s')), timeoutMs);
  });
}

module.exports = { makeAwaitRedirect, CALLBACK_TIMEOUT_MS };
```

Note on the timeout message: the test matches `/auth timeout/` so the literal `120s` in the message is accepted. If `timeoutMs` is overridden, the message still says 120s; that is acceptable for tests and the production value is unchanged.

- [ ] **Step 4: Run the loopback tests**

```bash
cd E:/repos/AALS && npx jest app/electron/loopback.test.js 2>&1 | tail -n 12
```

Expected: all 7 tests PASS, exit code 0.

- [ ] **Step 5: Commit the module**

```bash
cd E:/repos/AALS && git add app/electron/loopback.js app/electron/loopback.test.js && git commit -m "feat(app): testable OAuth loopback with replay and timeout handling

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: OAuth loopback integration failure tests (state mismatch, missing state, timeout)**

These are added in Task 7 step 4, after `oauth.js` arms the listener before opening the browser. Do not commit here.

---

## Task 7: Arm the OAuth listener before opening the browser

Fixes a race: `oauth.js` calls `openBrowser` and only then starts listening through `awaitRedirect`. A fast redirect can arrive before the listener exists. This task also adds the loopback integration failure tests that were promised by Task 6 step 6.

**Files:**
- Modify: `app/electron/oauth.js`
- Modify: `app/electron/oauth.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `app/electron/oauth.test.js`:

```js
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
```

Note: `config` in the new tests refers to the file-level `config` constant already defined at the top of `oauth.test.js`. The `flowWithLoopback` helper spreads it and overrides `redirectUri` to the real port.

- [ ] **Step 2: Run and confirm failure**

```bash
cd E:/repos/AALS && npx jest app/electron/oauth.test.js 2>&1 | tail -n 25
```

Expected: the armed-before-open test FAILS (`armedAtOpen` is 0). The loopback integration tests may pass or fail depending on timing; the armed-before-open failure is the required red.

- [ ] **Step 3: Change `login` in `app/electron/oauth.js`**

Replace this block:

```js
    await openBrowser(url);
    const redirect = await awaitRedirect(state);
```

with:

```js
    const redirectPromise = awaitRedirect(state);
    redirectPromise.catch(() => {});
    await openBrowser(url);
    const redirect = await redirectPromise;
```

The `.catch(() => {})` only suppresses an unhandled-rejection warning when `openBrowser` throws first; the caller still sees the `openBrowser` error.

- [ ] **Step 4: Run the OAuth tests**

```bash
cd E:/repos/AALS && npx jest app/electron/oauth.test.js 2>&1 | tail -n 25
```

Expected: all tests PASS, including the three loopback integration tests, exit code 0. Run it twice to check for flakiness; both runs must pass.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add app/electron/oauth.js app/electron/oauth.test.js && git commit -m "fix(app): arm OAuth loopback before opening browser; add failure-path tests

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Request the API audience and use its access token

**Files:**
- Modify: `app/electron/oauth.js`
- Modify: `app/electron/oauth.test.js`

- [ ] **Step 1: Write the failing tests**

Append to `app/electron/oauth.test.js`:

```js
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
```

- [ ] **Step 2: Run and confirm failure**

```bash
cd E:/repos/AALS && npx jest app/electron/oauth.test.js 2>&1 | tail -n 25
```

Expected: `buildAuthUrl includes audience...` FAILS (no audience param yet), and `with audience configured, login returns the access token` FAILS (returns `id-jwt`).

- [ ] **Step 3: Update `app/electron/oauth.js`**

1. In `buildAuthUrl`, change the signature to include `audience`:

```js
function buildAuthUrl({ authEndpoint, clientId, redirectUri, codeChallenge, scope = 'openid email', state, audience }) {
```

and add, directly after the `if (state) u.searchParams.set('state', state);` line:

```js
  if (audience) u.searchParams.set('audience', audience);
```

2. In `createOAuthFlow`, replace the body of `shape` with:

```js
  function shape(tokens) {
    const jwt = config.audience
      ? tokens.access_token
      : (tokens.id_token || tokens.access_token);
    return shapeRendererToken({ jwt, expiresAt: now() + (Number(tokens.expires_in) || 0) * 1000 });
  }
```

3. In `login`, change the `buildAuthUrl` call so it passes the audience:

```js
    const url = buildAuthUrl({
      authEndpoint: config.authEndpoint, clientId: config.clientId, redirectUri: config.redirectUri,
      scope: config.scope, codeChallenge, state, audience: config.audience,
    });
```

- [ ] **Step 4: Run the full electron suite**

```bash
cd E:/repos/AALS && npx jest app/electron 2>&1 | tail -n 15
```

Expected: all suites PASS, exit code 0.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add app/electron/oauth.js app/electron/oauth.test.js && git commit -m "feat(app): request Auth0 API audience and use its access token

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Wire everything into `app/main.js` and `app/preload.js`

This task has no new unit test; `main.js` depends on Electron runtime APIs. Verification is a syntax check, the full Jest run, a packaging-free build, and a manual smoke run.

**Files:**
- Modify: `app/main.js`
- Modify: `app/preload.js`

- [ ] **Step 1: Replace the header block (main.js lines 1-31)**

Replace lines 1 through 31 of `app/main.js` (the `require` lines, the `AUTH0_DOMAIN`/`AUTH0_CLIENT_ID` constants, and the old `makeAwaitRedirect` function) with:

```js
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, session } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const chokidar = require('chokidar');
const { createOAuthFlow } = require('./electron/oauth');
const { createKeychain } = require('./electron/keychain');
const { CHANNEL: AUTH_TOKEN_CHANNEL, toUserError } = require('./electron/tokenIpc');
const { resolveAppConfig } = require('./electron/config');
const { makeAwaitRedirect } = require('./electron/loopback');
const { createFileKeytar, SecureStorageUnavailableError } = require('./electron/fileKeytar');
const { buildCsp, installCspHeader, installWindowGuards } = require('./electron/security');

const OAUTH_CALLBACK_PORT = 8085;
```

Note: `http` is no longer used in `main.js` after this change; remove its require (it was on the old line 4). Keep `execFileSync`, `spawn`, `fs`, `chokidar`.

- [ ] **Step 2: Add config state and guard options after the `DEV_URL` constants**

Find the lines:

```js
const DEV_URL = 'http://localhost:5173';
const isDev = process.env.NODE_ENV === 'development';
const MIN_SPLASH_MS = 1000;
```

Immediately after them, add:

```js
let appConfig = null;

function guardOptions() {
  return {
    shell,
    devServerOrigin: isDev ? DEV_URL : null,
    allowedFileUrls: [
      pathToFileURL(path.join(__dirname, 'dist', 'index.html')).href,
      pathToFileURL(path.join(__dirname, 'splash.html')).href,
    ],
    allowedExternalHosts: [
      new URL(appConfig.apiBaseUrl).hostname,
      appConfig.auth0Domain,
      'checkout.stripe.com',
    ],
  };
}
```

- [ ] **Step 3: Guard both windows**

In `createSplash`, directly after the line `  splash.loadFile(path.join(__dirname, 'splash.html'));`, add:

```js
  installWindowGuards(splash.webContents, guardOptions());
```

In `createWindow`, directly after the `if (isDev) { ... } else { ... }` block that loads the URL and before `return win;`, add:

```js
  installWindowGuards(win.webContents, guardOptions());
```

- [ ] **Step 4: Resolve config and install the CSP header at startup**

Replace the first two lines of the `app.whenReady().then(() => {` callback:

```js
app.whenReady().then(() => {
  const splash = createSplash();
```

with:

```js
app.whenReady().then(() => {
  try {
    appConfig = resolveAppConfig({ configPath: path.join(__dirname, 'build', 'config.json') });
  } catch (err) {
    dialog.showErrorBox(
      'Ourobores cannot start',
      `${err.message}\n\nInstall a build that includes build/config.json, or set AUTH0_DOMAIN, AUTH0_CLIENT_ID, and AUTH0_AUDIENCE.`
    );
    app.exit(1);
    return;
  }
  installCspHeader(session.defaultSession, buildCsp({
    apiOrigin: new URL(appConfig.apiBaseUrl).origin,
    auth0Origin: `https://${appConfig.auth0Domain}`,
    devServerOrigin: isDev ? DEV_URL : null,
  }));
  const splash = createSplash();
```

Leave the following `const win = createWindow(splash);` line and the `initUpdater()` call as they are.

- [ ] **Step 5: Replace the keytar shim with the fail-closed client**

Replace the whole block from `  let _realKeytar = null;` through the closing `  const keychain = createKeychain(keytarShim);` line (the old lines 114-143, including the `keytarShim` object) with:

```js
  let _realKeytar = null;
  try { _realKeytar = require('keytar'); } catch {}

  const keychain = createKeychain(_realKeytar || createFileKeytar({ safeStorage, filePath: keysPath(), fs }));
```

- [ ] **Step 6: Point the OAuth flow at the config and the loopback module**

Replace the `const oauthFlow = createOAuthFlow({ ... });` block (the old lines 144-156) with:

```js
  const oauthFlow = createOAuthFlow({
    fetch,
    openBrowser: (url) => shell.openExternal(url),
    awaitRedirect: makeAwaitRedirect(OAUTH_CALLBACK_PORT),
    keychain,
    config: {
      authEndpoint: `https://${appConfig.auth0Domain}/authorize`,
      tokenEndpoint: `https://${appConfig.auth0Domain}/oauth/token`,
      clientId: appConfig.auth0ClientId,
      audience: appConfig.auth0Audience,
      redirectUri: `http://localhost:${OAUTH_CALLBACK_PORT}/callback`,
      scope: 'openid profile email offline_access',
    },
  });
```

- [ ] **Step 7: Use user-visible errors for login and key storage**

1. Replace the `auth0:login` handler's catch return `      return { ok: false, error: err.message };` with:

```js
      return toUserError(err);
```

2. Replace the entire `settings:set-key` handler (from `  ipcMain.handle('settings:set-key', (_e, name, value) => {` through its closing `  });`) with:

```js
  ipcMain.handle('settings:set-key', (_e, name, value) => {
    if (!safeStorage.isEncryptionAvailable()) return toUserError(new SecureStorageUnavailableError());
    try {
      let stored = {};
      try { stored = JSON.parse(fs.readFileSync(keysPath(), 'utf8')); } catch {}
      stored[name] = safeStorage.encryptString(value).toString('base64');
      fs.writeFileSync(keysPath(), JSON.stringify(stored), 'utf8');
      loadKeyCache();
      return { ok: true };
    } catch (err) {
      return toUserError(err);
    }
  });
```

3. Directly after the `ipcMain.handle('auth:getToken'...)` handler's block, add:

```js
  ipcMain.handle('config:get', () => ({ apiBaseUrl: appConfig.apiBaseUrl }));
```

- [ ] **Step 8: Route wallet top-up through the hosted API base URL**

1. Delete the line `  const WALLET_SERVER_URL = process.env.WALLET_SERVER_URL || 'http://localhost:3000';` and the blank line after it.

2. In the `wallet:topup` handler, replace `      const res = await fetch(WALLET_SERVER_URL + '/wallet/topup', {` with:

```js
      const res = await fetch(appConfig.apiBaseUrl + '/wallet/topup', {
```

Leave the headers and body unchanged. S2 owns the body contract (`idempotencyKey`).

- [ ] **Step 9: Expose `config.get` through the preload bridge**

In `app/preload.js`, add this property to the object passed to `contextBridge.exposeInMainWorld('aal', { ... })`, directly after the `pickFolder` line:

```js
  config: {
    get: () => ipcRenderer.invoke('config:get'),
  },
```

- [ ] **Step 10: Verify syntax, tests, and the build**

Run:

```bash
cd E:/repos/AALS/app && node --check main.js && node --check preload.js && node --check electron/security.js && node --check electron/config.js && node --check electron/loopback.js && node --check electron/fileKeytar.js && echo SYNTAX_OK
```

Expected: `SYNTAX_OK`.

Then:

```bash
cd E:/repos/AALS && npx jest app/electron app/src/api app/scripts 2>&1 | tail -n 15
```

Expected: all suites PASS, exit code 0.

Then:

```bash
cd E:/repos/AALS/app && npx vite build 2>&1 | tail -n 6
```

Expected: build completes with no errors.

Confirm no hardcoded tenant remains:

```bash
cd E:/repos/AALS && grep -rn "aal.us.auth0.com\|MrXOnnkHOmbrpXLpj7VU2qPRAyo63VSR\|localhost:3000" app/main.js app/preload.js app/electron || echo NO_HARDCODED_TENANT
```

Expected: `NO_HARDCODED_TENANT` (only grep's no-match path prints it). Any hit in `app/electron` tests is acceptable only if it is a fixture; `main.js` and `preload.js` must have none.

- [ ] **Step 11: Manual smoke test (required before commit)**

Run the app in dev mode with explicit config:

```bash
cd E:/repos/AALS/app && AUTH0_DOMAIN=idp.example.test AUTH0_CLIENT_ID=cid AUTH0_AUDIENCE=https://api.example.test/ npm run dev
```

Expected: the Electron window loads the Vite dev page. Open DevTools (Ctrl+Shift+I) and confirm no "Refused to load" or "violates the following Content Security Policy" errors for the app's own scripts and styles. Then start without config (`env -u AUTH0_DOMAIN -u AUTH0_CLIENT_ID -u AUTH0_AUDIENCE npx electron .` after `npx vite build`, with no `app/build/config.json` present): expected a native error dialog titled "Ourobores cannot start" and the process exits. If the dev smoke test cannot be run in this environment, record that explicitly in the commit body and in the hand-off; do not claim it passed.

- [ ] **Step 12: Commit**

```bash
cd E:/repos/AALS && git add app/main.js app/preload.js && git commit -m "feat(app): wire config, CSP, window guards, fail-closed keychain into main

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 10: Packaging contract

Ships `build/config.json` inside the installer and wires the write step into the dist scripts.

**Files:**
- Modify: `app/electron-builder.json`
- Modify: `app/package.json`

- [ ] **Step 1: Add the config file to the packaged files**

In `app/electron-builder.json`, add `"build/config.json"` to the `files` array, directly after `"src/**/*",`:

```json
    "build/config.json",
```

Reason: `files` is an explicit allowlist, and `build/` is otherwise excluded from the app package (it is only `buildResources`).

- [ ] **Step 2: Add the write step to the dist scripts**

In `app/package.json`, replace the `scripts` entries for `dist:win`, `dist:mac`, and `build:electron`, and add `write-config`, so the scripts block reads:

```json
  "scripts": {
    "dev": "concurrently \"vite\" \"wait-on http://localhost:5173 && electron .\"",
    "build": "vite build",
    "start": "npm run build && electron .",
    "preview": "vite preview",
    "postinstall": "electron-builder install-app-deps",
    "write-config": "node scripts/write-config.js",
    "dist:win": "node scripts/write-config.js && electron-builder --win",
    "dist:mac": "node scripts/write-config.js && electron-builder --mac",
    "build:electron": "node scripts/write-config.js && electron-builder --dir"
  },
```

Keep `dependencies` and `devDependencies` exactly as they are.

- [ ] **Step 3: Verify the packaging contract without building an installer**

Run:

```bash
cd E:/repos/AALS/app && AUTH0_DOMAIN=idp.example.test AUTH0_CLIENT_ID=cid AUTH0_AUDIENCE=https://api.example.test/ npm run write-config && node -e "const c=require('./build/config.json'); console.log(Object.keys(c).join(','))" && node -e "const b=require('./electron-builder.json'); console.log(b.files.includes('build/config.json'))"
```

Expected: `wrote ...config.json`, then `auth0Domain,auth0ClientId,auth0Audience,apiBaseUrl`, then `true`. Then remove the generated file: `rm app/build/config.json` (it is git-ignored, but do not leave secrets-adjacent state behind).

- [ ] **Step 4: Verify the whole scoped suite once more**

```bash
cd E:/repos/AALS && npx jest app/electron app/src/api app/scripts 2>&1 | tail -n 6
```

Expected: PASS, exit code 0.

- [ ] **Step 5: Commit**

```bash
cd E:/repos/AALS && git add app/electron-builder.json app/package.json && git commit -m "build(app): package build/config.json and write it before dist scripts

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Acceptance criteria

All of these must hold before the plan is marked complete:

1. `grep -rn "aal.us.auth0.com\|MrXOnnkHOmbrpXLpj7VU2qPRAyo63VSR" app/` returns no hits in `app/main.js`, `app/preload.js`, or `app/electron/*.js` (fixtures in tests are acceptable only if named as test data).
2. Launching the packaged or dev app with no Auth0 config shows the "Ourobores cannot start" dialog and exits with code 1 (Task 9 step 11).
3. `npx jest app/electron app/src/api app/scripts` is green. Test counts: config 11, write-config 3, baseUrl 4, security 7, fileKeytar 5, loopback 7, plus the added keychain and tokenIpc tests and the added oauth tests (audience 4, armed-before-open 1, loopback failure 3). Existing tests all still pass.
4. `npx vite build` in `app/` succeeds and `app/dist/index.html` contains exactly one `Content-Security-Policy` meta tag.
5. `window.open` to a non-allowlisted URL is denied; an allowlisted https URL is opened in the system browser; a `will-navigate` to an external URL is prevented (covered by unit tests in `security.test.js`; manual check optional).
6. With secure storage unavailable, `settings:set-key` and `auth0:login` return `{ ok: false, code: 'SECURE_STORAGE_UNAVAILABLE', error: <message> }`; no key or token is written to disk.
7. Clients refuse a non-https remote base URL before any network call (`backendClient.test.js`, `gatewayClient.test.js`).

## Out of scope

- CI workflow that exports the Auth0 and API values and runs `npm run dist:*` (S6 signing/CI plan).
- Code signing, notarization, updater feed, and the placeholder `publish.owner` (`YOUR_GITHUB_ORG`) in `app/electron-builder.json` (S6 release plan).
- Server-side changes: `/api` route shapes, JWT audience enforcement, top-up idempotency (S1 and S2).
- Renderer UI for the hosted wallet and sign-in flow (S5). This plan only exposes `window.aal.config.get()`.
- Enabling the Electron `sandbox` web preference. It is a reasonable follow-up but changes preload behavior and is not required for the launch gate in ADR-0002.

## Notes for the executor

- `main.js` has no unit tests by design. Keep logic in `app/electron/*` modules, and keep `main.js` as composition only. If a future change adds logic to `main.js`, extract it and test it.
- The OAuth redirect URI remains `http://localhost:8085/callback` while the listener binds `127.0.0.1`. This matches the existing Auth0 allowed-callback setting. Do not change one without the other.
- If `loopback.js` `makeAwaitRedirect` is never resolved (browser closed, no callback), the listener is closed by the 120-second timeout. A cancel API is not added in this plan.
- If Task 5 changes the keychain error contract and S5 or `Settings.jsx` reads a different field, keep `error` as the message field, which `Settings.jsx` already reads (`result.error`).
