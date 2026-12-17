# Port alerts, list-runs, Sentry init, and webhook path unification - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Plan ID:** s1 / edge-port / alerts-list-runs-sentry
**ADR:** docs/superpowers/adrs/0002-launch-readiness-scope.md (section 1, server consolidation)
**Branch:** feat/ouroboros-console (do not commit to main)

## Goal

Move the four edge concerns that currently live only in the legacy `server/index.js` into the canonical `orchestrator/server.js`, without deleting `server/`:

1. Low-balance Slack alerts (`orchestrator/alerts.js`) fired from the wallet read path, non-blocking.
2. Run listing helper (`orchestrator/list-runs.js`) ported as a dependency-free module.
3. Sentry initialisation (guarded by `SENTRY_DSN`) and `Sentry.captureException` in the `createServer` catch block.
4. Confirm a single Stripe webhook route, `POST /stripe/webhook`, and lock it with a test.

The legacy `server/alerts.js` and `server/list-runs.js` are NOT deleted here, because `server/index.js` still requires them. Deletion of `server/` happens in a later plan step (ADR section 1).

## Seam Contracts

**Inputs this plan needs (must already exist on the branch):**
- `orchestrator/server.js` exports `{ dispatch, buildDeps, createServer, start }` (true today).
- `orchestrator/services.js` exports `createServices` and its `getWallet(tenantContext)` returns `{ balanceUsd, avgRunCostUsd, runsRemaining }` (true today, line ~52).
- `orchestrator/snapshot.js` exports `readSnapshot(runsDir, runId)` (true today).
- `@sentry/node` is already in `package.json` dependencies (`^10.71.0`). No install step is needed.

**Outputs this plan provides (consumed by other plans):**
- `orchestrator/alerts.js` exports `{ checkAndAlertBalance, _resetAlertsForTesting }` and `LOW_BALANCE_THRESHOLD_USD` is 2.00.
- `orchestrator/list-runs.js` exports `{ listRunsFromDir }`.
- `createServices` accepts a new optional option `onBalance(tenantId, balanceUsd)` (default no-op). Plans that build a hosted service (s2 security, s3 billing) may replace the callback but must keep the signature.
- `orchestrator/server.js` initialises Sentry when `SENTRY_DSN` is set and reports unhandled request errors to Sentry.
- The Stripe webhook contract is `POST /stripe/webhook` on `orchestrator/server.js` only. Plans s4 (deploy, Stripe dashboard config) must use this path.

## Files Touched (exact)

| Action | Path |
|---|---|
| git mv | `server/alerts.test.js` -> `orchestrator/test/alerts.test.js` |
| git mv | `server/list-runs.test.js` -> `orchestrator/test/list-runs.test.js` |
| Create | `orchestrator/alerts.js` |
| Create | `orchestrator/list-runs.js` |
| Modify | `orchestrator/services.js` (add `onBalance` option, call it in `getWallet`) |
| Modify | `orchestrator/server.js` (require alerts, require Sentry, init Sentry, wire `onBalance`, `captureException` in catch) |
| Modify | `orchestrator/test/services.test.js` (new onBalance test) |
| Create | `orchestrator/test/server-sentry.test.js` (captureException test) |
| Modify | `orchestrator/test/server-dispatch.test.js` (legacy path and dispatch assertions) |
| Create | `orchestrator/test/server-error-path.test.js` (500 path over a real socket) |
| Not touched | `server/index.js`, `server/alerts.js`, `server/list-runs.js`, `server/auth.js`, `server/render.yaml` |

Doc check (Task 5) may touch a doc file only if the grep in Task 5 finds a stale `/webhooks/stripe` reference outside `server/`. Current repo state: none found in `docs/` or `.env.example`, so no doc edit is expected.

## Conventions for the executor

- ASCII only in all files and commit messages. Use `-` and straight quotes.
- Run tests with `npx jest <path>` from `E:\repos\AALS` (PowerShell 7 or Git Bash). Expected last line format: `Tests:       N passed, N total`.
- Commit after each task. Every commit message ends with:
  `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`

---

## Task 1: Port low-balance alerts module (TDD)

**Files:**
- Move: `server/alerts.test.js` -> `orchestrator/test/alerts.test.js`
- Create: `orchestrator/alerts.js`

- [ ] **Step 1: Move the test file with git mv**

