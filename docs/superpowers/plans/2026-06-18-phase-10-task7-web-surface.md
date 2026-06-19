# Phase 10 Task 7 -- Web Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Parent plan:** `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md` (Task 7, Q9 layout).

**Goal:** Ship the billing/onboarding surface: signup -> Stripe checkout -> dashboard, with an always-visible balance + dynamic runs-remaining + Top up, and a run view with a live 4-phase bar, cap burn-down, artifacts, and Resume on cap-pause.

**Architecture:** The repo's `app/` is a Vite + React (+ Electron) app named Ourobores with existing components (`App.jsx`, `CostDashboard.jsx`, `Onboarding.jsx`, `Settings.jsx`) and Jest tests. The testable core is split out of the components: a backend API client over an INJECTED `fetch` (attaches the JWT, calls backend endpoints) and PURE view-model helpers (balance formatting, dynamic runs-remaining, 4-phase bar state, burn-down). React components render those; the visual layer is manual-verify via `npm --prefix app run dev`.

**Tech Stack:** React 18, Vite 5, Jest (already configured in `app/`). No new runtime deps.

---

## Scope
In scope (in-repo, TDD): `app/src/api/backendClient.js` (injected fetch), `app/src/viewmodel/dashboard.js` (pure formatters), and wiring them into the existing dashboard/run-view components.

OUT of scope (app composition / external): the backend HTTP endpoints themselves (served by the orchestrator + auth layer); the Stripe Checkout redirect (a hosted Stripe page); real JWT issuance. Components that only render are verified manually, not via a DOM testing lib (none is installed; do not add one in this task).

## Key Design Decisions
1. **No `fetch` global in the client.** `createBackendClient({ fetch, baseUrl, getToken })` takes an injected `fetch` and a `getToken()` that returns the current JWT. Tests pass a mock fetch; no network, no jsdom needed.
2. **JWT on every call, never a provider key.** The client attaches `Authorization: Bearer <jwt>`; it has no concept of a provider key.
3. **View-model is pure.** Runs-remaining, phase-bar state, and burn-down are pure functions of backend data, unit-tested without React.
4. **Dynamic runs-remaining mirrors the backend formula** (`floor(balance / avgRunCost)`, ADR-022 Q5) so the display matches the server; the client does not invent its own number when the server provides one -- it falls back to the formula only if `avgRunCost` is present and the server omitted the count.

## File Structure
- Create: `app/src/api/backendClient.js`, `app/src/viewmodel/dashboard.js`
- Test: `app/src/api/backendClient.test.js`, `app/src/viewmodel/dashboard.test.js`
- Modify (wire, manual-verify): `app/src/CostDashboard.jsx` (or a new `RunView.jsx`) to consume the client + view-model.

