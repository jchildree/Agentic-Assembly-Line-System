# Mid-Run Auth Detection and Relogin Pause Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop mislabeling every Build/agent failure as `auth_error`, and on a GENUINE provider auth failure pause the run resumably with an Owner instruction to re-authenticate (relogin) and resume -- instead of looping back to Input AI or aborting silently.

**Architecture:** A new detector `isAuthError(err)` recognizes real auth failures from two signals: an SDK `err.status` of 401/403 (Gemini/OpenAI, rethrown by `chat-factory.js`) and auth phrases in `err.message` (the `claude` CLI throw). In `orchestrator/index.js`, the `adapterErr` branch checks the detector first: a true auth error pauses the run (resumable snapshot + relogin notification) via a new `auth` state event; everything else uses the neutral reason `adapter_failed` and keeps today's behavior (Build loops back to Input AI; other lanes abort). This builds on the just-merged "Build never aborts" change (#32).

**Tech Stack:** Node.js, Jest 29.7.0. No new dependencies.

**Context for the engineer (why this exists):** A live run (`run-1781978128726`) failed with the orchestrator reporting "authentication error" and recommending the Owner check the API key. The `claude` CLI was actually authenticated and working; the real error was `Command failed: claude -p ... no stdin data received` -- a non-auth CLI exit. The orchestrator mislabeled it because `index.js` defaults every non-stall/non-retry adapter throw to `auth_error`. This plan fixes that AND adds the relogin pause the Owner asked for, gated on REAL auth detection so it does not fire on every failure.

---

## File Structure

| File | Responsibility | Change |
|------|----------------|--------|
| `orchestrator/auth-error.js` | Detect a genuine provider auth failure from an error object | **New** |
| `orchestrator/states.js` | State transitions | Add `auth` event to the four running states -> `ABORTED` (resumable) |
| `orchestrator/index.js` | Run loop / failure routing | Auth-pause branch in `adapterErr`; reclassify default `auth_error` -> `adapter_failed` |
| `orchestrator/build-issue-handover.js` | Build->Input issue handover text | Add `adapter_failed` reason text |
| `orchestrator/test/auth-error.test.js` | Unit tests for the detector | **New** |
| `orchestrator/test/states.test.js` | Transition tests | Add `auth` transition cases |
| `orchestrator/test/integration.test.js` | End-to-end run-loop tests | Add auth-pause, non-auth-loopback regression, resume-after-auth tests |

---

### Task 1: Auth-error detector module

**Files:**
- Create: `orchestrator/auth-error.js`
- Test: `orchestrator/test/auth-error.test.js`

- [ ] **Step 1: Write the failing test**

Create `orchestrator/test/auth-error.test.js`:

```javascript
const { isAuthError } = require('../auth-error');

test('true for SDK 401/403 status (Gemini/OpenAI rethrow)', () => {
  expect(isAuthError(Object.assign(new Error('Unauthorized'), { status: 401 }))).toBe(true);
  expect(isAuthError(Object.assign(new Error('Forbidden'), { status: 403 }))).toBe(true);
  expect(isAuthError(Object.assign(new Error('x'), { statusCode: 401 }))).toBe(true);
});

test('true for claude CLI auth phrases in the message', () => {
  expect(isAuthError(new Error('Invalid x-api-key'))).toBe(true);
  expect(isAuthError(new Error('Please run /login to authenticate'))).toBe(true);
  expect(isAuthError(new Error('OAuth token has expired'))).toBe(true);
  expect(isAuthError(new Error('API key not valid'))).toBe(true);
});

test('FALSE for the real run-1781978128726 non-auth CLI failure', () => {
  const msg = 'Command failed: claude -p ...prompt... --model claude-haiku-4-5-20251001 '
    + '--dangerously-skip-permissions\nWarning: no stdin data received in 3s, proceeding without it.';
  expect(isAuthError(new Error(msg))).toBe(false);
});

test('FALSE for generic errors, non-auth status, and null', () => {
  expect(isAuthError(new Error('boom'))).toBe(false);
  expect(isAuthError(Object.assign(new Error('rate'), { status: 429 }))).toBe(false);
  expect(isAuthError(Object.assign(new Error('server'), { status: 500 }))).toBe(false);
  expect(isAuthError(null)).toBe(false);
  expect(isAuthError(undefined)).toBe(false);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest orchestrator/test/auth-error.test.js -i`