Run (PowerShell or Git Bash, from `E:\repos\AALS`):

```bash
git mv server/alerts.test.js orchestrator/test/alerts.test.js
```

Expected: no output, exit 0. `git status --short` shows `R  server/alerts.test.js -> orchestrator/test/alerts.test.js`.

- [ ] **Step 2: Fix the require path in the moved test**

In `orchestrator/test/alerts.test.js`, replace line 2:

```js
const { checkAndAlertBalance, _resetAlertsForTesting } = require('./alerts');
```

with:

```js
const { checkAndAlertBalance, _resetAlertsForTesting } = require('../alerts');
```

No other lines change. The `process.env` and `global.fetch` handling in the existing tests is kept as-is.

- [ ] **Step 3: Run the test and confirm it fails (module missing)**

```bash
npx jest orchestrator/test/alerts.test.js
```

Expected: `Cannot find module '../alerts'` and `Test Suites: 1 failed, 1 total`.

- [ ] **Step 4: Create `orchestrator/alerts.js`**

Create the file with exactly this content (identical logic to `server/alerts.js`, with the module path unchanged because it has no relative requires):

```js
'use strict';

const LOW_BALANCE_THRESHOLD_USD = 2.00;

// one alert per tenant per server process lifetime; resets on restart
const ALERT_COOLDOWN_MS = 60 * 60 * 1000;
const _alertedAt = new Map();

async function notifyLowBalance(tenantId, balanceUsd) {
  const url = process.env.OPERATOR_SLACK_URL;
  if (!url) return;
  const msg = '[AAL] Low wallet balance: tenant=' + tenantId + ' balance=$' + balanceUsd.toFixed(2);
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: msg }),
    });
  } catch {
    // alert failure must never crash the billing path
  }
}

async function checkAndAlertBalance(tenantId, balanceUsd) {
  if (balanceUsd >= LOW_BALANCE_THRESHOLD_USD) {
    _alertedAt.delete(tenantId);
    return;
  }
  const last = _alertedAt.get(tenantId);
  if (!last || Date.now() - last > ALERT_COOLDOWN_MS) {
    _alertedAt.set(tenantId, Date.now());
    await notifyLowBalance(tenantId, balanceUsd);
  }
}

function _resetAlertsForTesting() { _alertedAt.clear(); }

module.exports = { checkAndAlertBalance, _resetAlertsForTesting };
```

- [ ] **Step 5: Run the test and confirm it passes**

```bash
npx jest orchestrator/test/alerts.test.js
```

Expected: `Tests:       3 passed, 3 total`.

- [ ] **Step 6: Add a cooldown test (new behaviour coverage)**

Append to `orchestrator/test/alerts.test.js`:

```js
describe('cooldown and recovery', () => {
  beforeEach(() => _resetAlertsForTesting());
  afterEach(() => { delete global.fetch; delete process.env.OPERATOR_SLACK_URL; });

  it('suppresses a second alert for the same tenant within the cooldown', async () => {
    const calls = [];
    global.fetch = async (url) => { calls.push(url); return { ok: true }; };
    process.env.OPERATOR_SLACK_URL = 'http://fake-slack';
    await checkAndAlertBalance('tenant-1', 1.00);
    await checkAndAlertBalance('tenant-1', 0.50);
    expect(calls).toHaveLength(1);
  });

  it('re-arms after the balance recovers above the threshold', async () => {
    const calls = [];
    global.fetch = async (url) => { calls.push(url); return { ok: true }; };
    process.env.OPERATOR_SLACK_URL = 'http://fake-slack';
    await checkAndAlertBalance('tenant-1', 1.00);
    await checkAndAlertBalance('tenant-1', 9.00);
    await checkAndAlertBalance('tenant-1', 1.00);
    expect(calls).toHaveLength(2);
  });

  it('swallows fetch failures and resolves', async () => {
    global.fetch = async () => { throw new Error('network down'); };
    process.env.OPERATOR_SLACK_URL = 'http://fake-slack';
    await expect(checkAndAlertBalance('tenant-1', 0.10)).resolves.toBeUndefined();
  });
});
```

Run `npx jest orchestrator/test/alerts.test.js`. Expected: `Tests:       6 passed, 6 total`.

- [ ] **Step 7: Commit**

