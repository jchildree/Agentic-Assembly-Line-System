# Run Wiring Verification Over HTTP Implementation Plan

> **For agentic workers:** Execute task by task. Steps use checkbox (`- [ ]`) syntax. Every task is TDD: write the failing test, run it and see it fail, implement, run it and see it pass, commit. Run all commands from `E:\repos\AALS` (Git Bash or pwsh). ASCII only in every file you write (a pre-commit hook and a global write guard block em-dashes, smart quotes, unicode). Verify test output by reading the Jest summary lines, not only the exit code.

**Goal:** Prove that `POST /runs` and `POST /runs/:id/resume` on the canonical server flow through `orchestrator/services.js` (`startRun` / `resumeRun`) into `executeRun` / `resumeRun` exported by `orchestrator/index.js`, carrying `tenantContext`, the run cap (`defaultCapUsd`, `cap-guard.js`) and the wallet hold/debit (`wallet.js`, `tenant-ledger.js`). Close the wiring defects this review found: no cap validation at the HTTP edge, no wallet hold check before a run starts, resume is not tenant-checked or state-checked before it returns 200, `runId` is not validated before it is joined into a filesystem path, service errors are all mapped to 500, and run logs default to the repo-relative `logs/` directory.

**Architecture:** Three small edits in the existing composition: `services.js` gains a typed `ServiceError` plus pre-flight checks (cap bounds, wallet hold, runId shape, resumable state) that run synchronously before the background executor is fired; `api-router.js` maps `ServiceError` to its status; `server.js` `buildDeps` takes an optional second argument `overrides` with an `adapters` seam. Two test files verify the wiring: `server-dispatch.test.js` (extended, router + services with injected executors) and `server-e2e.test.js` (new, real `createServer` on an ephemeral port with stub adapters, real `executeRun`).

**Tech Stack:** Node 20 (built-in `http`, global `fetch`), `jsonwebtoken` (already a dependency), Jest 29 (`npx jest <path>`; `npm test` runs `jest`).

**Branch:** `feat/ouroboros-console` (never commit to `main`). Create a child branch first if preferred: `git checkout -b feat/ras-run-wiring`.

---

## Seam contracts

### Inputs this plan needs

- From the S1 sibling "adapter-factory" plan (path: `s1-server-consolidation/adapters-runs-cleanup/`): an override seam for adapters. This plan defines the minimal seam itself in Task 4 (`buildDeps(env, overrides)` with `overrides.adapters`). If the adapter-factory plan lands first and already provides an equivalent seam, skip Task 4 Step 3 and keep its name; the e2e test in Task 5 only needs `buildDeps(env, { adapters })` to work.
- From S1 and earlier: `orchestrator/server.js` exports `buildDeps`, `createServer`, `dispatch` (exists today at line 146 of `server.js`).
- From the existing code (no change): `createJwtAuthenticator` (`orchestrator/jwt-verify.js`) expects a JWT with `tenant_id` claim (`orchestrator/auth.js`); `createTenantContext` (`orchestrator/tenant-scope.js`); `creditWallet(baseRunsDir, tenantContext, { amountUsd, stripeRef, idemKey })`, `balanceOf(baseRunsDir, tenantContext)` (`orchestrator/wallet.js`); `readTenantLedger(baseRunsDir, tenantContext)` (`orchestrator/tenant-ledger.js`); `readSnapshot`, `writeSnapshot` (`orchestrator/snapshot.js`); `TERMINAL` set (`orchestrator/states.js`, currently `PHASE_COMPLETE`, `ABORTED`); `createStub({status, costUsd})` (`adapters/stub.js`).
- Behaviour of `executeRun` (orchestrator/index.js): scopes its run dir to `<runsDir>/<tenantId>/<runId>`; on a clean finish to `OWNER_UAT` it writes `cost-report.json` with `finalState` and writes NO `snapshot.json`; per-phase debit goes to the tenant ledger when `tenantContext` and `walletConfig` are both set.

### Outputs this plan provides

