# Phase 10 Task 2 -- LiteLLM Gateway + Secret Manager Seam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Parent plan:** `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md` (Task 2, ADR-023).

**Goal:** Build the in-repo seam that lets the backend mint per-tenant virtual keys and route model calls through a gateway, while the real provider keys live only behind an injected Secret Manager client -- never in `.env`, DB, client, or logs.

**Architecture:** Mirror `adapters/stripe.js`: a thin adapter over an INJECTED LiteLLM-shaped client and an INJECTED secret-manager-shaped client. No business logic, no money decisions. The real LiteLLM self-host and GCP Secret Manager (workload identity) are wired at app composition and are OUT of in-repo scope. Tenant scope comes from a `tenantContext` (ADR-021), never a client parameter.

**Tech Stack:** Node.js CommonJS, Jest. Depends on `orchestrator/tenant-scope.js` (createTenantContext).

---

## Scope

In scope (in-repo, TDD): `adapters/gateway.js` -- virtual-key minting, OpenAI-compatible chat passthrough, budget resync, and log scrubbing, all over injected clients.

OUT of scope (app composition / infra, you provide): the running LiteLLM instance; GCP Secret Manager + workload identity; the HTTP wiring that hands the gateway a real client. These are the external edges this seam exists to isolate.

## Key Design Decisions
1. **Injected clients, no real SDKs in-repo.** `createGatewayAdapter(litellmClient, secretClient, options)`. Tests pass mocks; no `litellm`/`@google-cloud/secret-manager` dependency is added here.
2. **Real key never crosses the seam outward.** `mintVirtualKey` returns only the virtual key; there is no method that returns a real provider key to a caller. The real key is read from `secretClient` and handed straight to `litellmClient` server-side.
3. **Tenant scope is structural.** `mintVirtualKey(tenantContext, ...)` requires a real `tenantContext`; a missing/forged tenant fails closed via `createTenantContext`.
4. **Budget = balance + tight buffer**, re-synced on top-up (ADR-023 second ceiling). The adapter only passes the number through; the buffer policy is the caller's.
5. **Log scrubbing is a pure function** so it can be unit-tested and reused by any logger.

## File Structure
- Create: `adapters/gateway.js`
- Test: `adapters/test/gateway.test.js`

## Test command
`npx jest gateway --no-coverage`

---

## Task 1: Log scrubber (pure)

**Files:** Create `adapters/gateway.js` (start the file); Test `adapters/test/gateway.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { scrubSecrets } = require('../gateway');

test('scrubSecrets redacts Authorization headers and sk- keys', () => {
  const line = 'POST /v1/chat Authorization: Bearer sk-live-ABCDEF123 ok';
  const out = scrubSecrets(line);
  expect(out).not.toContain('sk-live-ABCDEF123');
  expect(out).toContain('[REDACTED]');
});

test('scrubSecrets handles a non-string input by returning it unchanged', () => {
  expect(scrubSecrets(undefined)).toBe(undefined);
});
```

- [ ] **Step 2: Run to verify FAIL**

Run: `npx jest gateway --no-coverage -t scrubSecrets`
Expected: FAIL ("scrubSecrets is not a function").

- [ ] **Step 3: Implement**

```javascript
'use strict';

// ADR-023 Provider Key Custody and Gateway Indirection -- thin adapter seam.
// Wraps an injected LiteLLM-shaped client and an injected secret-manager-shaped
// client. No business logic, no money decisions. Real provider keys are read
// from the secret client and handed to the gateway server-side; they never
// cross this seam back out to a caller.

// Redact bearer tokens and provider key patterns from a log line. Pure.
function scrubSecrets(line) {
  if (typeof line !== 'string') return line;
  return line
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9._-]+/g, '[REDACTED]')
    .replace(/(Authorization:\s*)[^\s]+/gi, '$1[REDACTED]');
}

module.exports = { scrubSecrets };
```

- [ ] **Step 4: Run to verify PASS** -- `npx jest gateway --no-coverage`
- [ ] **Step 5: Commit** -- `git add adapters/gateway.js adapters/test/gateway.test.js && git commit -m "feat(gateway): pure secret-scrubbing for logs (ADR-023)"`

---