```bash
git add orchestrator/alerts.js orchestrator/test/alerts.test.js
git commit -m "feat(orchestrator): port low-balance alerts module from server/" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

Expected: commit created. `git status --short` no longer lists the two files.

---

## Task 2: Port list-runs helper (TDD)

**Files:**
- Move: `server/list-runs.test.js` -> `orchestrator/test/list-runs.test.js`
- Create: `orchestrator/list-runs.js`

Note: `server/list-runs.js` stays in place because `server/index.js` line 23 still requires it. This task does not change `server/`.

- [ ] **Step 1: Move the test file with git mv**

```bash
git mv server/list-runs.test.js orchestrator/test/list-runs.test.js
```

Expected: exit 0, `git status --short` shows the rename.

- [ ] **Step 2: Fix the two require paths in the moved test**

In `orchestrator/test/list-runs.test.js`, replace:

```js
const { writeSnapshot } = require('../orchestrator/snapshot');
const { listRunsFromDir } = require('./list-runs');
```

with:

```js
const { writeSnapshot } = require('../snapshot');
const { listRunsFromDir } = require('../list-runs');
```

- [ ] **Step 3: Run the test and confirm it fails**

```bash
npx jest orchestrator/test/list-runs.test.js
```

Expected: `Cannot find module '../list-runs'`, `Test Suites: 1 failed, 1 total`.

- [ ] **Step 4: Create `orchestrator/list-runs.js`**

```js
'use strict';
const fs = require('fs');
const { readSnapshot } = require('./snapshot');

// ponytail: flat runs dir, single-tenant assumption.
// Per-tenant scoping requires a schema change -- document, don't block.
function listRunsFromDir(runsDir) {
  if (!fs.existsSync(runsDir)) return [];
  return fs.readdirSync(runsDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => {
      const snap = readSnapshot(runsDir, d.name);
      const entry = { runId: d.name, state: snap ? snap.state : null };
      if (snap && Number.isFinite(snap.totalCostUsd)) entry.totalUsd = snap.totalCostUsd;
      return entry;
    });
}

module.exports = { listRunsFromDir };
```

- [ ] **Step 5: Run the test and confirm it passes**

```bash
npx jest orchestrator/test/list-runs.test.js
```

Expected: `Tests:       5 passed, 5 total`.

- [ ] **Step 6: Record the consumer decision**

`orchestrator/services.js` already exposes `listRuns(tenantContext)` (line ~86), which api-router uses for `GET /runs`. Do NOT rewire `GET /runs` to `listRunsFromDir`: it is flat and not tenant-scoped. The ported module is a parity helper until `server/index.js` is deleted. Mention this in the commit body.

- [ ] **Step 7: Commit**

```bash
git add orchestrator/list-runs.js orchestrator/test/list-runs.test.js
git commit -m "feat(orchestrator): port listRunsFromDir helper from server/" -m "Parity helper only. GET /runs stays on services.listRuns (tenant-scoped)." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Wire low-balance alert into the wallet read (non-blocking)

**Where balance is served (confirmed):** `GET /wallet` in `orchestrator/api-router.js` line 46 calls `services.getWallet(tenantContext)`. `getWallet` in `orchestrator/services.js` (line ~52) computes `balanceOf(runsDir, tenantContext)`. The alert hook therefore belongs in `getWallet` via an injected callback, which `buildDeps` in `orchestrator/server.js` supplies. This keeps `api-router` framework-agnostic and keeps the response path synchronous.

**Files:**
- Modify: `orchestrator/services.js`
- Modify: `orchestrator/server.js`
- Modify: `orchestrator/test/services.test.js`

- [ ] **Step 1: Write the failing services test**

Append to `orchestrator/test/services.test.js`:

```js
test('getWallet reports the balance to onBalance and still returns the wallet', () => {
  const runsDir = tmpRunsDir();
  creditWallet(runsDir, tenant, { amountUsd: 3, idemKey: 'seed-onbalance' });
  const seen = [];
  const services = createServices({
    runsDir,
    config: { fleetDefaultRunCost: 5 },
    onBalance: (tenantId, balanceUsd) => seen.push([tenantId, balanceUsd]),
  });
  const wallet = services.getWallet(tenant);
  expect(wallet.balanceUsd).toBe(3);
  expect(seen).toEqual([['tenant-a', 3]]);
});

test('getWallet is not broken by a throwing onBalance callback', () => {
  const runsDir = tmpRunsDir();
  creditWallet(runsDir, tenant, { amountUsd: 3, idemKey: 'seed-onbalance-throw' });
  const services = createServices({
    runsDir,
    config: { fleetDefaultRunCost: 5 },
    onBalance: () => { throw new Error('alert sink down'); },
  });
  expect(services.getWallet(tenant).balanceUsd).toBe(3);
});
```