- `orchestrator/services.js` exports `{ createServices, ServiceError }`. `ServiceError` has `name === 'ServiceError'` and numeric `status`. `createServices` accepts `config.maxRunCapUsd` (default 50), `config.requireBalance` (default true), `config.logsDir` (default `'logs'`).
- `startRun(tenantContext, { prompt, capUsd })` throws `ServiceError` 400 for a bad cap, `ServiceError` 402 when `balanceOf < cap` (only when `requireBalance`), else returns `{ runId, capUsd, state: 'INPUT_RUNNING' }` and fires the executor with `{ runId, capUsd, adapters, runsDir, logsDir, tenantContext, walletConfig, prompt }`.
- `resumeRun(tenantContext, runId)` throws `ServiceError` 404 for an invalid runId or a run not owned by the tenant, `ServiceError` 409 for a run with no snapshot or a terminal snapshot, else returns `{ runId, resuming: true }`.
- `getRun` returns `{ runId, state: null, found: false }` for an invalid runId (no filesystem access).
- `orchestrator/api-router.js` maps a `ServiceError` thrown by any service op to `{ status: err.status, body: { error: err.message } }`. Other errors stay 500.
- `orchestrator/server.js` `buildDeps(env = process.env, overrides = {})` uses `overrides.adapters` when given, and reads `AAL_LOGS_DIR` (default `logs`) and `AAL_MAX_RUN_CAP_USD` (default 50).
- Consumers: S2 (security hardening) owns JWT fail-closed config and generic error bodies; S3 (data and billing) replaces the wallet hold check with a transactional reservation. This plan documents the current check as a non-transactional pre-check (see Known limitations).

### Known limitations (documented, not fixed here)

- The wallet check is a read-then-start pre-check, not a reservation. Two concurrent `POST /runs` for the same tenant can both pass when the balance covers one run. S3 owns the transactional hold.
- `resumeRun` in services still resumes with `newCapUsd: defaultCapUsd`, not the cap the run originally had. Preserved as-is.
- Error bodies for 500 still include `detail: err.message`. S2 owns generic error bodies.

---

## Files touched (exact)

| Path | Change |
|------|--------|
| `orchestrator/services.js` | Modify: `ServiceError`, cap/wallet/runId/resumable pre-checks, logsDir pass-through |
| `orchestrator/api-router.js` | Modify: map `ServiceError` status in the catch |
| `orchestrator/server.js` | Modify: `buildDeps(env, overrides)` adapters seam, `AAL_LOGS_DIR`, `AAL_MAX_RUN_CAP_USD` |
| `orchestrator/test/services.test.js` | Modify: one `createServices` call in the startRun test gets `requireBalance: false` (Task 2 Step 4) |
| `orchestrator/test/server-dispatch.test.js` | Modify: append a `describe` block (existing 4 tests untouched) |
| `orchestrator/test/server-e2e.test.js` | Create |

No other files. No change to `index.js`, `wallet.js`, `tenant-ledger.js`, `cap-guard.js`.

---

## Task 0: Baseline

- [ ] **Step 1: Record the baseline suite**

Run from `E:\repos\AALS`:

```bash
npx jest --silent 2>&1 | tail -n 8
```

Expected: a summary block containing `Test Suites:` and `Tests:` lines. Copy the exact `Tests:` line into your working notes as BASELINE. If any suite already fails, record which one; those failures are pre-existing and out of scope. Do not continue past a new failure you caused.

- [ ] **Step 2: Confirm the three services call sites read as described**

```bash
grep -n "function startRun\|function resumeRun\|function getRun\|runExecutor({\|runResumer({" orchestrator/services.js
```

Expected: five matching lines, `startRun` near line 103, `resumeRun` near line 123, `getRun` near line 96.

---

## Task 1: Red tests in server-dispatch.test.js (router + services wiring)

**Files:**
- Modify: `orchestrator/test/server-dispatch.test.js` (append only)

- [ ] **Step 1: Append the wiring block**

Add these lines at the TOP of `orchestrator/test/server-dispatch.test.js`, directly after the existing `const { dispatch } = require('../server');` line:

```js
const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const { createApiRouter } = require('../api-router');
const { createServices } = require('../services');
const { createJwtAuthenticator } = require('../jwt-verify');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet } = require('../wallet');
const { writeSnapshot } = require('../snapshot');

const WIRE_SECRET = 'wire-test-secret-0123456789abcdef';
```

Then append at the END of the file:

```js
function wireToken(tenantId) {
  return jwt.sign({ tenant_id: tenantId }, WIRE_SECRET, { algorithm: 'HS256' });
}

function wire({ credit = 100, runExecutor, runResumer, config = {} } = {}) {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-wire-'));
  if (credit > 0) {
    creditWallet(runsDir, createTenantContext('tenant-a'), { amountUsd: credit, idemKey: 'seed-' + credit });
  }
  const services = createServices({
    runsDir,
    config: { defaultCapUsd: 5, maxRunCapUsd: 50, ...config },
    runExecutor: runExecutor || jest.fn(async () => {}),
    runResumer: runResumer || jest.fn(async () => {}),
    idGen: () => 'run-1',
  });
  const apiRouter = createApiRouter({
    authenticate: createJwtAuthenticator({ secretOrPublicKey: WIRE_SECRET, algorithms: ['HS256'] }).authenticate,
    services,
  });
  const req = (method, p, tenantId, body = {}) => apiRouter({
    method,
    path: p,
    headers: { authorization: 'Bearer ' + wireToken(tenantId) },
    body,
  });
  return { runsDir, services, apiRouter, req };
}

const flush = () => new Promise(r => setImmediate(r));

let wireDirs = [];
afterEach(() => {
  for (const d of wireDirs) fs.rmSync(d, { recursive: true, force: true });
  wireDirs = [];
});
function track(w) { wireDirs.push(w.runsDir); return w; }

describe('POST /runs wiring: cap, wallet hold, executor handoff', () => {
  test('a run starts with tenantContext, the default cap and the logsDir', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ runExecutor }));
    const out = await w.req('POST', '/runs', 'tenant-a', { prompt: 'build X' });
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ runId: 'run-1', capUsd: 5, state: 'INPUT_RUNNING' });
    await flush();
    expect(runExecutor).toHaveBeenCalledTimes(1);
    const args = runExecutor.mock.calls[0][0];
    expect(args.tenantContext.tenantId).toBe('tenant-a');
    expect(args.capUsd).toBe(5);
    expect(args.runsDir).toBe(w.runsDir);
    expect(args.logsDir).toBe('logs');
    expect(args.prompt).toBe('build X');
  });

  test('cap refusal: zero, non-numeric and above-max caps return 400 and never start a run', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ runExecutor }));
    for (const capUsd of [0, -1, 'abc', 51]) {
      const out = await w.req('POST', '/runs', 'tenant-a', { capUsd });
      expect(out.status).toBe(400);
      expect(out.body.error).toMatch(/capUsd must be a number > 0 and <= 50/);
    }
    await flush();
    expect(runExecutor).not.toHaveBeenCalled();
  });

  test('insufficient wallet: a balance below the cap returns 402 and never starts a run', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ credit: 4, runExecutor }));
    const out = await w.req('POST', '/runs', 'tenant-a', { capUsd: 5 });
    expect(out.status).toBe(402);
    expect(out.body.error).toMatch(/insufficient wallet balance/);
    await flush();
    expect(runExecutor).not.toHaveBeenCalled();
  });

  test('a balance exactly equal to the cap passes the hold check', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ credit: 5, runExecutor }));
    const out = await w.req('POST', '/runs', 'tenant-a', { capUsd: 5 });
    expect(out.status).toBe(200);
  });

  test('requireBalance false skips the hold check (used only by unit tests)', async () => {
    const runExecutor = jest.fn(async () => {});
    const w = track(wire({ credit: 0, runExecutor, config: { requireBalance: false } }));
    const out = await w.req('POST', '/runs', 'tenant-a', {});
    expect(out.status).toBe(200);
  });
});

describe('POST /runs/:id/resume wiring: tenant scope, state, runId shape', () => {
  function seedPaused(w, tenantId, runId, state) {
    writeSnapshot(path.join(w.runsDir, tenantId), runId, {
      state, envelopePath: null, totalCostUsd: 0.5, reason: 'cap_would_exceed',
    });
  }

  test('the owning tenant resumes a paused run: 200 and runResumer gets the tenantContext', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-paused', 'BUILD_RUNNING');
    const out = await w.req('POST', '/runs/run-paused/resume', 'tenant-a', {});
    expect(out).toEqual({ status: 200, body: { runId: 'run-paused', resuming: true } });
    await flush();
    expect(runResumer).toHaveBeenCalledTimes(1);
    expect(runResumer.mock.calls[0][0].tenantContext.tenantId).toBe('tenant-a');
    expect(runResumer.mock.calls[0][0].runId).toBe('run-paused');
  });

  test('tenant B cannot resume tenant A run: 404 and the snapshot is not touched', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-a', 'BUILD_RUNNING');
    const snapPath = path.join(w.runsDir, 'tenant-a', 'run-a', 'snapshot.json');
    const before = fs.readFileSync(snapPath, 'utf8');
    const out = await w.req('POST', '/runs/run-a/resume', 'tenant-b', {});
    expect(out.status).toBe(404);
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
    expect(fs.readFileSync(snapPath, 'utf8')).toBe(before);
  });

  test('a terminal snapshot (PHASE_COMPLETE or ABORTED) returns 409 and never resumes', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-done', 'PHASE_COMPLETE');
    seedPaused(w, 'tenant-a', 'run-dead', 'ABORTED');
    for (const id of ['run-done', 'run-dead']) {
      const out = await w.req('POST', '/runs/' + id + '/resume', 'tenant-a', {});
      expect(out.status).toBe(409);
      expect(out.body.error).toMatch(/terminal/);
    }
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
  });

  test('a run with only a cost-report (clean OWNER_UAT finish, no snapshot) returns 409', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    const dir = path.join(w.runsDir, 'tenant-a', 'run-clean');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cost-report.json'), JSON.stringify({ finalState: 'OWNER_UAT', total_usd: 0.03 }));
    const out = await w.req('POST', '/runs/run-clean/resume', 'tenant-a', {});
    expect(out.status).toBe(409);
    expect(out.body.error).toMatch(/not resumable/);
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
  });

  test('a traversal runId returns 404 before any filesystem read', async () => {
    const runResumer = jest.fn(async () => {});
    const w = track(wire({ runResumer }));
    seedPaused(w, 'tenant-a', 'run-a', 'BUILD_RUNNING');
    const out = await w.req('POST', '/runs/..%2F..%2Ftenant-a%2Frun-a/resume', 'tenant-b', {});
    expect(out.status).toBe(404);
    await flush();
    expect(runResumer).not.toHaveBeenCalled();
  });

  test('GET /runs/:id for another tenant reports found false, not the other tenant state', async () => {
    const w = track(wire());
    seedPaused(w, 'tenant-a', 'run-a', 'BUILD_RUNNING');
    const out = await w.req('GET', '/runs/run-a', 'tenant-b', {});
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ runId: 'run-a', state: null, found: false });
  });
});
```