Expected: FAIL with "Cannot find module '../auth-error'".

- [ ] **Step 3: Write the module**

Create `orchestrator/auth-error.js`:

```javascript
'use strict';

const AUTH_STATUS = new Set([401, 403]);

// Auth phrases only. Bare "401"/"403" are deliberately NOT matched here -- they
// would false-match arbitrary CLI/stdout text (e.g. a port or token count); the
// numeric check above handles real SDK status codes.
const AUTH_MESSAGE_RE = new RegExp(
  [
    'invalid x-api-key',
    'invalid api key',
    'api key not valid',
    'incorrect api key',
    'authentication error',
    'authentication_error',
    'unauthorized',
    'please run\\s+/?login',
    'oauth token (?:has )?expired',
    'not authenticated',
    'credentials? (?:are )?(?:invalid|missing)',
    'credit balance is too low'
  ].join('|'),
  'i'
);

function isAuthError(err) {
  if (!err) return false;
  const status = err.status != null ? err.status
    : err.statusCode != null ? err.statusCode
    : (err.response && err.response.status);
  if (AUTH_STATUS.has(Number(status))) return true;
  const msg = typeof err.message === 'string' ? err.message : String(err);
  return AUTH_MESSAGE_RE.test(msg);
}

module.exports = { isAuthError, AUTH_MESSAGE_RE };
```