- [ ] **Step 2: Run and confirm failure**

```bash
npx jest orchestrator/test/services.test.js -t onBalance
```

Expected: first test fails (`seen` is `[]`), `Tests: 2 failed` for the `onBalance` filter.

- [ ] **Step 3: Add the option and the call in `orchestrator/services.js`**

Run `grep -n "function createServices" -A12 orchestrator/services.js` to see the destructured options list (starts line 35). Add `onBalance = () => {},` to that destructuring list, next to the other options.

Then replace the `getWallet` function (currently lines 52-59) with:

```js
  function getWallet(tenantContext) {
    const balanceUsd = balanceOf(runsDir, tenantContext);
    try {
      onBalance(tenantContext.tenantId, balanceUsd);
    } catch {
      // alerting must never break a wallet read
    }
    return {
      balanceUsd,
      avgRunCostUsd: avgRunCost(runsDir, tenantContext, fleetDefaultRunCost),
      runsRemaining: runsRemaining(runsDir, tenantContext, fleetDefaultRunCost),
    };
  }
```

- [ ] **Step 4: Run services tests and confirm pass**

```bash
npx jest orchestrator/test/services.test.js
```

Expected: all tests in the file pass, `Tests:` line shows 0 failed.

- [ ] **Step 5: Wire the real alert in `buildDeps` (`orchestrator/server.js`)**

Add at the top of `orchestrator/server.js`, after the `const { executeRun, resumeRun } = require('./index');` line:

```js
const { checkAndAlertBalance } = require('./alerts');
```

In `buildDeps`, change the `createServices({...})` call to add one option (place it after `runResumer: resumeRun,`):

```js
    onBalance: (tenantId, balanceUsd) => {
      checkAndAlertBalance(tenantId, balanceUsd).catch(() => {});
    },
```

The `.catch` makes the fire-and-forget promise safe. `checkAndAlertBalance` is not awaited, so the wallet response is never blocked by Slack.

- [ ] **Step 6: Run the full orchestrator server tests**

```bash
npx jest orchestrator/test/server-dispatch.test.js orchestrator/test/services.test.js orchestrator/test/alerts.test.js
```

Expected: `Test Suites: 3 passed, 3 total`.

- [ ] **Step 7: Commit**

```bash
git add orchestrator/services.js orchestrator/server.js orchestrator/test/services.test.js
git commit -m "feat(orchestrator): alert on low wallet balance from the wallet read path" -m "onBalance seam on createServices; buildDeps wires checkAndAlertBalance fire-and-forget so the response is never blocked." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Sentry init and captureException in createServer

**Files:**
- Modify: `orchestrator/server.js`
- Create: `orchestrator/test/server-sentry.test.js`
- Create: `orchestrator/test/server-error-path.test.js`

- [ ] **Step 1: Write the failing Sentry test**

Create `orchestrator/test/server-sentry.test.js`:

```js
'use strict';

const mockCaptureException = jest.fn();
const mockInit = jest.fn();
jest.mock('@sentry/node', () => ({
  init: (...args) => mockInit(...args),
  captureException: (...args) => mockCaptureException(...args),
}));

const http = require('http');
const { createServer } = require('../server');

beforeEach(() => { mockCaptureException.mockClear(); mockInit.mockClear(); });

