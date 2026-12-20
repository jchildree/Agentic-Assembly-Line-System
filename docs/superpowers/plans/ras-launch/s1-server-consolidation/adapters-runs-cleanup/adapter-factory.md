# Adapter Factory and Gateway Cleanup Implementation Plan

> Execute task by task with TDD. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `stubAdapters()` stub-only wiring in `orchestrator/server.js` with a
real adapter factory. `createAdapters(env, overrides)` returns the four adapter map keys used by
`orchestrator/services.js` (`input-ai`, `build-ai`, `qa-ai`, `uat-create`). Stub mode is opt-in via
`AAL_ADAPTERS=stub`. Real mode fails fast at construction when a provider key is missing. Also
delete the dead `gatewayAdapter` scaffolding that the server-consolidation work would otherwise carry
forward.

**Architecture:** One new module `orchestrator/adapter-factory.js` owns adapter selection. It
lazy-requires the real adapter modules so stub-mode callers and tests never load provider SDKs.
`orchestrator/server.js` calls it from `buildDeps(env, overrides)`. `buildDeps` and `start` gain an
optional `overrides` argument so the sibling run-wiring plan can inject stubs without setting
`AAL_ADAPTERS`. The gateway modules (`adapters/gateway.js`, `adapters/litellm-client.js`) are NOT
wired into the factory and are left untouched (see Decision D1).

**Tech Stack:** Node.js (CommonJS), Jest 29.7.0 (`npm test` runs `jest`). No new dependencies.

---

## Seam contract