## Test command
`npx jest --config app/ app/src/api app/src/viewmodel --no-coverage` (or the app's existing jest invocation; confirm how `app/src/loaderRegistry.test.js` is run and match it).

---

## Task 1: Pure dashboard view-model

**Files:** Create `app/src/viewmodel/dashboard.js`; Test `app/src/viewmodel/dashboard.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { formatBalance, runsRemaining, phaseBar, burnDown } = require('./dashboard');

test('formatBalance renders USD to 2 decimals', () => {
  expect(formatBalance(42.1)).toBe('$42.10');
  expect(formatBalance(0)).toBe('$0.00');
});

test('runsRemaining uses the server count when present, else floor(balance/avgRunCost)', () => {
  expect(runsRemaining({ serverCount: 9 })).toBe(9);
  expect(runsRemaining({ balanceUsd: 42, avgRunCostUsd: 5 })).toBe(8);
  expect(runsRemaining({ balanceUsd: 42, avgRunCostUsd: 0 })).toBe(0); // guard div-by-zero
});

test('phaseBar maps a run state to a 4-phase index', () => {
  expect(phaseBar('INPUT_RUNNING')).toEqual({ index: 0, total: 4, label: 'Input' });
  expect(phaseBar('QA_RUNNING')).toEqual({ index: 2, total: 4, label: 'QA' });
  expect(phaseBar('OWNER_UAT')).toEqual({ index: 3, total: 4, label: 'UAT' });
});

test('burnDown computes spent and estimated remaining against the cap', () => {
  expect(burnDown({ capUsd: 5, spentUsd: 3.1 })).toEqual({ spentUsd: 3.1, remainingUsd: 1.9, fraction: 0.62 });
});
```

- [ ] **Step 2: Run to verify FAIL**

- [ ] **Step 3: Implement**

```javascript
'use strict';

// Q9 dashboard view-model. Pure functions of backend data -- no React, no fetch.

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

function formatBalance(usd) {
  const n = Number.isFinite(usd) ? usd : 0;
  return '$' + n.toFixed(2);
}

// ADR-022 Q5 dynamic estimate. Prefer the server-provided count; otherwise
// floor(balance / avgRunCost). Guards div-by-zero.
function runsRemaining({ serverCount, balanceUsd, avgRunCostUsd } = {}) {
  if (Number.isFinite(serverCount)) return serverCount;
  if (!Number.isFinite(avgRunCostUsd) || avgRunCostUsd <= 0) return 0;
  return Math.floor((Number(balanceUsd) || 0) / avgRunCostUsd);
}

const PHASES = [
  { state: 'INPUT_RUNNING', label: 'Input' },
  { state: 'BUILD_RUNNING', label: 'Build' },
  { state: 'QA_RUNNING', label: 'QA' },
  { state: 'UAT_RUNNING', label: 'UAT' },
  { state: 'OWNER_UAT', label: 'UAT' },
];

function phaseBar(runState) {
  const i = PHASES.findIndex(p => p.state === runState);
  // OWNER_UAT maps to the last (index 3) bar; everything else by position, capped.
  const index = runState === 'OWNER_UAT' ? 3 : (i < 0 ? 0 : Math.min(i, 3));
  const label = (PHASES.find(p => p.state === runState) || PHASES[0]).label;
  return { index, total: 4, label };
}

function burnDown({ capUsd, spentUsd } = {}) {
  const cap = Number(capUsd) || 0;
  const spent = Number(spentUsd) || 0;
  const remainingUsd = round2(cap - spent);
  const fraction = cap > 0 ? round2(spent / cap) : 0;
  return { spentUsd: round2(spent), remainingUsd, fraction };
}

module.exports = { formatBalance, runsRemaining, phaseBar, burnDown };
```

- [ ] **Step 4: Run to verify PASS**
- [ ] **Step 5: Commit** -- `git add app/src/viewmodel/ && git commit -m "feat(web): pure dashboard view-model (balance/runs/phase/burndown)"`

---

## Task 2: Backend API client over injected fetch

**Files:** Create `app/src/api/backendClient.js`; Test `app/src/api/backendClient.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { createBackendClient } = require('./backendClient');

function mockFetch(responseBody, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => responseBody }; };
  fetch.calls = calls;
  return fetch;
}

test('attaches the JWT as a bearer token and never a provider key', async () => {
  const fetch = mockFetch({ balanceUsd: 42 });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => 'jwt-123' });
  const out = await client.getWallet();
  expect(out.balanceUsd).toBe(42);
  const { opts, url } = fetch.calls[0];
  expect(url).toBe('https://api.test/wallet');
  expect(opts.headers.Authorization).toBe('Bearer jwt-123');
  expect(JSON.stringify(opts)).not.toMatch(/sk-/);
});

test('startRun posts the cap and returns the run id', async () => {
  const fetch = mockFetch({ runId: 'run-9' });
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => 'jwt-123' });
  const out = await client.startRun({ prompt: 'build X', capUsd: 5 });
  expect(out.runId).toBe('run-9');
  expect(fetch.calls[0].opts.method).toBe('POST');
  expect(JSON.parse(fetch.calls[0].opts.body)).toEqual({ prompt: 'build X', capUsd: 5 });
});

test('throws on a non-ok response (fail closed)', async () => {
  const fetch = mockFetch({ error: 'nope' }, 402);
  const client = createBackendClient({ fetch, baseUrl: 'https://api.test', getToken: () => 'jwt-123' });
  await expect(client.getWallet()).rejects.toThrow();
});
```

- [ ] **Step 2: Run to verify FAIL**

- [ ] **Step 3: Implement**

```javascript
'use strict';

// Q9 web surface backend client. Wraps an INJECTED fetch (tests pass a mock).
// Attaches the JWT bearer on every call; has no concept of a provider key.

function createBackendClient({ fetch, baseUrl, getToken } = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is required (injected)');
  if (typeof baseUrl !== 'string' || !baseUrl) throw new Error('baseUrl is required');
  if (typeof getToken !== 'function') throw new Error('getToken is required');

  async function call(path, { method = 'GET', body } = {}) {
    const res = await fetch(baseUrl + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + getToken(),
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error('backend ' + path + ' failed: ' + res.status);
    return res.json();
  }

  return {
    getWallet: () => call('/wallet'),
    startRun: ({ prompt, capUsd }) => call('/runs', { method: 'POST', body: { prompt, capUsd } }),
    getRun: (runId) => call('/runs/' + encodeURIComponent(runId)),
    resumeRun: (runId) => call('/runs/' + encodeURIComponent(runId) + '/resume', { method: 'POST' }),
    listHistory: () => call('/runs'),
    createTopUp: ({ amountUsd }) => call('/wallet/topup', { method: 'POST', body: { amountUsd } }),
  };
}

module.exports = { createBackendClient };
```

- [ ] **Step 4: Run to verify PASS**
- [ ] **Step 5: Commit** -- `git add app/src/api/ && git commit -m "feat(web): backend API client over injected fetch, JWT bearer"`

---

## Task 3: Wire the dashboard + run view (manual-verify)

**Files:** Modify `app/src/CostDashboard.jsx`; optionally create `app/src/RunView.jsx`

- [ ] **Step 1:** Render the top bar from `getWallet()` -> `formatBalance(balanceUsd)` + `runsRemaining(...)` + a `Top up` button calling `createTopUp`.
- [ ] **Step 2:** Render the run view: cap entry feeding `startRun`, a 4-phase bar from `phaseBar(run.state)`, burn-down from `burnDown({capUsd, spentUsd})`, an artifacts list, and a `Resume` button (shown when `run.state` is a cap-pause / ABORTED-with-resumable snapshot) calling `resumeRun`.
- [ ] **Step 3: Manual verify** -- `npm --prefix app run dev`, point at a stub backend (or a local mock), confirm: balance + runs render, starting a run advances the phase bar, burn-down updates, Resume appears on a paused run. There is no automated DOM test in this task -- the logic is covered by Tasks 1-2; the wiring is verified by eye.
- [ ] **Step 4: Commit** -- `git add app/src && git commit -m "feat(web): wire dashboard + run view to client + view-model"`

---

## Self-Review
- Q9 layout: balance/runs/topup (Task 1+3), New Run cap entry + 4-phase bar + burn-down + Resume (Task 1+3), History/Wallet/Account/Billing nav (Task 3 wiring). Stripe Checkout + backend endpoints external.
- Type consistency: `createBackendClient({fetch,baseUrl,getToken})` methods getWallet/startRun/getRun/resumeRun/listHistory/createTopUp; view-model `formatBalance/runsRemaining/phaseBar/burnDown`.
- Testable core (client + view-model) is fully unit-tested with injected fetch and pure functions; the React layer is deliberately manual-verify because no DOM testing library is installed and adding one is out of this task's scope.
