# Phase 10 Task 9 -- Abuse + Trial Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Parent plan:** `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md` (Task 9, Q11/Q14).

**Goal:** Make it structurally unprofitable to abuse the platform: trial credit is granted at most once per verified tenant, top-ups must clear a minimum, and per-tier session/device limits bound concurrent use. All as pure, fail-closed logic over the existing tenant ledger and wallet.

**Architecture:** Three small pure modules following the `cap-guard.js` / `daily-ceiling.js` pattern -- deterministic decisions over injected state, no I/O of their own beyond the existing tenant-ledger/wallet helpers. The trial grant reuses `wallet.creditWallet` with a deterministic per-tenant idempotency key, so a Sybil cannot farm it: a replay credits zero.

**Tech Stack:** Node.js CommonJS, Jest. Depends on `orchestrator/wallet.js` (creditWallet/balanceOf), `orchestrator/tenant-ledger.js` (readTenantLedger), `orchestrator/tenant-scope.js`.

---

## Scope
In scope (in-repo, TDD): `orchestrator/trial-credit.js`, `orchestrator/min-topup.js`, `orchestrator/tier-limits.js`.

OUT of scope (app composition / external): Stripe Radar configuration; real device fingerprinting; the source of the `googleVerified` / `cardValidated` booleans (they arrive from the auth claims / Stripe SetupIntent). The per-tenant DAILY ceiling (a Q14 control) is already shipped in `orchestrator/daily-ceiling.js` -- this plan cross-links it, does not duplicate it.

## Key Design Decisions
1. **Trial is idempotent by construction.** Grant uses `idemKey = 'trial:' + tenantId`. `creditWallet` already no-ops a duplicate idem key, so re-running the signup flow never double-grants. This is the anti-Sybil core, not a counter that can race.
2. **Eligibility is fail-closed.** Missing/false `googleVerified` or `cardValidated`, or an existing trial row, yields `{ eligible: false, reason }`. No defaults that grant.
3. **Minimum top-up is a pure validator** applied BEFORE the Stripe `createTopUp` call; it does not touch Stripe.
4. **Tier limits are data-driven.** A `limitsByTier` map is passed in; the module decides proceed/deny. No hard-coded tier table (that is config/ADR-022 numbers, set at launch).

## File Structure
- Create: `orchestrator/trial-credit.js`, `orchestrator/min-topup.js`, `orchestrator/tier-limits.js`
- Test: `orchestrator/test/trial-credit.test.js`, `orchestrator/test/min-topup.test.js`, `orchestrator/test/tier-limits.test.js`

## Test command
`npx jest trial-credit min-topup tier-limits --no-coverage`

---

## Task 1: Minimum top-up validator

**Files:** Create `orchestrator/min-topup.js`; Test `orchestrator/test/min-topup.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { validateTopUp } = require('../min-topup');

test('accepts a top-up at or above the minimum', () => {
  expect(validateTopUp({ amountUsd: 10, minTopUpUsd: 5 })).toEqual({ ok: true });
  expect(validateTopUp({ amountUsd: 5, minTopUpUsd: 5 })).toEqual({ ok: true });
});

test('rejects a top-up below the minimum', () => {
  const v = validateTopUp({ amountUsd: 2, minTopUpUsd: 5 });
  expect(v.ok).toBe(false);
  expect(v.reason).toMatch(/minimum/i);
});

test('throws on non-finite or non-positive inputs', () => {
  expect(() => validateTopUp({ amountUsd: 0, minTopUpUsd: 5 })).toThrow();
  expect(() => validateTopUp({ amountUsd: 10, minTopUpUsd: 0 })).toThrow();
});
```

- [ ] **Step 2: Run to verify FAIL** -- `npx jest min-topup --no-coverage`

- [ ] **Step 3: Implement**