**Inputs this plan needs (env vars only, no other plan's code):**

| Name | Read by | Meaning |
|------|---------|---------|
| `AAL_ADAPTERS` | `createAdapters` | `'stub'` selects stub mode. Any other value (or unset) selects real mode. |
| `GEMINI_API_KEY` | `createAdapters` | Required in real mode for `input-ai`. |
| `ANTHROPIC_API_KEY` | `createAdapters` | Required in real mode for `build-ai`. |
| `OPENAI_API_KEY` | `createAdapters` | Required in real mode for `qa-ai`. |
| `AAL_RUNS_DIR`, `AAL_TENANT_STORE`, `JWT_SECRET` | `buildDeps` (existing) | Used only by the new `buildDeps` tests. |

**Outputs this plan provides:**

| Name | Location | Contract |
|------|----------|----------|
| `createAdapters(env, overrides)` | `orchestrator/adapter-factory.js` | Returns `{ 'input-ai', 'build-ai', 'qa-ai', 'uat-create' }`. `overrides` is a per-key partial map; an overridden key bypasses the env key check and is used as-is. Throws `Error` naming every missing env var when real mode lacks a key. |
| `buildDeps(env, overrides)` | `orchestrator/server.js` | `overrides.adapters`, when present, is a full adapter map used verbatim. `createAdapters` is NOT called in that case, so no keys are needed. Otherwise `createAdapters(env)` is used. |
| `start(env, overrides)` | `orchestrator/server.js` | Forwards `overrides` to `buildDeps`. |

**Caveat (carried into the run-wiring plan):** the real adapters read their API keys from
`process.env` at `runAgent` time, not from the `env` argument. `createAdapters` validates the `env`
argument it is given. Production passes `process.env`, so both agree. Callers that pass a custom
`env` object without also exporting the keys to `process.env` will pass validation and then fail at
run time. Decision D2 below records this.

## Decisions

- **D1 - Gateway modules stay, off the production path.** `adapters/gateway.js` and
  `adapters/litellm-client.js` have no production caller. Their only live references are
  `orchestrator/test/c10-criteria.test.js` (imports `createGatewayAdapter`, lines 20 and 42/56/137),
  `adapters/test/gateway.test.js`, `adapters/test/gateway.integration.test.js`,
  `adapters/test/litellm-client.test.js`, and `app/src/api/gatewayClient.js` with its test. Deleting
  them would break the C10 proof and the app client tests, which is out of scope here. This plan does
  NOT add a gateway adapter to `createAdapters`, and does NOT edit any gateway file. A follow-up
  (deploy plan or docs plan) decides whether they are removed.
- **D2 - Factory validates the env object; adapters read `process.env`.** Changing the real adapters
  to accept keys as arguments is out of scope. The factory checks the same variable names the
  adapters use, and `start()` is called with `process.env` in production.
- **D3 - Dead scaffolding removed.** The only `gatewayAdapter` in the repo is the `void gatewayAdapter`
  block in `server/index.js` (lines 90-93), plus its import on line 24. `server/index.js` is deleted
  by the server-consolidation work. If it still exists when this plan runs, remove the block and
  import. If it is already gone, that step is a no-op.
- **D4 - One `createStub()` per key.** Stub mode builds four independent stubs so each agent's call
  counter (`failTimes` logic in `adapters/stub.js`) is isolated.

## File map

| Action | Path | Responsibility |
|--------|------|----------------|
| Create | `orchestrator/adapter-factory.js` | `createAdapters(env, overrides)`, `ADAPTER_KEYS` |
| Create | `orchestrator/test/adapter-factory.test.js` | Factory unit tests and `buildDeps` wiring tests |
| Modify | `orchestrator/server.js` | Remove `stubAdapters`, import factory, extend `buildDeps` and `start` signatures |
| Modify | `server/index.js` | Delete lines 24 (gateway import) and 90-93 (`gatewayAdapter` scaffold), only if the file exists |

Files explicitly NOT touched: `adapters/gateway.js`, `adapters/litellm-client.js`,
`adapters/test/*`, `orchestrator/test/c10-criteria.test.js`, `app/src/api/gatewayClient.js`,
`adapters/stub.js`, `orchestrator/services.js`.

---

## Task 0: Baseline

- [ ] **Step 1: Install dependencies (node_modules is absent in this checkout)**

Run from `E:\repos\AALS`:

```powershell
npm ci
```

Expected: exit 0, `node_modules` created. If `npm ci` fails on a lockfile mismatch, stop and report.

- [ ] **Step 2: Record the test baseline**

```powershell
npx jest --silent 2>&1 | Select-Object -Last 8
```

Expected: a `Tests:` summary line. Save the pass/fail counts. Every later run must match or exceed
the passing count, with no new failures. Do not treat a zero exit alone as proof: read the `Tests:`
and `Suites:` lines.

---

## Task 1: Adapter factory (TDD)

**Files:**
- Create: `orchestrator/test/adapter-factory.test.js`
- Create: `orchestrator/adapter-factory.js`

- [ ] **Step 1: Write the failing factory tests**

Create `orchestrator/test/adapter-factory.test.js` with exactly this content:

```js
'use strict';

const { createAdapters, ADAPTER_KEYS } = require('../adapter-factory');
const { createStub } = require('../../adapters/stub');

function errorOf(fn) {
  try {
    fn();
  } catch (err) {
    return err.message;
  }
  return null;
}

describe('createAdapters stub mode', () => {
  test('returns a runAgent-bearing adapter for every key', () => {
    const adapters = createAdapters({ AAL_ADAPTERS: 'stub' });
    expect(Object.keys(adapters).sort()).toEqual([...ADAPTER_KEYS].sort());
    for (const key of ADAPTER_KEYS) {
      expect(typeof adapters[key].runAgent).toBe('function');
    }
  });

  test('needs no provider keys', () => {
    expect(errorOf(() => createAdapters({ AAL_ADAPTERS: 'stub' }))).toBeNull();
  });

  test('gives each key its own stub instance', () => {
    const adapters = createAdapters({ AAL_ADAPTERS: 'stub' });
    expect(adapters['input-ai']).not.toBe(adapters['build-ai']);
    expect(adapters['qa-ai']).not.toBe(adapters['uat-create']);
  });
});

describe('createAdapters real mode', () => {
  test('throws naming every missing provider key when env is empty', () => {
    const message = errorOf(() => createAdapters({}));
    expect(message).toMatch(/GEMINI_API_KEY/);
    expect(message).toMatch(/ANTHROPIC_API_KEY/);
    expect(message).toMatch(/OPENAI_API_KEY/);
  });

  test('names only the key that is actually missing', () => {
    const message = errorOf(() =>
      createAdapters({ GEMINI_API_KEY: 'fake-g', ANTHROPIC_API_KEY: 'fake-a' })
    );
    expect(message).toMatch(/OPENAI_API_KEY/);
    expect(message).not.toMatch(/GEMINI_API_KEY/);
    expect(message).not.toMatch(/ANTHROPIC_API_KEY/);
  });

  test('builds the real adapter modules with fake keys and makes no network call', () => {
    const adapters = createAdapters({
      GEMINI_API_KEY: 'fake-g',
      ANTHROPIC_API_KEY: 'fake-a',
      OPENAI_API_KEY: 'fake-o',
    });
    expect(adapters['input-ai']).toBe(require('../../adapters/gemini'));
    expect(adapters['build-ai']).toBe(require('../../adapters/claude-code'));
    expect(adapters['qa-ai']).toBe(require('../../adapters/qa-ai'));
    expect(adapters['uat-create']).toBe(require('../../adapters/uat-create'));
  });

  test('uat-create needs no key', () => {
    expect(
      errorOf(() =>
        createAdapters({
          GEMINI_API_KEY: 'fake-g',
          ANTHROPIC_API_KEY: 'fake-a',
          OPENAI_API_KEY: 'fake-o',
        })
      )
    ).toBeNull();
  });

  test('an overridden key bypasses the env check and is used as-is', () => {
    const fake = createStub();
    const adapters = createAdapters(
      { GEMINI_API_KEY: 'fake-g', OPENAI_API_KEY: 'fake-o' },
      { 'build-ai': fake }
    );
    expect(adapters['build-ai']).toBe(fake);
  });

  test('a non-stub AAL_ADAPTERS value still selects real mode', () => {
    expect(errorOf(() => createAdapters({ AAL_ADAPTERS: 'real' }))).toMatch(/GEMINI_API_KEY/);
  });
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

```powershell
npx jest orchestrator/test/adapter-factory.test.js
```

Expected: `Cannot find module '../adapter-factory'` and `Test Suites: 1 failed`.

- [ ] **Step 3: Implement the factory**

Create `orchestrator/adapter-factory.js` with exactly this content:

```js
'use strict';

const { createStub } = require('../adapters/stub');

const ADAPTER_KEYS = ['input-ai', 'build-ai', 'qa-ai', 'uat-create'];

const REQUIRED_ENV = {
  'input-ai': 'GEMINI_API_KEY',
  'build-ai': 'ANTHROPIC_API_KEY',
  'qa-ai': 'OPENAI_API_KEY',
};

const REAL_ADAPTER = {
  'input-ai': () => require('../adapters/gemini'),
  'build-ai': () => require('../adapters/claude-code'),
  'qa-ai': () => require('../adapters/qa-ai'),
  'uat-create': () => require('../adapters/uat-create'),
};

function createAdapters(env = process.env, overrides = {}) {
  const stubMode = env.AAL_ADAPTERS === 'stub';

  if (!stubMode) {
    const missing = Object.keys(REQUIRED_ENV).filter(
      key => !overrides[key] && !env[REQUIRED_ENV[key]]
    );
    if (missing.length > 0) {
      throw new Error(
        'createAdapters: missing ' +
          missing.map(key => REQUIRED_ENV[key] + ' (for ' + key + ')').join(', ')
      );
    }
  }

  const adapters = {};
  for (const key of ADAPTER_KEYS) {
    if (overrides[key]) adapters[key] = overrides[key];
    else adapters[key] = stubMode ? createStub() : REAL_ADAPTER[key]();
  }
  return adapters;
}

module.exports = { createAdapters, ADAPTER_KEYS };
```

- [ ] **Step 4: Run the tests and confirm they pass**

```powershell
npx jest orchestrator/test/adapter-factory.test.js
```

Expected: `Tests:  9 passed, 9 total` and `Test Suites: 1 passed, 1 total`. The real-mode construction
test loads the SDK modules; if it fails with `Cannot find module '@google/generative-ai'` or
`'openai'`, `npm ci` in Task 0 did not complete. Fix that, do not stub the modules out.

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/adapter-factory.js orchestrator/test/adapter-factory.test.js
git commit -m @'
feat(orchestrator): adapter factory with stub and real modes

createAdapters(env, overrides) returns the four services.js adapter keys.
AAL_ADAPTERS=stub selects stubs; real mode throws at construction naming
any missing provider key.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```

---

## Task 2: Wire the factory into server.js (TDD on buildDeps)

**Files:**
- Modify: `orchestrator/test/adapter-factory.test.js` (append)
- Modify: `orchestrator/server.js`

- [ ] **Step 1: Append failing buildDeps tests**

Append this block to the end of `orchestrator/test/adapter-factory.test.js`, and add these requires
at the top of the file (after the existing two requires):

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildDeps } = require('../server');
```

Then append:

```js
describe('buildDeps adapter wiring', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-factory-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const base = () => ({
    AAL_RUNS_DIR: dir,
    AAL_TENANT_STORE: path.join(dir, 'tenant-store.json'),
    JWT_SECRET: 'adapter-factory-test-secret-0123456789',
  });

  test('throws at startup when real provider keys are missing', () => {
    expect(() => buildDeps(base())).toThrow(/GEMINI_API_KEY/);
  });

  test('builds in stub mode without provider keys', () => {
    const deps = buildDeps({ ...base(), AAL_ADAPTERS: 'stub' });
    expect(typeof deps.apiRouter).toBe('function');
  });

  test('accepts an adapters override and does not require provider keys', () => {
    const adapters = createAdapters({ AAL_ADAPTERS: 'stub' });
    const deps = buildDeps(base(), { adapters });
    expect(typeof deps.apiRouter).toBe('function');
  });
});
```

- [ ] **Step 2: Run and confirm the new tests fail**

```powershell
npx jest orchestrator/test/adapter-factory.test.js -t "buildDeps adapter wiring"
```

Expected: `throws at startup when real provider keys are missing` FAILS (current `buildDeps` uses
`stubAdapters()` and never throws). The override test fails or errors because `buildDeps` takes only
one argument and ignores `overrides`.

- [ ] **Step 3: Edit server.js**

In `orchestrator/server.js`, replace this exact block (lines 17 and 22-29 region):

old:
```js
const { createStub } = require('../adapters/stub');
const { executeRun, resumeRun } = require('./index');