The `wire()` helper returns exactly `{ runsDir, services, apiRouter, req }`. `jest` is a Jest global; no import is needed.

- [ ] **Step 2: Run and confirm red**

```bash
npx jest orchestrator/test/server-dispatch.test.js 2>&1 | tail -n 60
```

Expected RED (these fail on the current code): `cap refusal` (current code returns 200 for 0/-1/51 and uses default for 'abc'), `insufficient wallet` (current code returns 200), `tenant B cannot resume` (current code returns 200), `terminal snapshot` (current code returns 200), `cost-report only` (200), `traversal runId` (200), `a run starts with ... logsDir` (`logsDir` undefined). The following must already PASS: `the owning tenant resumes a paused run`, `a balance exactly equal`, `requireBalance false`, `GET /runs/:id for another tenant`. Record the actual `Tests:` line. If a case you expected red is green, stop and investigate before editing source.

- [ ] **Step 3: Commit the red tests**

```bash
git add orchestrator/test/server-dispatch.test.js
git commit -m "test(runs): wiring cases for cap, wallet hold, tenant-scoped resume

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Green the services.js pre-checks

**Files:**
- Modify: `orchestrator/services.js`
- Modify: `orchestrator/test/services.test.js` (one call site)

- [ ] **Step 1: Add the imports and the ServiceError class**

In `orchestrator/services.js`, replace the three existing top-level require lines:

```js
const { balanceOf } = require('./wallet');
const { runsRemaining, avgRunCost } = require('./runs-estimator');
const { readSnapshot } = require('./snapshot');
```

with:

```js
const { balanceOf } = require('./wallet');
const { runsRemaining, avgRunCost } = require('./runs-estimator');
const { readSnapshot } = require('./snapshot');
const { TERMINAL } = require('./states');

const RUN_ID = /^[A-Za-z0-9_-]+$/;

class ServiceError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
  }
}