```javascript
'use strict';

// ADR-022/Q14 minimum top-up gate. Pure validator applied BEFORE the Stripe
// createTopUp call; it makes no Stripe call and no wallet change.

function isFiniteNumber(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function validateTopUp({ amountUsd, minTopUpUsd } = {}) {
  if (!isFiniteNumber(amountUsd) || amountUsd <= 0) {
    throw new Error('amountUsd must be a finite number > 0');
  }
  if (!isFiniteNumber(minTopUpUsd) || minTopUpUsd <= 0) {
    throw new Error('minTopUpUsd must be a finite number > 0');
  }
  if (amountUsd < minTopUpUsd) {
    return { ok: false, reason: 'below minimum top-up of $' + minTopUpUsd };
  }
  return { ok: true };
}

module.exports = { validateTopUp };
```

- [ ] **Step 4: Run to verify PASS** -- `npx jest min-topup --no-coverage`
- [ ] **Step 5: Commit** -- `git add orchestrator/min-topup.js orchestrator/test/min-topup.test.js && git commit -m "feat(min-topup): pure minimum top-up validator (Q14)"`

---

## Task 2: Trial-credit eligibility + idempotent grant (anti-Sybil)

**Files:** Create `orchestrator/trial-credit.js`; Test `orchestrator/test/trial-credit.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const os = require('os');
const path = require('path');
const fs = require('fs');
const { createTenantContext } = require('../tenant-scope');
const { balanceOf } = require('../wallet');
const { evaluateTrialEligibility, grantTrialCredit } = require('../trial-credit');

let tmpDir, runsDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aal-trial-')); runsDir = path.join(tmpDir, 'runs'); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('eligible only when google-verified AND card-validated AND no prior trial', () => {
  const ctx = createTenantContext('tenant-a');
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: true }).eligible).toBe(true);
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: false, cardValidated: true }).eligible).toBe(false);
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: false }).eligible).toBe(false);
});

test('a Sybil cannot farm trial credit: a second grant credits nothing', () => {
  const ctx = createTenantContext('tenant-a');
  grantTrialCredit(runsDir, ctx, { trialUsd: 5 });
  const afterFirst = balanceOf(runsDir, ctx);
  grantTrialCredit(runsDir, ctx, { trialUsd: 5 }); // replay
  const afterSecond = balanceOf(runsDir, ctx);
  expect(afterFirst).toBeCloseTo(5);
  expect(afterSecond).toBeCloseTo(5); // idempotent -- not 10
  // and eligibility now reports false
  expect(evaluateTrialEligibility(runsDir, ctx, { googleVerified: true, cardValidated: true }).eligible).toBe(false);
});
```

- [ ] **Step 2: Run to verify FAIL** -- `npx jest trial-credit --no-coverage`

- [ ] **Step 3: Implement**

```javascript
'use strict';

// ADR-022/Q14 trial credit. Anti-Sybil by construction: the grant credits the
// wallet with a deterministic per-tenant idem key, so a replay (re-running the
// signup flow) credits zero. Eligibility is fail-closed.

const { creditWallet } = require('./wallet');
const { readTenantLedger } = require('./tenant-ledger');

function trialIdemKey(tenantId) {
  return 'trial:' + tenantId;
}

function hasPriorTrial(baseRunsDir, tenantContext) {
  const rows = readTenantLedger(baseRunsDir, tenantContext);
  return rows.some(row => row && row.idem_key === trialIdemKey(tenantContext.tenantId));
}

function evaluateTrialEligibility(baseRunsDir, tenantContext, { googleVerified, cardValidated } = {}) {
  if (googleVerified !== true) return { eligible: false, reason: 'google_unverified' };
  if (cardValidated !== true) return { eligible: false, reason: 'card_unvalidated' };
  if (hasPriorTrial(baseRunsDir, tenantContext)) return { eligible: false, reason: 'trial_already_granted' };
  return { eligible: true, reason: 'eligible' };
}

// Idempotent grant: creditWallet no-ops a duplicate idem key (ADR-022), so a
// second call for the same tenant adds nothing.
function grantTrialCredit(baseRunsDir, tenantContext, { trialUsd } = {}) {
  return creditWallet(baseRunsDir, tenantContext, {
    amountUsd: trialUsd,
    stripeRef: null,
    idemKey: trialIdemKey(tenantContext.tenantId),
  });
}

module.exports = { evaluateTrialEligibility, grantTrialCredit };
```