Note: `credit balance is too low` is a billing failure, but it is handled identically (pause + Owner action), so it is grouped here. If you want a separate `billing` reason later, that is a follow-up.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx jest orchestrator/test/auth-error.test.js -i`
Expected: PASS (all cases).

- [ ] **Step 5: Commit**

```bash
git add orchestrator/auth-error.js orchestrator/test/auth-error.test.js
git commit -m "feat(orchestrator): detect genuine provider auth errors"
```

End the commit body with this trailer on its own line:
`Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`

---

### Task 2: Add the `auth` state transition

**Files:**
- Modify: `orchestrator/states.js:18-24` (the four running-state rows)
- Test: `orchestrator/test/states.test.js` (append cases)

- [ ] **Step 1: Write the failing tests**

Append to `orchestrator/test/states.test.js`:

```javascript
test('running states + auth => ABORTED (resumable pause)', () => {
  expect(advance('INPUT_RUNNING', 'auth')).toBe('ABORTED');
  expect(advance('BUILD_RUNNING', 'auth')).toBe('ABORTED');
  expect(advance('QA_RUNNING', 'auth')).toBe('ABORTED');
  expect(advance('UAT_RUNNING', 'auth')).toBe('ABORTED');
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest orchestrator/test/states.test.js -t "auth => ABORTED" -i`
Expected: FAIL with "no transition: INPUT_RUNNING + auth".

- [ ] **Step 3: Add the transitions**

In `orchestrator/states.js`, add `auth: 'ABORTED'` to each of the four running-state rows. The block becomes:

```javascript
  INIT:           { start: 'INPUT_RUNNING' },
  INPUT_RUNNING:  { ok: 'INPUT_COMPLETE',  error: 'ABORTED',  cap: 'ABORTED', auth: 'ABORTED' },
  INPUT_COMPLETE: { next: 'BUILD_RUNNING' },
  BUILD_RUNNING:  { ok: 'BUILD_COMPLETE', returned: 'INPUT_RUNNING', error: 'INPUT_RUNNING', cap: 'ABORTED', auth: 'ABORTED' },
  BUILD_COMPLETE: { next: 'QA_RUNNING' },
  QA_RUNNING:     { ok: 'QA_COMPLETE', returned: 'INPUT_RUNNING', error: 'ABORTED', cap: 'ABORTED', auth: 'ABORTED' },
  QA_COMPLETE:    { next: 'UAT_RUNNING' },
  UAT_RUNNING:    { ok: 'UAT_PACKAGED', error: 'ABORTED', cap: 'ABORTED', auth: 'ABORTED' },
  UAT_PACKAGED:   { next: 'OWNER_UAT' },
  OWNER_UAT:      { pass: 'PHASE_COMPLETE', fail: 'INPUT_RUNNING' }
```

(`auth` lands on `ABORTED` just like `cap`. The run is resumable because the snapshot stores the running state, not `ABORTED` -- identical to the cost-cap pause mechanism. A distinct event keeps the intent legible in the loop and telemetry.)

- [ ] **Step 4: Run the full states suite**

Run: `npx jest orchestrator/test/states.test.js -i`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/states.js orchestrator/test/states.test.js
git commit -m "feat(orchestrator): add resumable auth pause transition"
```

End the commit body with the `Co-Authored-By:` trailer.

---

### Task 3: Auth-pause branch + reclassify the catch-all default

**Files:**
- Modify: `orchestrator/index.js` (import region ~line 14; the `if (adapterErr)` block ~lines 142-151 as numbered before this change)
- Modify: `orchestrator/build-issue-handover.js` (add `adapter_failed` reason text)

- [ ] **Step 1: Add the detector import**

In `orchestrator/index.js`, after the line
`const { synthesizeBuildIssueHandover } = require('./build-issue-handover');`
add:

```javascript
const { isAuthError } = require('./auth-error');
```

- [ ] **Step 2: Add `adapter_failed` text to the build issue handover**

In `orchestrator/build-issue-handover.js`, add one entry to the `REASON_TEXT` map (next to `adapter_error`):

```javascript
  adapter_failed:      'Build AI could not complete -- the build tool exited with an error.',
```

- [ ] **Step 3: Replace the `adapterErr` branch**

In `orchestrator/index.js`, the current branch:

```javascript
      if (adapterErr) {
        const reason = adapterErr.code === 'STALL' ? 'stall'
          : adapterErr.code === 'RETRY_EXHAUSTED' ? 'retry_exhausted'
          : 'auth_error';
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue(reason, adapterErr.message); continue; }
        recordAbort(reason);
        notifyOwner(runsDir, runId, `[${agentId}] stopped: ${adapterErr.message}`);
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: adapterErr.message });
        state = advance(state, 'error');
        break;
      }
```

becomes:

```javascript
      if (adapterErr) {
        // Genuine provider auth failure: pause the run resumably and tell the
        // Owner to re-authenticate (relogin), then resume. This fires only for a
        // real auth error -- everything else is a neutral adapter_failed, so a
        // non-auth Build failure still loops back to Input AI (issue #32).
        if (isAuthError(adapterErr)) {
          recordAbort('auth_error');
          telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: adapterErr.message, authError: true });
          notifyOwner(runsDir, runId,
            `[${agentId}] provider authentication failed -- run paused. Re-authenticate, then resume.\n`
            + `  Build AI (Claude): run 'claude login', or set ANTHROPIC_API_KEY.\n`
            + `  Input AI (Gemini): set GEMINI_API_KEY.  QA AI (OpenAI): set OPENAI_API_KEY.\n`
            + `  Then: node orchestrator/index.js --resume ${runId}`);
          console.log(`[AAL] PAUSED ${runId} (auth)`);
          state = advance(state, 'auth');
          break;
        }
        const reason = adapterErr.code === 'STALL' ? 'stall'
          : adapterErr.code === 'RETRY_EXHAUSTED' ? 'retry_exhausted'
          : 'adapter_failed';
        if (state === STATES.BUILD_RUNNING) { returnBuildIssue(reason, adapterErr.message); continue; }
        recordAbort(reason);
        notifyOwner(runsDir, runId, `[${agentId}] stopped: ${adapterErr.message}`);
        telemetry.emit(EVENTS.ADAPTER_ERROR, runId, { state, agentId, detail: adapterErr.message });
        state = advance(state, 'error');
        break;
      }
```

Key points:
- `recordAbort('auth_error')` writes the resumable snapshot (with the current running state) AND the ledger row, mirroring the cap pause.
- The pause is state-agnostic: it triggers for Input/Build/QA/UAT alike, because a 401/403 throw can come from any provider adapter.
- The non-auth Build path keeps `returnBuildIssue(reason, ...)` with `continue` -- so the real `run-1781978128726` scenario (non-auth CLI exit) still loops back to Input AI, unchanged.

- [ ] **Step 4: Run affected suites**

Run: `npx jest orchestrator/test/states.test.js orchestrator/test/integration.test.js orchestrator/test/abort-ledger.test.js orchestrator/test/auth-error.test.js -i`
Expected: PASS. The `abort-ledger` "adapter that throws" test currently expects outcome `auth_error` for a generic throw; it will be updated in Task 4 -- if it fails here, that is expected and fixed next.

- [ ] **Step 5: Commit**

```bash
git add orchestrator/index.js orchestrator/build-issue-handover.js
git commit -m "fix(orchestrator): pause+relogin on real auth error, neutral label otherwise"
```

End the commit body with the `Co-Authored-By:` trailer.

---

### Task 4: Update abort-ledger expectation + integration coverage

**Files:**
- Modify: `orchestrator/test/abort-ledger.test.js` (the "adapter that throws" case)
- Modify: `orchestrator/test/integration.test.js` (append new tests)

- [ ] **Step 1: Fix the stale abort-ledger expectation**

In `orchestrator/test/abort-ledger.test.js`, the test titled
`'a build adapter that throws loops back (build_returned, no abort row)'`
throws a generic `new Error('claude command failed')`. That message is non-auth, so it still loops back -- the test already asserts `build_returned`. Confirm it still passes unchanged. If any test in this file asserts outcome `auth_error` for a generic (non-auth) throw, change that expectation to `adapter_failed`. (After the Task 1-3 changes, a generic throw is `adapter_failed`, not `auth_error`.)

- [ ] **Step 2: Write the failing integration tests**

Append to `orchestrator/test/integration.test.js`:

```javascript
// A GENUINE auth error pauses the run resumably (relogin), with the running
// state preserved in the snapshot -- it does NOT loop back to Input AI.
test('genuine build auth error pauses the run (resumable), does not loop back', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  const authThrower = { async runAgent() { const e = new Error('Invalid x-api-key'); e.status = 401; throw e; } };
  const adapters = {
    'input-ai':   input,
    'build-ai':   authThrower,
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const logs = [];
  const logSpy = jest.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  const result = await executeRun({ runId: 'run-auth', capUsd: 100, adapters, runsDir, logsDir });
  logSpy.mockRestore();

  expect(result.state).toBe('ABORTED');
  expect(input.callCount()).toBe(1); // did NOT loop back to Input AI
  expect(logs.some(l => l.includes('[AAL] PAUSED') && l.includes('(auth)'))).toBe(true);

  const snap = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-auth', 'snapshot.json'), 'utf8'));
  expect(snap.reason).toBe('auth_error');
  expect(snap.state).toBe('BUILD_RUNNING'); // resumable: re-enters build after relogin

  const notif = fs.readFileSync(path.join(runsDir, 'run-auth', 'notification.txt'), 'utf8');
  expect(notif).toMatch(/re-?authenticate|claude login/i);
  expect(notif).toContain('--resume run-auth');

  const entry = readLedger(runsDir).find(e => e.runId === 'run-auth');
  expect(entry.outcome).toBe('auth_error');
});

// A NON-auth Build failure (the real run-1781978128726 case) must still loop
// back to Input AI -- the pause is reserved for genuine auth errors only.
test('non-auth build throw still loops back to Input AI (not paused)', async () => {
  const input = createStub({ status: 'OK', costUsd: 1 });
  let buildCalls = 0;
  const cliFailThenOk = {
    async runAgent(args) {
      buildCalls++;
      if (buildCalls === 1) throw new Error('Command failed: claude -p ... no stdin data received in 3s');
      return createStub({ status: 'OK', costUsd: 2 }).runAgent(args);
    }
  };
  const adapters = {
    'input-ai':   input,
    'build-ai':   cliFailThenOk,
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
  const result = await executeRun({ runId: 'run-cli', capUsd: 100, adapters, runsDir, logsDir });
  expect(result.state).toBe('OWNER_UAT');
  expect(input.callCount()).toBe(2); // looped back once
  const entry = readLedger(runsDir).find(e => e.runId === 'run-cli' && e.outcome === 'build_returned');
  expect(entry).toBeDefined();
});

// After re-authentication, resuming the paused run completes.
test('resume after an auth pause reaches OWNER_UAT', async () => {
  const authThrower = { async runAgent() { const e = new Error('OAuth token has expired'); throw e; } };
  await executeRun({
    runId: 'run-auth-res', capUsd: 100,
    adapters: { 'input-ai': createStub({ status: 'OK', costUsd: 1 }), 'build-ai': authThrower,
                'qa-ai': createStub({ status: 'OK', costUsd: 1 }), 'uat-create': createStub({ status: 'OK', costUsd: 0 }) },
    runsDir, logsDir
  });
  const result = await resumeRun({
    runId: 'run-auth-res', newCapUsd: 100,
    adapters: { 'input-ai': createStub({ status: 'OK', costUsd: 1 }), 'build-ai': createStub({ status: 'OK', costUsd: 2 }),
                'qa-ai': createStub({ status: 'OK', costUsd: 1 }), 'uat-create': createStub({ status: 'OK', costUsd: 0 }) },
    runsDir, logsDir
  });
  expect(result.state).toBe('OWNER_UAT');
});
```

- [ ] **Step 3: Run the affected suites**

Run: `npx jest orchestrator/test/integration.test.js orchestrator/test/abort-ledger.test.js -i`
Expected: PASS (existing + 3 new integration tests).

- [ ] **Step 4: Run the full suite**

Run: `npm test`
Expected: PASS across all suites (646 prior + new tests; 2 pre-existing skips).

- [ ] **Step 5: Commit**

```bash
git add orchestrator/test/integration.test.js orchestrator/test/abort-ledger.test.js
git commit -m "test(orchestrator): auth pause + relogin, non-auth loopback regression"
```

End the commit body with the `Co-Authored-By:` trailer.

---

## Self-Review

**1. Spec coverage:**
- "add a relogin for if user gets logged out mid run" -> Task 3 pauses on a genuine auth error with a resumable snapshot and an Owner relogin instruction (`claude login` / set key, then `--resume`). Task 4 proves pause + resume-to-completion.
- "stop the false auth label" (the triage finding) -> Task 1 detector + Task 3 reclassification (default `adapter_failed`, not `auth_error`). Task 4's non-auth regression test pins the real `run-1781978128726` scenario to loopback, not pause.

**2. Placeholder scan:** No TBD / "add handling" placeholders. Every code step is complete.

**3. Type / name consistency:** `isAuthError(err)` -- identical use in module, `index.js`, and tests. Reason strings: genuine auth -> `auth_error` (snapshot + ledger); generic throw -> `adapter_failed` (matches the new `REASON_TEXT` key in `build-issue-handover.js`). State event `auth` -> `ABORTED` consistent across `states.js`, the four tests, and `advance(state, 'auth')`. Snapshot fields (`reason`, `state`) match `snapshot.js` / `run-recovery.js`.

**Out of scope (noted, not built):** pre-flight auth ping before BUILD_RUNNING; capturing `build-ai.log` exit code/stderr; a separate `billing` reason for "credit balance too low". These are follow-ups; the chosen option was pause+resume with corrected detection.

---

## Execution Handoff

**Plan complete and saved to `docs/superpowers/plans/2026-06-20-auth-error-relogin.md`. Two execution options:**

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach?**