function resumeRefusal(dir, runId) {
  if (!RUN_ID.test(runId)) return new ServiceError(404, 'run not found');
  const snap = readSnapshot(dir, runId);
  if (!snap) {
    return readRunState(dir, runId)
      ? new ServiceError(409, 'run is not resumable (no snapshot)')
      : new ServiceError(404, 'run not found');
  }
  if (TERMINAL.has(snap.state)) {
    return new ServiceError(409, 'run is terminal (' + snap.state + ')');
  }
  return null;
}
```

Note: `readSnapshot` is called only after the `RUN_ID` guard, so a traversal token never reaches `path.join`.

- [ ] **Step 2: Read the three config values and the logs dir**

Inside `createServices`, replace the `createServices({` parameter header line group so it reads:

```js
function createServices({
  runsDir = 'runs',
  logsDir = 'logs',
  config = {},
  adapters = {},
  stripeAdapter = null,
  tenantStore = null,
  runExecutor,
  runResumer,
  idGen = () => 'run-' + new Date().toISOString().replace(/[:.]/g, '-'),
} = {}) {
```

Then, directly below the existing `const stripeTestPaymentMethod = ...` line, add:

```js
  const maxRunCapUsd = Number.isFinite(config.maxRunCapUsd) ? config.maxRunCapUsd : 50;
  const requireBalance = config.requireBalance !== false;
```

Note: `logsDir` is a top-level option (like `runsDir`), not a `config` key. `buildDeps` in Task 4 passes it at top level.

- [ ] **Step 3: Replace getRun, startRun and resumeRun**

Replace the existing `getRun` function body with:

```js
  function getRun(tenantContext, runId) {
    if (!RUN_ID.test(runId)) return { runId, state: null, found: false };
    const dir = path.join(runsDir, tenantContext.tenantId);
    const run = readRunState(dir, runId);
    if (!run) return { runId, state: null, found: false };
    return { ...run, found: true };
  }
```

Replace the existing `startRun` function with:

```js
  function startRun(tenantContext, { prompt, capUsd } = {}) {
    if (typeof runExecutor !== 'function') {
      throw new Error('runExecutor is required to start a run');
    }
    if (capUsd !== undefined && capUsd !== null &&
        (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > maxRunCapUsd)) {
      throw new ServiceError(400, 'capUsd must be a number > 0 and <= ' + maxRunCapUsd);
    }
    const cap = Number.isFinite(capUsd) ? capUsd : defaultCapUsd;
    if (requireBalance && balanceOf(runsDir, tenantContext) < cap) {
      throw new ServiceError(402, 'insufficient wallet balance to hold the run cap');
    }
    const runId = idGen();
    Promise.resolve()
      .then(() => runExecutor({
        runId,
        capUsd: cap,
        adapters,
        runsDir,
        logsDir,
        tenantContext,
        walletConfig: config.walletConfig || null,
        prompt,
      }))
      .catch(err => { console.error('[AAL] run ' + runId + ' failed: ' + err.message); });
    return { runId, capUsd: cap, state: 'INPUT_RUNNING' };
  }
```

Replace the existing `resumeRun` function with:

```js
  function resumeRun(tenantContext, runId) {
    if (typeof runResumer !== 'function') {
      throw new Error('runResumer is required to resume a run');
    }
    const refusal = resumeRefusal(path.join(runsDir, tenantContext.tenantId), runId);
    if (refusal) throw refusal;
    Promise.resolve()
      .then(() => runResumer({ runId, newCapUsd: defaultCapUsd, adapters, runsDir, logsDir, tenantContext }))
      .catch(err => { console.error('[AAL] resume ' + runId + ' failed: ' + err.message); });
    return { runId, resuming: true };
  }
```

Replace the final export line `module.exports = { createServices };` with:

```js
module.exports = { createServices, ServiceError };
```

- [ ] **Step 4: Keep the existing unit test honest about its fixture**

In `orchestrator/test/services.test.js`, in the test named `startRun fires the injected executor ...`, change:

```js
    config: { defaultCapUsd: 7 },
```

to:

```js
    config: { defaultCapUsd: 7, requireBalance: false },
```

Reason: that fixture has no wallet credit; the hold check would otherwise (correctly) refuse it. No other line in that file changes. If another existing `startRun` case in `services.test.js` fails after Step 6, apply the same one-key change to its `config` object and record it in the commit message.

- [ ] **Step 5: Map ServiceError in the router**

In `orchestrator/api-router.js`, replace:

```js
    } catch (err) {
      return { status: 500, body: { error: 'internal', detail: err.message } };
    }
```

with:

```js
    } catch (err) {
      if (err && err.name === 'ServiceError') {
        return { status: err.status, body: { error: err.message } };
      }
      return { status: 500, body: { error: 'internal', detail: err.message } };
    }
```

- [ ] **Step 6: Run and confirm green**

```bash
npx jest orchestrator/test/server-dispatch.test.js orchestrator/test/services.test.js orchestrator/test/api-router.test.js 2>&1 | tail -n 40
```

Expected: `Tests:` line shows 0 failed across the three suites. The `Test Suites:` line shows 3 passed. Read the per-test lines; the 11 new cases in Task 1 must all show PASS (the 4 pre-existing dispatch tests too).

- [ ] **Step 7: Commit**

```bash
git add orchestrator/services.js orchestrator/api-router.js orchestrator/test/services.test.js
git commit -m "fix(runs): pre-check cap, wallet hold, runId and resumable state before start/resume

ServiceError carries an HTTP status; api-router maps it instead of 500.
Run logs now default to the logsDir option, not the process cwd.

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Verify the tenant path is the only run path

**Files:** none modified. Verification only.

- [ ] **Step 1: Confirm no unscoped run read remains in services**

```bash
grep -n "path.join(runsDir" orchestrator/services.js
```

Expected: every match is `path.join(runsDir, tenantContext.tenantId)` or `path.join(runsDir, tenantContext.tenantId)` inside `listRuns`, `getRun`, `resumeRun`. No match uses bare `runsDir` with a `runId` join. If one does, fix it in Task 2 before continuing.

---

## Task 4: Adapter override seam and env wiring in server.js

**Files:**
- Modify: `orchestrator/server.js`

- [ ] **Step 1: Write the failing check first**

Run:

```bash
node -e "const s=require('./orchestrator/server'); const d=s.buildDeps({AAL_RUNS_DIR:'x',AAL_TENANT_STORE:'x.json'}, {adapters:{}}); console.log(Object.keys(d))"
```

Expected RED: the output is `[ 'apiRouter', 'webhookHandler', 'tenantStore' ]` and the adapters argument is ignored. Confirm by temporarily noting that `services` has the stub adapters; this is the behaviour Task 5 needs to change. (Do not create any `x` or `x.json` file: `createTenantStore` only reads, so this is safe.)

- [ ] **Step 2: Change the buildDeps signature and wiring**

In `orchestrator/server.js`, change the function header:

```js
function buildDeps(env = process.env) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
```

to:

```js
function buildDeps(env = process.env, overrides = {}) {
  const runsDir = env.AAL_RUNS_DIR || 'runs';
  const logsDir = env.AAL_LOGS_DIR || 'logs';
```

In the `config` object, add this key next to `minTopUpUsd`:

```js
    maxRunCapUsd: Number(env.AAL_MAX_RUN_CAP_USD) || 50,
```

In the `createServices({ ... })` call, replace `adapters: stubAdapters(),` with:

```js
    logsDir,
    adapters: overrides.adapters || stubAdapters(),
```

- [ ] **Step 3: Verify the seam**

Re-run the Step 1 command. Expected: the printed key list is unchanged (`apiRouter`, `webhookHandler`, `tenantStore`), and the command exits 0. Then run:

```bash
npx jest orchestrator/test/server-dispatch.test.js 2>&1 | tail -n 6
```

Expected: `Tests:` shows 0 failed.

- [ ] **Step 4: Commit**

```bash
git add orchestrator/server.js
git commit -m "feat(server): buildDeps adapter override seam, AAL_LOGS_DIR and AAL_MAX_RUN_CAP_USD

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: End-to-end test over real HTTP

**Files:**
- Create: `orchestrator/test/server-e2e.test.js`

- [ ] **Step 1: Write the test file**

Create `orchestrator/test/server-e2e.test.js` with exactly this content:

```js
'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { buildDeps, createServer } = require('../server');
const { createStub } = require('../../adapters/stub');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet, balanceOf } = require('../wallet');
const { readTenantLedger } = require('../tenant-ledger');