test('createServer reports an unhandled request error to Sentry', async () => {
  const boom = new Error('boom');
  const srv = createServer({
    apiRouter: async () => { throw boom; },
    webhookHandler: async () => ({ status: 200, body: {} }),
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const status = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/wallet', method: 'GET' }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
  await new Promise(r => srv.close(r));
  expect(status).toBe(500);
  expect(mockCaptureException).toHaveBeenCalledWith(boom);
});
```

Note: `jest.mock` is hoisted above the `require`, and the factory references only `mockInit` and `mockCaptureException` through wrapper arrows, which Jest permits because the names start with `mock`.

- [ ] **Step 2: Run and confirm failure**

```bash
npx jest orchestrator/test/server-sentry.test.js
```

Expected: `expect(mockCaptureException).toHaveBeenCalledWith(boom)` fails, `Number of calls: 0`.

- [ ] **Step 3: Add Sentry import and guarded init to `orchestrator/server.js`**

Insert immediately after the existing line `const http = require('http');` and the `path` require block (before `const { createApiRouter } = require('./api-router');`):

```js
const Sentry = require('@sentry/node');
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
  });
}
```

- [ ] **Step 4: Call captureException in the createServer catch**

In `createServer`, inside `req.on('end', async () => {...})`, replace the existing catch body:

```js
      } catch (err) {
        out = { status: 500, body: { error: 'unhandled', detail: err.message } };
      }
```

with:

```js
      } catch (err) {
        Sentry.captureException(err);
        out = { status: 500, body: { error: 'unhandled', detail: err.message } };
      }
```

Sentry is a no-op when not initialised, so this call is safe without `SENTRY_DSN`.

- [ ] **Step 5: Run and confirm pass**

```bash
npx jest orchestrator/test/server-sentry.test.js
```

Expected: `Tests:       1 passed, 1 total`.

- [ ] **Step 6: Verify module loads with and without DSN (no socket, no init crash)**

```bash
node -e "require('./orchestrator/server.js'); console.log('load ok without DSN')"
SENTRY_DSN=https://public@example.invalid/1 node -e "require('./orchestrator/server.js'); console.log('load ok with DSN')"
```

PowerShell form: `node -e "require('./orchestrator/server.js'); console.log('load ok without DSN')"` then `$env:SENTRY_DSN='https://public@example.invalid/1'; node -e "require('./orchestrator/server.js'); console.log('load ok with DSN')"`.

Expected: both print `load ok ...` and exit 0. If the second prints a Sentry DSN parse warning, that is acceptable; a thrown exception is not.

- [ ] **Step 7: Commit**

```bash
git add orchestrator/server.js orchestrator/test/server-sentry.test.js
git commit -m "feat(server): Sentry init when SENTRY_DSN set; capture unhandled errors" -m "Port of server/index.js Sentry setup. tracesSampleRate 0.1, environment from NODE_ENV." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Unify the webhook path to POST /stripe/webhook

**Current state (verified):**
- `orchestrator/server.js` `dispatch()` handles only `POST /stripe/webhook` (line ~43). This is the canonical route.
- `server/index.js` line 179 uses `/webhooks/stripe`. That legacy server is deleted in a later step, so no edit is made there.
- Docs: `.env.example` line 10 and `docs/OPERATIONS.md` (Stripe section, around line 20 and 46) already reference `stripe listen` and the dashboard, not `/webhooks/stripe`. `docs/phase-status/local-container-web-subscription.md` already uses `/stripe/webhook`.

**Files:**
- Modify: `orchestrator/test/server-dispatch.test.js` (assert the legacy path is not routed to Stripe)
- Modify (only if Step 1 finds a hit): the doc file listed by the grep