function stubAdapters() {
  return {
    'input-ai': createStub(),
    'build-ai': createStub(),
    'qa-ai': createStub(),
    'uat-create': createStub(),
  };
}
```

new:
```js
const { createAdapters } = require('./adapter-factory');
const { executeRun, resumeRun } = require('./index');
```

Replace the `buildDeps` signature line:

old: `function buildDeps(env = process.env) {`
new: `function buildDeps(env = process.env, overrides = {}) {`

Replace the adapters entry inside `createServices({...})`:

old: `    adapters: stubAdapters(),`
new: `    adapters: overrides.adapters || createAdapters(env),`

Replace the `start` function:

old:
```js
function start(env = process.env) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(buildDeps(env));
```

new:
```js
function start(env = process.env, overrides = {}) {
  const port = Number(env.PORT) || 8080;
  const server = createServer(buildDeps(env, overrides));
```

Confirm `createStub` is no longer referenced in server.js:

```powershell
Select-String -Path orchestrator/server.js -Pattern 'createStub|stubAdapters'
```

Expected: no output.

- [ ] **Step 4: Run the tests and confirm they pass**

```powershell
npx jest orchestrator/test/adapter-factory.test.js
```

Expected: `Tests:  12 passed, 12 total`.

- [ ] **Step 5: Commit**

```powershell
git add orchestrator/server.js orchestrator/test/adapter-factory.test.js
git commit -m @'
feat(server): wire adapter factory into buildDeps

buildDeps(env, overrides) and start(env, overrides) replace stubAdapters().
An adapters override bypasses provider keys for run-wiring tests.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```

---

## Task 3: Remove dead gateway scaffolding (D3)

**Files:**
- Modify (conditional): `server/index.js`

- [ ] **Step 1: Check whether the file still exists**

```powershell
Test-Path server/index.js
```

Expected: `True` means continue with Step 2. `False` means the server-consolidation work already
removed it; skip to Step 4 and record "D3 no-op".

- [ ] **Step 2: Remove the gateway import and scaffold**

In `server/index.js`, delete line 24 exactly:

```js
const { createLiteLLMClient, createGatewayAdapter } = require('../adapters/gateway');
```

Then delete this exact block (lines 90-93 before the import is removed; line numbers shift by one):

```js
  const gatewayUrl = process.env.GATEWAY_URL || '';
  const gatewayAdapter = gatewayUrl
    ? createGatewayAdapter(createLiteLLMClient(gatewayUrl, process.env.LITELLM_MASTER_KEY || ''))
    : null;
  void gatewayAdapter;

```

- [ ] **Step 3: Confirm no gateway symbol remains in server code**

```powershell
Select-String -Path server/index.js,orchestrator/server.js -Pattern 'gatewayAdapter|createGatewayAdapter|createLiteLLMClient|GATEWAY_URL'
```

Expected: no output.

- [ ] **Step 4: Run the full suite and compare to the Task 0 baseline**

```powershell
npx jest --silent 2>&1 | Select-Object -Last 8
```

Expected: `Tests:` passed count equals the baseline plus 12 new tests, with no new failures. Read the
`Suites:` line too. If a suite that passed at baseline now fails, stop and report the suite name and
error.

- [ ] **Step 5: Commit (only if server/index.js changed)**

```powershell
git add server/index.js
git commit -m @'
chore(server): remove dead gatewayAdapter scaffold

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
'@
```

---

## Task 4: Final verification

- [ ] **Step 1: Check ASCII-only in new and changed files**

```powershell
Select-String -Path orchestrator/adapter-factory.js,orchestrator/test/adapter-factory.test.js,orchestrator/server.js -Pattern '[^\x00-\x7F]'
```

Expected: no output.

- [ ] **Step 2: Confirm the stub-only path is gone from production**

```powershell
Select-String -Path orchestrator/server.js -Pattern 'stubAdapters'
```

Expected: no output. Stub mode is reachable only through `AAL_ADAPTERS=stub`.

- [ ] **Step 3: Confirm the gateway modules were not modified**

```powershell
git diff --stat main -- adapters/gateway.js adapters/litellm-client.js orchestrator/test/c10-criteria.test.js app/src/api/gatewayClient.js
```

Expected: empty output.

- [ ] **Step 4: Report**

Report the final `Tests:` and `Suites:` lines and the commit hashes from `git log --oneline -3`.

---

## Done criteria

- `orchestrator/adapter-factory.js` exports `createAdapters` and `ADAPTER_KEYS`.
- `orchestrator/server.js` has no `stubAdapters`, `createStub`, or gateway reference, and `buildDeps` and `start` accept `overrides`.
- `orchestrator/test/adapter-factory.test.js` passes all 12 tests.
- Full `npx jest` suite shows no regressions against the Task 0 baseline.
- Gateway modules and their tests are unchanged (D1).
- `server/index.js` gateway scaffold removed if the file still existed (D3).
