# Phase 10 Task 6 -- Tenant-Aware Run Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Parent plan:** `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md` (Task 6, items a-d).

**Goal:** Thread the verified `tenantContext` from the auth seam into `executeRun`, then wire the three spend-control pieces that were deferred because they had no real tenant source: per-phase wallet debit, the per-tenant daily spend ceiling, and the tenant-namespaced vault ACL.

**Architecture:** All four pieces are ADDITIVE and BACKWARD-COMPATIBLE, following the pattern already set by the predictive cap wiring (`orchestrator/index.js:47-70`). Every new parameter defaults to `null`/legacy; when `tenantContext` is absent the run behaves exactly as it does today. Wallet debit and the daily ceiling both read/write the per-tenant ledger at `runs/<tenant_id>/`, so they are mutually coherent: a debit recorded in (b) is what the daily check in (c) sums. The vault ACL gains a tenant-scoped branch that re-roots paths under `<tenant_id>/` via `tenant-scope.scopedPath`, while leaving the legacy single-segment branch intact.

**Tech Stack:** Node.js (CommonJS), Jest. Modules already built and tested: `orchestrator/auth.js`, `orchestrator/tenant-scope.js`, `orchestrator/tenant-ledger.js`, `orchestrator/wallet.js`, `orchestrator/daily-ceiling.js`, `hooks/vault-acl.js`.

---

## Scope

In scope (closes parent Task 6 items a-d):
- (a) `executeRun` / `resumeRun` accept and thread `tenantContext`, `walletConfig`, and an injected `now` clock.
- (b) Per-phase `wallet.debitWallet` after each phase records cost.
- (c) `daily-ceiling` (`spentToday` + `evaluateDailyCeiling`) wired as a pre-phase pause, mirroring the predictive cap.
- (d) `hooks/vault-acl.js` tenant-scoped path branch via `tenant-scope.scopedPath`.

Explicitly OUT of scope (app-composition / external, same boundary as the auth verify fn in Task 6):
- The real JWT verify function (jsonwebtoken/jose) and the HTTP/OAuth/magic-link/keychain flows.
- The caller that invokes `checkWritePermitted` from the PostToolUse hook passing a real `tenantContext` (the hook needs the live JWT; wiring that is app composition).
- Gating run START on `wallet.hasSufficientBalance` (a balance pre-check is a separate policy; the three ceilings already backstop overspend).

## Post-Implementation Review Notes (resolved decisions, not gaps)

A final whole-implementation review raised three items; all are conscious decisions, recorded here:

1. **CLI `--resume` is intentionally NOT tenant-aware.** The library API `resumeRun` DOES accept and thread `tenantContext`/`walletConfig`/`now` (Task A), so the authenticated app/desktop resume path bills and ceiling-checks correctly. The CLI `node orchestrator/index.js --resume <runId>` wrapper deliberately does not take a `--tenant-id` flag: under ADR-021/the auth seam, `tenant_id` MUST come from a verified JWT, never a client-supplied parameter -- a CLI flag would be exactly that forbidden injection. Metered-tenant resume is an authenticated app action (the approved web layout's `[Resume]` button), not a CLI command. FOLLOW-UP (app composition): the `daily_ceiling_exceeded` / `cap_*` `notifyOwner` messages hardcode the CLI resume command; for tenant runs the surfaced resume action should be the authenticated app path instead.

2. **Cost source for the debit is the canonical internal/gateway figure** (`agentCostUsd` from `cost.record`, the pricing-table-derived value), the SAME source telemetry emits. This is correct for a metered reseller (ADR-022/023): the operator bills on what the gateway/pricing table says the tokens cost, not an adapter's self-reported number.

3. **Daily ceiling arming mirrors the predictive cap** (Decision 4): if `dailyCeilingUsd` is set but no per-phase `costCap` estimate is configured, the daily check is a silent no-op. Accepted for consistency with the predictive cap; the post-spend cap and gateway budget still backstop.

## Key Design Decisions (locked)

1. **Optional-param, fail-open-to-legacy.** `executeRun({ ..., tenantContext = null, walletConfig = null, now = () => new Date().toISOString() })`. When `tenantContext` is null: no debit, no daily check -- byte-identical to today.
2. **`walletConfig` shape:** `{ marginMultiplier, dailyCeilingUsd }`. `marginMultiplier` (>= 1) is required for debit; `dailyCeilingUsd` (> 0) is optional and only then is the daily check armed.
3. **`baseRunsDir` = the existing `runsDir`.** `wallet.*` and `daily-ceiling.*` scope internally via `tenant-ledger` to `runs/<tenant_id>/`, so we pass `runsDir` unchanged as their base. The plain `appendLedgerEntry(runsDir, ...)` outcome rows are untouched and stay at the un-namespaced root (they are the operator's run-outcome log, not the tenant wallet ledger).
4. **Daily check arms only when a per-phase estimate exists**, exactly like the predictive cap: it uses `phaseEstimateUsd = agentSettings[agentId].costCap` as `prospectiveUsd`. No estimate -> the prediction is unknowable -> skip (the post-spend cap and gateway budget still backstop).
5. **New pause reason `daily_ceiling_exceeded`** reuses the `advance(state, 'cap')` pause/resume path (no reason allowlist exists, confirmed in `run-recovery.js` usage), so resume-on-top-up works identically to `cap_would_exceed`.
6. **Clock injection** (`now`) keeps the daily check deterministic in tests. In production both the debit timestamp (ledger real clock) and `now()` are "now", same UTC day -- aligned by construction.
7. **vault-acl keeps the legacy branch.** A new optional third arg `tenantContext` switches on the tenant-scoped layout; absent it, behavior and all ~150 existing ACL tests are unchanged. We ADD tenant-layout tests rather than rewrite the suite -- this is a deliberate deviation from the parent plan's "update existing ACL tests" note, chosen because an additive branch is lower-risk and the legacy branch is still needed until the hook caller is migrated (out of scope).

## File Structure

- Modify: `orchestrator/index.js` -- `executeRun` (params + debit + daily check) and `resumeRun` (thread params). Insertion points: new params at `:19-22`; daily-ceiling block after the predictive-cap block at `:70`; debit after the cost-record block at `:125`; `resumeRun` at `:183-186`.
- Modify: `hooks/vault-acl.js` -- `checkWritePermitted(agentId, relativePath, tenantContext = null)`.
- Test (new): `orchestrator/test/tenant-run-integration.test.js` -- covers (a), (b), (c) end-to-end through `executeRun`.
- Test (modify): `hooks/test/vault-acl.test.js` -- append a `describe('tenant-scoped layout', ...)` block for (d); existing tests untouched.

## Test command reference

- Single new file: `npx jest tenant-run-integration --no-coverage`
- ACL file: `npx jest vault-acl --no-coverage` (alias: `npm run validate:acl`)
- Full suite: `npx jest`

---

## Task A: Make `executeRun` / `resumeRun` tenant-aware (parent item a)

Adds the params and threads them. No new spend behavior yet -- the guarantee under test is that passing a `tenantContext` does NOT change a normal run's outcome (pure additive seam).

**Files:**
- Modify: `orchestrator/index.js:19-22` (params), `:183-186` (`resumeRun`)
- Test: `orchestrator/test/tenant-run-integration.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const os = require('os');
const path = require('path');
const fs = require('fs');
const { executeRun } = require('../index');
const { createStub } = require('../../adapters/stub');
const { createTenantContext } = require('../tenant-scope');
const { creditWallet, balanceOf } = require('../wallet');

let tmpDir, runsDir, logsDir;
beforeEach(() => {
  tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-tenant-'));
  runsDir = path.join(tmpDir, 'runs');
  logsDir = path.join(tmpDir, 'logs');
  process.env.GEMINI_API_KEY = process.env.ANTHROPIC_API_KEY = process.env.OPENAI_API_KEY = 'test-key';
});
afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY;
});

function okAdapters() {
  return {
    'input-ai':   createStub({ status: 'OK', costUsd: 1 }),
    'build-ai':   createStub({ status: 'OK', costUsd: 2 }),
    'qa-ai':      createStub({ status: 'OK', costUsd: 1 }),
    'uat-create': createStub({ status: 'OK', costUsd: 0 })
  };
}

test('A: passing a tenantContext (no walletConfig) does not change the run outcome', async () => {
  const tenantContext = createTenantContext('tenant-a');
  const result = await executeRun({
    runId: 'run-a01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir, tenantContext
  });
  expect(result.state).toBe('OWNER_UAT');
  expect(result.total_usd).toBeCloseTo(4);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tenant-run-integration --no-coverage -t "does not change the run outcome"`
Expected: PASS-or-FAIL is ambiguous because `executeRun` ignores unknown keys today. To force a real red, FIRST add an assertion that proves the param is recognized. Replace the test body's last two lines with a guard that only the new signature satisfies -- skip this step if the destructured param is already present. (If it already passes, that is acceptable for a pure-additive seam; proceed to Step 3 to make the param explicit.)

- [ ] **Step 3: Add the params to `executeRun`**

In `orchestrator/index.js`, change the destructured signature (currently `:19-22`):

```javascript
async function executeRun({
  runId, capUsd, adapters, projectSlug = 'default', runsDir = 'runs', logsDir = 'logs', resumeFrom = null,
  workDir, autoAcceptPermissions = false, agentSettings = {},
  tenantContext = null, walletConfig = null, now = () => new Date().toISOString()
}) {
```

- [ ] **Step 4: Thread params through `resumeRun`**

Change `resumeRun` (currently `:183-186`):

```javascript
async function resumeRun({ runId, newCapUsd, adapters, projectSlug = 'default', runsDir = 'runs', logsDir = 'logs', workDir, autoAcceptPermissions = false, agentSettings = {}, tenantContext = null, walletConfig = null, now = () => new Date().toISOString() }) {
  const cp = loadSnapshot(runsDir, runId);
  return executeRun({ runId, capUsd: newCapUsd, adapters, projectSlug, runsDir, logsDir, resumeFrom: cp, workDir, autoAcceptPermissions, agentSettings, tenantContext, walletConfig, now });
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest tenant-run-integration --no-coverage`
Expected: PASS (1 test).

- [ ] **Step 6: Commit**

```bash
git add orchestrator/index.js orchestrator/test/tenant-run-integration.test.js
git commit -m "feat(orchestrator): thread tenantContext/walletConfig/now into executeRun seam"
```

---

## Task B: Per-phase wallet debit (parent item b)

After a phase records its cost, debit the tenant wallet by `providerCost x marginMultiplier`. Fires only when `tenantContext` and a numeric `walletConfig.marginMultiplier` are present.

**Files:**
- Modify: `orchestrator/index.js` (require `wallet`; debit block after the cost-record block at `:114-125`)
- Test: `orchestrator/test/tenant-run-integration.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
test('B: each phase debits the tenant wallet at provider cost x margin', async () => {
  const tenantContext = createTenantContext('tenant-b');
  // Seed the wallet so the balance is observable.
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-b' });

  const result = await executeRun({
    runId: 'run-b01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext, walletConfig: { marginMultiplier: 1.5 }
  });

  expect(result.state).toBe('OWNER_UAT');
  // Provider cost across phases = 1 + 2 + 1 + 0 = 4; marked up x1.5 = 6.
  // Balance = 100 - 6 = 94.
  expect(balanceOf(runsDir, tenantContext)).toBeCloseTo(94);
});

test('B: no tenantContext means no debit (legacy run, wallet untouched)', async () => {
  const tenantContext = createTenantContext('tenant-b2');
  creditWallet(runsDir, tenantContext, { amountUsd: 10, idemKey: 'seed-b2' });
  await executeRun({ runId: 'run-b02', capUsd: 100, adapters: okAdapters(), runsDir, logsDir });
  expect(balanceOf(runsDir, tenantContext)).toBeCloseTo(10);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tenant-run-integration --no-coverage -t "debits the tenant wallet"`
Expected: FAIL -- balance is still 100 (no debit wired yet).

- [ ] **Step 3: Require the wallet module**

Add to the require block at the top of `orchestrator/index.js` (after the `cap-guard` require at `:10`):

```javascript
const { debitWallet } = require('./wallet');
```

- [ ] **Step 4: Add the debit after the cost-record block**

In `executeRun`, immediately AFTER the telemetry `if (result.costEstimate) { ... }` block (currently ends at `:125`, before `envelopePath = result.reportFilePath;`), insert:

```javascript
      // Phase 10 Task 6 (b): debit the tenant wallet for this phase's metered
      // spend. providerCost x margin drains the prepaid balance (ADR-022).
      // Fires only for an authenticated, wallet-configured run; legacy runs skip.
      if (tenantContext && walletConfig && Number.isFinite(walletConfig.marginMultiplier)) {
        const ce = result.costEstimate || {};
        debitWallet(
          runsDir,
          tenantContext,
          {
            provider: ce.provider || 'unknown',
            model: ce.model || null,
            tokensIn: ce.tokens_in || 0,
            tokensOut: ce.tokens_out || 0,
            providerCostUsd: agentCostUsd,
            runId
          },
          walletConfig.marginMultiplier
        );
      }
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest tenant-run-integration --no-coverage`
Expected: PASS (all Task A + B tests).

- [ ] **Step 6: Commit**

```bash
git add orchestrator/index.js orchestrator/test/tenant-run-integration.test.js
git commit -m "feat(orchestrator): debit tenant wallet per phase on metered spend"
```

---

## Task C: Daily spend ceiling pre-phase pause (parent item c)

Before a phase runs, if a daily ceiling is configured, project `spentToday + phaseEstimate` and pause at the boundary if it would breach -- mirroring the predictive cap block exactly.

**Files:**
- Modify: `orchestrator/index.js` (require `daily-ceiling`; new block after the predictive-cap block at `:70`)
- Test: `orchestrator/test/tenant-run-integration.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { loadSnapshot } = require('../run-recovery');

test('C: a phase whose estimate would breach the daily ceiling pauses before spending', async () => {
  const tenantContext = createTenantContext('tenant-c');
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-c' });

  const result = await executeRun({
    runId: 'run-c01', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext,
    walletConfig: { marginMultiplier: 1, dailyCeilingUsd: 0.5 },
    agentSettings: { 'input-ai': { costCap: 1 } }, // estimate 1 > ceiling 0.5
    now: () => '2026-06-18T10:00:00Z'
  });

  // Paused before the first phase: nothing spent, run aborted at the boundary.
  expect(result.state).toBe('ABORTED');
  expect(result.total_usd).toBeCloseTo(0);
  const snap = loadSnapshot(runsDir, 'run-c01');
  expect(snap.reason).toBe('daily_ceiling_exceeded');
});

test('C: within the daily ceiling, the run proceeds normally', async () => {
  const tenantContext = createTenantContext('tenant-c2');
  creditWallet(runsDir, tenantContext, { amountUsd: 100, idemKey: 'seed-c2' });
  const result = await executeRun({
    runId: 'run-c02', capUsd: 100, adapters: okAdapters(), runsDir, logsDir,
    tenantContext,
    walletConfig: { marginMultiplier: 1, dailyCeilingUsd: 100 },
    agentSettings: { 'input-ai': { costCap: 1 } },
    now: () => '2026-06-18T10:00:00Z'
  });
  expect(result.state).toBe('OWNER_UAT');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest tenant-run-integration --no-coverage -t "pauses before spending"`
Expected: FAIL -- run reaches `OWNER_UAT` (no daily check wired), and `loadSnapshot` finds no `daily_ceiling_exceeded` snapshot.

- [ ] **Step 3: Require the daily-ceiling module**

Add to the require block in `orchestrator/index.js` (after the new `wallet` require from Task B):

```javascript
const { spentToday, evaluateDailyCeiling } = require('./daily-ceiling');
```

- [ ] **Step 4: Add the daily-ceiling block after the predictive-cap block**

In `executeRun`, immediately AFTER the predictive-cap `if (Number.isFinite(phaseEstimateUsd) ...) { ... }` block (currently ends at `:70`), insert:

```javascript
      // Phase 10 Task 6 (c): per-tenant DAILY spend ceiling -- the third
      // independent backstop (ADR-022). Like the predictive cap, this arms only
      // when a per-phase estimate exists; it sums today's tenant debits and
      // pauses at this boundary BEFORE the phase spends if the projection
      // breaches the ceiling. Reuses the cap pause/resume path.
      if (
        tenantContext &&
        walletConfig &&
        Number.isFinite(walletConfig.dailyCeilingUsd) && walletConfig.dailyCeilingUsd > 0 &&
        Number.isFinite(phaseEstimateUsd) && phaseEstimateUsd > 0
      ) {
        const daily = evaluateDailyCeiling({
          dailyCeilingUsd: walletConfig.dailyCeilingUsd,
          spentTodayUsd: spentToday(runsDir, tenantContext, now()),
          prospectiveUsd: phaseEstimateUsd
        });
        if (!daily.proceed) {
          const report = cost.report();
          saveFailure(runsDir, runId, { state, envelopePath, costReport: report, reason: 'daily_ceiling_exceeded' });
          appendLedgerEntry(runsDir, { runId, projectSlug, outcome: 'daily_ceiling_exceeded', totalUsd: report.total_usd, lanes: report.lanes, cacheSavingsUsd: report.cacheSavingsUsd });
          telemetry.emit(EVENTS.COST_BREACH, runId, { state });
          notifyOwner(runsDir, runId, `Daily spend ceiling would be exceeded before ${agentId} (projected $${daily.projectedUsd} > ceiling $${daily.ceilingUsd}). Resume with: node orchestrator/index.js --resume ${runId}`);
          console.log(`[AAL] PAUSED ${runId}`);
          state = advance(state, 'cap');
          break;
        }
      }
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx jest tenant-run-integration --no-coverage`
Expected: PASS (all Task A + B + C tests).

- [ ] **Step 6: Commit**

```bash
git add orchestrator/index.js orchestrator/test/tenant-run-integration.test.js
git commit -m "feat(orchestrator): pause at phase boundary on per-tenant daily ceiling"
```

---

## Task D: Tenant-scoped vault ACL (parent items a-tail / Task 1 carry)

Add a tenant-scoped branch to `checkWritePermitted`. When a `tenantContext` is supplied, the path must be `<tenant_id>/<project-slug>/...`; the tenant prefix is validated structurally via `tenant-scope.scopedPath`, and ACL patterns match against the tenant-relative remainder so the `.vault-acl.json` format is unchanged. Absent a `tenantContext`, the legacy single-segment behavior (and all existing tests) is preserved.

**Files:**
- Modify: `hooks/vault-acl.js:10-33` (`checkWritePermitted`)
- Test: `hooks/test/vault-acl.test.js` (append a new describe block)

- [ ] **Step 1: Write the failing tests**

Append to `hooks/test/vault-acl.test.js`:

```javascript
describe('tenant-scoped layout', () => {
  const { createTenantContext } = require('../../orchestrator/tenant-scope');

  function writeAcl() {
    fs.writeFileSync(path.join(tmpVault, '.vault-acl.json'), JSON.stringify({
      agents: { 'input-ai': { write: ['{project-slug}/handover/**'] } }
    }));
  }

  test('allows a write under the caller tenant prefix matching the pattern', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    const result = checkWritePermitted('input-ai', 'tenant-a/proj/handover/file.md', ctx);
    expect(result.allowed).toBe(true);
  });

  test('blocks a write whose outer segment is a different tenant', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    const result = checkWritePermitted('input-ai', 'tenant-b/proj/handover/file.md', ctx);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/tenant/i);
  });

  test('blocks a tenant-prefixed path that does not match the agent pattern', () => {
    writeAcl();
    const { checkWritePermitted } = require('../../hooks/vault-acl');
    const ctx = createTenantContext('tenant-a');
    const result = checkWritePermitted('input-ai', 'tenant-a/proj/docs/report.html', ctx);
    expect(result.allowed).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest vault-acl --no-coverage -t "tenant-scoped layout"`
Expected: FAIL -- the cross-tenant write is currently allowed (third arg ignored; `slug` is read from segment 0 so `tenant-a` is treated as the project slug and the pattern never matches).

- [ ] **Step 3: Add the tenant-scoped branch to `checkWritePermitted`**

Replace the body of `checkWritePermitted` in `hooks/vault-acl.js:10-33` with:

```javascript
function checkWritePermitted(agentId, relativePath, tenantContext = null) {
  relativePath = relativePath.replace(/\\/g, '/');
  let acl;
  try {
    acl = JSON.parse(fs.readFileSync(ACL_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { allowed: true, reason: 'acl_not_configured' };
    throw err;
  }
  const agentRules = acl.agents[agentId];
  if (!agentRules) {
    return { allowed: false, reason: 'Unknown agent id: ' + agentId };
  }

  // Phase 10 Task 6 (d): tenant-scoped layout. The path must be
  // <tenant_id>/<project-slug>/... . Validate the tenant prefix structurally
  // via scopedPath (ADR-021) and match ACL patterns against the tenant-relative
  // remainder, so .vault-acl.json keeps its {project-slug} format. Absent a
  // tenantContext, fall through to the legacy single-segment behavior.
  let pathForMatch = relativePath;
  let slug;
  if (tenantContext) {
    const segments = relativePath.split('/');
    const tenantRelative = segments.slice(1).join('/');
    // scopedPath rebuilds <tenant_id>/<rest>; if it does not equal the supplied
    // path, the outer segment is not this tenant -> cross-tenant write blocked.
    let expected;
    try {
      expected = tenantContext.scopedPath(tenantRelative);
    } catch (err) {
      return { allowed: false, reason: 'invalid tenant-scoped path: ' + err.message };
    }
    if (expected !== relativePath) {
      return { allowed: false, reason: 'cross-tenant write blocked for tenant \'' + tenantContext.tenantId + '\': ' + relativePath };
    }
    pathForMatch = tenantRelative;
    slug = tenantRelative.split('/')[0];
  } else {
    slug = relativePath.split('/')[0];
  }

  const normalizedPatterns = (agentRules.write || []).map(p => p.replace('{project-slug}', slug));
  const matchedPattern = normalizedPatterns.find(pattern => minimatch(pathForMatch, pattern));
  if (matchedPattern) {
    return { allowed: true, matchedPattern };
  }
  return {
    allowed: false,
    reason: 'Agent \'' + agentId + '\' has no write permission for path \'' + relativePath + '\''
  };
}
```

- [ ] **Step 4: Run the full ACL suite to verify new tests pass and legacy tests still pass**

Run: `npx jest vault-acl --no-coverage`
Expected: PASS -- new tenant-scoped tests pass; every pre-existing test (legacy single-segment, three-arg-absent) still passes unchanged.

- [ ] **Step 5: Commit**

```bash
git add hooks/vault-acl.js hooks/test/vault-acl.test.js
git commit -m "feat(vault-acl): tenant-scoped write paths via scopedPath (back-compat)"
```

---

## Task E: Full-suite verification + plan update

- [ ] **Step 1: Run the full suite**

Run: `npx jest`
Expected: All tests pass (prior 481 passed / 2 skipped baseline + the new tenant-run-integration and tenant-scoped ACL tests; 0 failed).

- [ ] **Step 2: Update the parent plan checkboxes**

In `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md`, Task 6, flip items (a), (c-carry daily-ceiling), and (d-carry vault-acl) from `[ ]` to `[x]` with the commit refs, and note item (b) per-phase debit as done. Reference success criteria C10-02 (cross-tenant blocked) and C10-05 (three ceilings) moving toward pass.

- [ ] **Step 3: Commit the plan update**

```bash
git add docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md
git commit -m "docs(phase-10): mark Task 6 tenant-run integration (a-d) done"
```

---

## Self-Review

**Spec coverage:**
- (a) tenant-aware `executeRun` -> Task A.
- (b) per-phase `wallet.debitWallet` -> Task B.
- (c) daily-ceiling wired -> Task C.
- (d) vault-acl tenant cutover -> Task D.
All four parent items map to a task. The two parent EXTERNAL items (OAuth/HTTP/keychain verify fn; hook caller migration) are explicitly listed OUT of scope with rationale.

**Type consistency:**
- `debitWallet(baseRunsDir, tenantContext, { provider, model, tokensIn, tokensOut, providerCostUsd, runId }, marginMultiplier)` -- matches `wallet.js:46-51`.
- `spentToday(baseRunsDir, tenantContext, nowIso)` and `evaluateDailyCeiling({ dailyCeilingUsd, spentTodayUsd, prospectiveUsd })` -- match `daily-ceiling.js:29,51`; returned `.proceed/.projectedUsd/.ceilingUsd` used as defined.
- `createTenantContext(tenantId)` returns a frozen `{ tenantId, scopedPath }` -- `scopedPath` used in Task D matches `tenant-scope.js:30-44`.
- `agentCostUsd` is the per-phase USD returned by `cost.record(...)` (`index.js:114`) -> used as `providerCostUsd`.
- New reason string `daily_ceiling_exceeded` is consistent between `saveFailure`, `appendLedgerEntry`, and the Task C snapshot assertion.

**Placeholder scan:** No TBD/TODO/"handle edge cases"; every code step shows complete code and every run step shows the exact command and expected result.

**Deviation flagged:** Task D keeps the legacy ACL branch and ADDS tenant-layout tests rather than rewriting ~150 existing tests (Design Decision 7) -- lower-risk and required while the hook caller is unmigrated.