- [ ] **Step 4: Run to verify PASS** -- `npx jest trial-credit --no-coverage`
- [ ] **Step 5: Commit** -- `git add orchestrator/trial-credit.js orchestrator/test/trial-credit.test.js && git commit -m "feat(trial-credit): fail-closed eligibility + idempotent anti-Sybil grant (Q14)"`

---

## Task 3: Per-tier session/device limits

**Files:** Create `orchestrator/tier-limits.js`; Test `orchestrator/test/tier-limits.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { evaluateSessionLimit } = require('../tier-limits');

const LIMITS = { free: { maxSessions: 1 }, pro: { maxSessions: 5 } };

test('allows a new session below the tier limit', () => {
  expect(evaluateSessionLimit({ tier: 'pro', activeSessions: 2, limitsByTier: LIMITS }).proceed).toBe(true);
});

test('denies a new session at the tier limit', () => {
  const v = evaluateSessionLimit({ tier: 'free', activeSessions: 1, limitsByTier: LIMITS });
  expect(v.proceed).toBe(false);
  expect(v.reason).toMatch(/limit/i);
});

test('an unknown tier fails closed (denies)', () => {
  expect(evaluateSessionLimit({ tier: 'ghost', activeSessions: 0, limitsByTier: LIMITS }).proceed).toBe(false);
});
```

- [ ] **Step 2: Run to verify FAIL** -- `npx jest tier-limits --no-coverage`

- [ ] **Step 3: Implement**

```javascript
'use strict';

// Q8/Q14 per-tier session/device limits. Pure, data-driven, fail-closed. The
// tier->limit map is injected (config/ADR-022 numbers set at launch), so this
// module hard-codes no tier table.

function evaluateSessionLimit({ tier, activeSessions, limitsByTier } = {}) {
  const rule = limitsByTier && limitsByTier[tier];
  if (!rule || typeof rule.maxSessions !== 'number') {
    return { proceed: false, reason: 'unknown_tier_fail_closed' };
  }
  if (!Number.isFinite(activeSessions) || activeSessions < 0) {
    return { proceed: false, reason: 'invalid_active_sessions' };
  }
  const proceed = activeSessions < rule.maxSessions;
  return {
    proceed,
    reason: proceed ? 'within_session_limit' : 'session_limit_reached',
    maxSessions: rule.maxSessions,
  };
}

module.exports = { evaluateSessionLimit };
```

- [ ] **Step 4: Run to verify PASS** -- `npx jest tier-limits --no-coverage`
- [ ] **Step 5: Commit** -- `git add orchestrator/tier-limits.js orchestrator/test/tier-limits.test.js && git commit -m "feat(tier-limits): pure per-tier session/device limit policy (Q8/Q14)"`

---

## Self-Review
- Q14 controls: min top-up (Task 1), trial gating + anti-Sybil (Task 2), session/device limits (Task 3), daily ceiling (already shipped, cross-linked). Stripe Radar + fingerprinting are external.
- Anti-Sybil success criterion (C9 in parent): a second trial grant credits nothing -- proven by the idempotent-grant test.
- Type consistency: `validateTopUp({amountUsd,minTopUpUsd})`; `evaluateTrialEligibility(baseRunsDir,tenantContext,{googleVerified,cardValidated})`; `grantTrialCredit(baseRunsDir,tenantContext,{trialUsd})`; `evaluateSessionLimit({tier,activeSessions,limitsByTier})`.
- All three mirror the established pure-decision pattern (`daily-ceiling.js`), reuse `creditWallet`/`readTenantLedger`, and never invent a stored counter that could race.