const SECRET = 'e2e-test-secret-0123456789abcdef';
const TERMINAL_OK = ['OWNER_UAT', 'PHASE_COMPLETE', 'ABORTED'];

let tmp, runsDir, logsDir, server, base;
let runIdA;

function stubs() {
  return {
    'input-ai': createStub({ status: 'OK', costUsd: 0.01 }),
    'build-ai': createStub({ status: 'OK', costUsd: 0.01 }),
    'qa-ai': createStub({ status: 'OK', costUsd: 0.01 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 }),
  };
}

function token(tenantId) {
  return jwt.sign({ tenant_id: tenantId }, SECRET, { algorithm: 'HS256' });
}

async function call(method, p, tenantId, body) {
  const headers = { 'content-type': 'application/json' };
  if (tenantId) headers.authorization = 'Bearer ' + token(tenantId);
  const res = await fetch(base + p, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function pollTerminal(tenantId, runId) {
  const deadline = Date.now() + 15000;
  for (;;) {
    const r = await call('GET', '/runs/' + runId, tenantId);
    if (r.status === 200 && r.body.found && TERMINAL_OK.includes(r.body.state)) return r.body;
    if (Date.now() > deadline) {
      throw new Error('run ' + runId + ' not terminal: ' + JSON.stringify(r.body));
    }
    await new Promise(res => setTimeout(res, 50));
  }
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-e2e-'));
  runsDir = path.join(tmp, 'runs');
  logsDir = path.join(tmp, 'logs');
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
  const deps = buildDeps(
    {
      AAL_RUNS_DIR: runsDir,
      AAL_LOGS_DIR: logsDir,
      AAL_TENANT_STORE: path.join(tmp, 'tenant-store.json'),
      JWT_SECRET: SECRET,
      JWT_ALG: 'HS256',
    },
    { adapters: stubs() }
  );
  server = createServer(deps);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});

afterAll(async () => {
  await new Promise(r => server.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

test('POST /runs with a funded wallet returns 200, the run reaches OWNER_UAT, and the wallet is debited', async () => {
  creditWallet(runsDir, createTenantContext('tenant-a'), { amountUsd: 20, idemKey: 'e2e-seed-a' });
  const start = await call('POST', '/runs', 'tenant-a', { prompt: 'e2e build', capUsd: 5 });
  expect(start.status).toBe(200);
  expect(start.body.state).toBe('INPUT_RUNNING');
  expect(start.body.capUsd).toBe(5);
  runIdA = start.body.runId;

  const terminal = await pollTerminal('tenant-a', runIdA);
  expect(terminal.state).toBe('OWNER_UAT');

  const report = JSON.parse(
    fs.readFileSync(path.join(runsDir, 'tenant-a', runIdA, 'cost-report.json'), 'utf8')
  );
  expect(report.finalState).toBe('OWNER_UAT');
  expect(fs.existsSync(path.join(runsDir, 'tenant-a', runIdA, 'snapshot.json'))).toBe(false);

  const debits = readTenantLedger(runsDir, createTenantContext('tenant-a')).filter(r => r.kind === 'debit');
  expect(debits.length).toBeGreaterThan(0);
  expect(debits.every(r => r.run_id === runIdA)).toBe(true);
  expect(balanceOf(runsDir, createTenantContext('tenant-a'))).toBeLessThan(20);
});

test('cap refusal over HTTP: zero and above-max caps return 400 and create no run directory', async () => {
  const before = fs.readdirSync(path.join(runsDir, 'tenant-a')).length;
  const zero = await call('POST', '/runs', 'tenant-a', { capUsd: 0 });
  const huge = await call('POST', '/runs', 'tenant-a', { capUsd: 999 });
  expect(zero.status).toBe(400);
  expect(huge.status).toBe(400);
  expect(fs.readdirSync(path.join(runsDir, 'tenant-a')).length).toBe(before);
});

test('insufficient wallet over HTTP: a tenant with no credit gets 402 and no run is created', async () => {
  const start = await call('POST', '/runs', 'tenant-c', { capUsd: 5 });
  expect(start.status).toBe(402);
  expect(fs.existsSync(path.join(runsDir, 'tenant-c'))).toBe(false);
});

test('resume of a cleanly finished run returns 409 (no snapshot, nothing to resume)', async () => {
  const r = await call('POST', '/runs/' + runIdA + '/resume', 'tenant-a', {});
  expect(r.status).toBe(409);
});

test('tenant B cannot see, resume or disturb tenant A run', async () => {
  const reportPath = path.join(runsDir, 'tenant-a', runIdA, 'cost-report.json');
  const before = fs.readFileSync(reportPath, 'utf8');

  const get = await call('GET', '/runs/' + runIdA, 'tenant-b');
  expect(get.status).toBe(200);
  expect(get.body.found).toBe(false);

  const resume = await call('POST', '/runs/' + runIdA + '/resume', 'tenant-b', {});
  expect(resume.status).toBe(404);

  expect(fs.readFileSync(reportPath, 'utf8')).toBe(before);
  const list = await call('GET', '/runs', 'tenant-b');
  expect(list.body.runs).toEqual([]);
});

test('traversal runId is rejected with 404 on resume and reported not-found on GET', async () => {
  const resume = await call('POST', '/runs/..%2F..%2Ftenant-a%2F' + runIdA + '/resume', 'tenant-a', {});
  expect(resume.status).toBe(404);
  const get = await call('GET', '/runs/..%2F..%2Ftenant-a%2F' + runIdA, 'tenant-a');
  expect(get.status).toBe(200);
  expect(get.body.found).toBe(false);
});

test('unauthenticated POST /runs fails closed with 401 and starts nothing', async () => {
  const before = fs.readdirSync(path.join(runsDir, 'tenant-a')).length;
  const r = await call('POST', '/runs', null, { capUsd: 5 });
  expect(r.status).toBe(401);
  expect(fs.readdirSync(path.join(runsDir, 'tenant-a')).length).toBe(before);
});
```

Note on the `/runs` list assertion: `GET /runs` for `tenant-b` returns `{ runs: [] }` only if `tenant-b` has no directory; `listRuns` returns `{ runs: [] }` when the dir is missing. The traversal GET in the test uses a `tenant-a` token, which is intentional: it proves the runId is refused even for the owner.

- [ ] **Step 2: Run and read the output**

```bash
npx jest orchestrator/test/server-e2e.test.js --verbose 2>&1 | tail -n 40
```

Expected: 6 tests, each shown as `PASS` with its name, and `Tests: 6 passed, 6 total`. Any failure message must be read in full. If the happy-path test fails because `terminal.state` is not `OWNER_UAT`, print the `pollTerminal` error and the run `cost-report.json`. `orchestrator/test/tenant-run-integration.test.js` reaches `OWNER_UAT` with the same stub costs, so a different state is a real wiring defect to fix in `services.js` or `index.js` (not in the test). Do not loosen `TERMINAL_OK` to hide it.

- [ ] **Step 3: Commit**

```bash
git add orchestrator/test/server-e2e.test.js
git commit -m "test(server): end-to-end run wiring over real HTTP with stub adapters

Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Full suite and evidence

- [ ] **Step 1: Run the full suite and read the summary**

```bash
npm test 2>&1 | tail -n 15
```

Expected: `Test Suites:` and `Tests:` lines. `Tests:` must equal BASELINE plus 17 new cases with 0 failed. The dispatch additions are 5 tests in the first describe and 6 in the second (11 total); the e2e file has 6. So the expected delta is `+17` tests and `+1` suite. If the delta differs, grep `^\s*test(` in the two files and reconcile the count in your notes; a mismatch is a bug in the plan, not a reason to skip tests.

- [ ] **Step 2: Confirm the server still boots and reports health**

```bash
node -e "const s=require('./orchestrator/server'); const srv=s.createServer(s.buildDeps({AAL_RUNS_DIR:require('os').tmpdir()+'/aal-boot',AAL_TENANT_STORE:require('os').tmpdir()+'/aal-boot-tenants.json',JWT_SECRET:'boot-secret-0123456789abcdef'})); srv.listen(0,'127.0.0.1',async()=>{const p=srv.address().port; const r=await fetch('http://127.0.0.1:'+p+'/wallet'); console.log('GET /wallet without token ->', r.status); srv.close();});"
```

Expected output line: `GET /wallet without token -> 401`. Any other status is a regression to investigate.

- [ ] **Step 3: Check ASCII only in files this plan touched**

```bash
grep -nP "[^\x00-\x7F]" orchestrator/services.js orchestrator/api-router.js orchestrator/server.js orchestrator/test/server-dispatch.test.js orchestrator/test/server-e2e.test.js orchestrator/test/services.test.js || echo "ASCII ok"
```

Expected: `ASCII ok`.

---

## Task 7: Finish

- [ ] **Step 1: Review the diff**

```bash
git diff main --stat -- orchestrator/services.js orchestrator/api-router.js orchestrator/server.js orchestrator/test/server-dispatch.test.js orchestrator/test/server-e2e.test.js orchestrator/test/services.test.js
```

Expected: exactly the six files listed in "Files touched", no others.

- [ ] **Step 2: Report results**

Report to the coordinator: the BASELINE and final `Tests:` lines verbatim, the list of red cases seen in Task 1 Step 2, the `GET /wallet -> 401` line, and any services.test.js case that needed `requireBalance: false` beyond the one in Task 2 Step 4. Do not push; the S1 stitch step pushes after all S1 plans merge.

---

## Self-review notes (for the executor)

- Every behaviour change in Task 2 has a red test in Task 1 that fails before the change. Task 2 Step 4 is the only edit to an existing test and it is a fixture change, not an assertion change.
- The resume happy path (200) is covered deterministically in `server-dispatch.test.js` with an injected `runResumer`. It is deliberately not in the e2e file, because a seeded `BUILD_RUNNING` snapshot has no envelope and its outcome depends on the executor's handling of a null envelope path.
- `balanceOf` is the only wallet read used by the hold check; `debitWallet` remains the per-phase debit inside `executeRun`, unchanged.