- [ ] **Step 1: Grep for any stale path outside server/**

```bash
git grep -n "webhooks/stripe" -- ':!server/' ':!docs/superpowers/plans/ras-launch/'
```

PowerShell form: `git grep -n "webhooks/stripe" -- ":!server/" ":!docs/superpowers/plans/ras-launch/"`

Expected: no output (exit 1 from git grep means no matches, which is the target state). If any line prints, open that file and replace `/webhooks/stripe` with `/stripe/webhook`, then re-run this grep until it prints nothing, and include the changed file in Step 4's commit.

- [ ] **Step 2: Add a dispatch test that locks the single route**

Append to `orchestrator/test/server-dispatch.test.js`:

```js
test('the legacy /webhooks/stripe path is NOT routed to the Stripe handler', async () => {
  const d = deps();
  await dispatch(
    { method: 'POST', path: '/webhooks/stripe', headers: { 'stripe-signature': 't=1,v1=abc' }, rawBody: '{}' },
    d
  );
  expect(d.seen.webhook).toBeNull();
  expect(d.seen.api).not.toBeNull();
});
```

- [ ] **Step 3: Run and confirm pass**

```bash
npx jest orchestrator/test/server-dispatch.test.js
```

Expected: all tests pass, including the new one (`Tests:` shows 0 failed). The new test passes against the current `dispatch`, so this is a regression lock, not a red-green cycle. Note that in the commit body.

- [ ] **Step 4: Commit**

```bash
git add orchestrator/test/server-dispatch.test.js
git commit -m "test(server): lock POST /stripe/webhook as the only Stripe route" -m "Legacy /webhooks/stripe lives only in server/index.js and dies with it. No doc references found outside server/." -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

(If Step 1 changed a doc, add that file to the `git add` line and say so in the commit body.)

---

## Task 6: Error-path socket test (covers the whole edge)

**Files:**
- Create: `orchestrator/test/server-error-path.test.js`

- [ ] **Step 1: Write the test**

This is the end-to-end check for `createServer` over a real socket with the generic error body (no stack leakage). Create `orchestrator/test/server-error-path.test.js`:

```js
'use strict';

const { createServer } = require('../server');

test('unhandled error returns 500 with a generic body and no stack', async () => {
  const srv = createServer({
    apiRouter: async () => { throw new Error('secret internals'); },
    webhookHandler: async () => ({ status: 200, body: {} }),
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const res = await fetch('http://127.0.0.1:' + port + '/wallet');
  const json = await res.json();
  await new Promise(r => srv.close(r));
  expect(res.status).toBe(500);
  expect(json.error).toBe('unhandled');
  expect(JSON.stringify(json)).not.toMatch(/at .*\.js/);
});
```

Note: this asserts the current behaviour, which still returns `detail: err.message`. The regex only blocks stack traces, not the message. Full generic-body hardening is owned by s2 security (ADR section 2); do not change the body here.

- [ ] **Step 2: Run the full orchestrator test suite**

```bash
npm test
```

Expected: the Jest summary ends with `Test Suites: N passed, N total` and `Tests: M passed, M total`, with no failures. If any pre-existing suite fails, do NOT fix it inside this plan. Record its name and the failure in the commit body and stop for review. Confirm the final line is not a failure by reading the summary, not only the exit code.

- [ ] **Step 3: Commit**

```bash
git add orchestrator/test/server-error-path.test.js
git commit -m "test(server): assert 500 generic body over a real socket" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Final verification and hand-off

- [ ] **Step 1: Confirm server/ is untouched except moved tests**

```bash
git diff --stat HEAD~6 -- server/
```

Expected: only the two test files show as renamed (`server/alerts.test.js` and `server/list-runs.test.js` with deletions). `server/index.js`, `server/alerts.js`, `server/list-runs.js` have zero changes.

- [ ] **Step 2: Confirm no non-ASCII in changed files**

```bash
git diff --name-only HEAD~6 | xargs grep -nP "[^\x00-\x7F]" || echo "ASCII ok"
```

PowerShell form: `git diff --name-only HEAD~6 | ForEach-Object { Select-String -Path $_ -Pattern '[^\x00-\x7F]' }; "check done"`

Expected: `ASCII ok` (Bash) or no `Select-String` hits (PowerShell). Fix any hit before finishing.

- [ ] **Step 3: Confirm the working tree is clean**

```bash
git status --short
```

Expected: only the pre-existing untracked and modified entries from session start (`.claude/settings.json`, `docs/superpowers/adrs/0002-launch-readiness-scope.md`, `docs/superpowers/plans/ras-launch/`). No new uncommitted changes from this plan.

- [ ] **Step 4: Report**

Report to the coordinator: the six commits, the `npm test` summary line, and the note that `server/index.js` still needs `server/alerts.js` and `server/list-runs.js` until the deletion step.

---

## Self-Review Checklist (executor)

- Spec coverage: alerts port (Task 1), list-runs port (Task 2), wallet wiring non-blocking (Task 3), Sentry init and captureException (Task 4), webhook unification (Task 5), no deletion of `server/` (Task 7 Step 1).
- No placeholders: every code block is complete. The one instruction to locate a line (`grep -n "function createServices"`) is a verification step, not a gap.
- Names: `checkAndAlertBalance`, `_resetAlertsForTesting`, `listRunsFromDir`, `onBalance`, `createServices`, `getWallet`, `dispatch`, `createServer` are used consistently across tasks.