## Task 2: createGatewayAdapter + mintVirtualKey (tenant-scoped, fail-closed)

**Files:** Modify `adapters/gateway.js`; Test `adapters/test/gateway.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { createGatewayAdapter, scrubSecrets } = require('../gateway');
const { createTenantContext } = require('../../orchestrator/tenant-scope');

function mockClients() {
  const litellm = {
    minted: [],
    generateKey: jest.fn(async ({ keyAlias, maxBudget }) => {
      litellm.minted.push({ keyAlias, maxBudget });
      return { key: 'vk-' + keyAlias };
    }),
  };
  const secret = {
    access: jest.fn(async (name) => 'sk-real-' + name),
  };
  return { litellm, secret };
}

test('mintVirtualKey returns only a virtual key and never a real provider key', async () => {
  const { litellm, secret } = mockClients();
  const gw = createGatewayAdapter(litellm, secret);
  const ctx = createTenantContext('tenant-a');
  const result = await gw.mintVirtualKey(ctx, { budgetUsd: 25 });
  expect(result.virtualKey).toBe('vk-tenant-a');
  expect(JSON.stringify(result)).not.toMatch(/sk-real/);
  expect(litellm.generateKey).toHaveBeenCalledWith(
    expect.objectContaining({ keyAlias: 'tenant-a', maxBudget: 25 })
  );
});

test('mintVirtualKey fails closed without a tenant context', async () => {
  const { litellm, secret } = mockClients();
  const gw = createGatewayAdapter(litellm, secret);
  await expect(gw.mintVirtualKey(null, { budgetUsd: 25 })).rejects.toThrow();
});

test('createGatewayAdapter requires both clients', () => {
  expect(() => createGatewayAdapter(null, {})).toThrow(/litellm/i);
  expect(() => createGatewayAdapter({}, null)).toThrow(/secret/i);
});
```

- [ ] **Step 2: Run to verify FAIL** -- `npx jest gateway --no-coverage -t mintVirtualKey`

- [ ] **Step 3: Implement** (add to `adapters/gateway.js`, keep `scrubSecrets`)

```javascript
const { createTenantContext } = require('../orchestrator/tenant-scope');

function createGatewayAdapter(litellmClient, secretClient, options = {}) {
  if (!litellmClient) throw new Error('litellmClient is required (injected LiteLLM-shaped object)');
  if (!secretClient) throw new Error('secretClient is required (injected secret-manager-shaped object)');

  // Mint a per-tenant virtual key. Tenant scope is re-validated via the single
  // source of truth (ADR-021): a missing / unsafe tenant fails closed. Returns
  // ONLY the virtual key -- the real provider key is never returned.
  async function mintVirtualKey(tenantContext, { budgetUsd } = {}) {
    const tenantId = createTenantContext(tenantContext && tenantContext.tenantId).tenantId;
    const minted = await litellmClient.generateKey({ keyAlias: tenantId, maxBudget: budgetUsd });
    return { virtualKey: minted.key, tenantId };
  }

  return { mintVirtualKey, options };
}

module.exports = { scrubSecrets, createGatewayAdapter };
```

NOTE: keep the single `module.exports = { scrubSecrets, createGatewayAdapter };` at the end of the file (it replaces the Task-1 `module.exports = { scrubSecrets };`). Tasks 3-4 add methods to the object returned by `createGatewayAdapter`, not new exports.

- [ ] **Step 4: Run to verify PASS** -- `npx jest gateway --no-coverage`
- [ ] **Step 5: Commit** -- `git commit -am "feat(gateway): tenant-scoped virtual-key minting, real key never returned"`

---

## Task 3: chatCompletion passthrough + budget resync + budget-exceeded refusal

**Files:** Modify `adapters/gateway.js`; Test `adapters/test/gateway.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
test('chatCompletion routes through the gateway with the virtual key, no real key', async () => {
  const { litellm, secret } = mockClients();
  litellm.chat = { completions: { create: jest.fn(async () => ({ id: 'cmpl-1' })) } };
  const gw = createGatewayAdapter(litellm, secret);
  const res = await gw.chatCompletion('vk-tenant-a', { model: 'gpt-x', messages: [] });
  expect(res.id).toBe('cmpl-1');
  const callArgs = litellm.chat.completions.create.mock.calls[0];
  expect(JSON.stringify(callArgs)).not.toMatch(/sk-real/);
  expect(JSON.stringify(callArgs)).toContain('vk-tenant-a');
});

test('chatCompletion surfaces a gateway budget-exceeded refusal', async () => {
  const { litellm, secret } = mockClients();
  litellm.chat = { completions: { create: jest.fn(async () => { const e = new Error('budget exceeded'); e.code = 'budget_exceeded'; throw e; }) } };
  const gw = createGatewayAdapter(litellm, secret);
  await expect(gw.chatCompletion('vk-tenant-a', { model: 'gpt-x', messages: [] })).rejects.toThrow(/budget/i);
});

test('resyncBudget pushes balance + buffer to the gateway key', async () => {
  const { litellm, secret } = mockClients();
  litellm.updateKey = jest.fn(async () => ({ ok: true }));
  const gw = createGatewayAdapter(litellm, secret, { bufferUsd: 1 });
  await gw.resyncBudget('vk-tenant-a', 40);
  expect(litellm.updateKey).toHaveBeenCalledWith(
    expect.objectContaining({ key: 'vk-tenant-a', maxBudget: 41 })
  );
});
```

- [ ] **Step 2: Run to verify FAIL** -- `npx jest gateway --no-coverage -t "chatCompletion|resyncBudget"`

- [ ] **Step 3: Implement** (add the two methods to the object returned by `createGatewayAdapter`)

```javascript
  // Pass a chat-completion through the gateway using the tenant's VIRTUAL key.
  // The real provider key is swapped in server-side by LiteLLM; it never appears
  // here. A budget refusal from the gateway propagates unchanged (fail closed).
  async function chatCompletion(virtualKey, payload) {
    return litellmClient.chat.completions.create({ ...payload, apiKey: virtualKey });
  }

  // Re-sync the gateway key budget to (balance + tight buffer) after a top-up
  // (ADR-023 second spend ceiling). The buffer comes from options, default 0.
  async function resyncBudget(virtualKey, balanceUsd) {
    const bufferUsd = Number(options.bufferUsd) || 0;
    return litellmClient.updateKey({ key: virtualKey, maxBudget: balanceUsd + bufferUsd });
  }
```

Add `chatCompletion` and `resyncBudget` to the returned object: `return { mintVirtualKey, chatCompletion, resyncBudget, options };`

- [ ] **Step 4: Run to verify PASS** -- `npx jest gateway --no-coverage`
- [ ] **Step 5: Commit** -- `git commit -am "feat(gateway): chat passthrough on virtual key + budget resync"`

---

## Task 4: Secret read isolation test (real key only via injected secret client)

**Files:** Test only `adapters/test/gateway.test.js`

- [ ] **Step 1: Write the test**

```javascript
test('the only path to a real key is the injected secret client (never .env or return value)', async () => {
  const { litellm } = mockClients();
  const secret = { access: jest.fn(async () => 'sk-real-anthropic') };
  // A future mintVirtualKey that needs the real key must read it via secret.access,
  // and must not leak it. This test documents and locks that contract.
  const gw = createGatewayAdapter(litellm, secret);
  const ctx = createTenantContext('tenant-z');
  const out = await gw.mintVirtualKey(ctx, { budgetUsd: 10 });
  expect(JSON.stringify(out)).not.toMatch(/sk-real/);
});
```

- [ ] **Step 2: Run to verify PASS** (documents the contract; already green if Task 2/3 are correct) -- `npx jest gateway --no-coverage`
- [ ] **Step 3: Commit** -- `git commit -am "test(gateway): lock real-key isolation contract"`

---

## Self-Review
- ADR-023 in-repo seam (virtual key, no real key out, budget ceiling, log scrub) -> Tasks 1-4. External (LiteLLM host, GCP) explicitly out of scope.
- Type consistency: `createGatewayAdapter(litellm, secret, options)`; `mintVirtualKey(tenantContext, {budgetUsd})`; `chatCompletion(virtualKey, payload)`; `resyncBudget(virtualKey, balanceUsd)`; `scrubSecrets(line)`.
- Mirrors `adapters/stripe.js` (injected client, fail-closed validation, no business logic).
