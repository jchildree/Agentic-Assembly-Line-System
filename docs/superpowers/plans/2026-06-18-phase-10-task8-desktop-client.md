# Phase 10 Task 8 -- Desktop Client Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Parent plan:** `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md` (Task 8, Q9/Q12).

**Goal:** Make the Electron desktop app an authenticated pro client: a Claude-Code-style agent UX whose model endpoint is the operator gateway (OpenAI-compatible), authed by a JWT held in the OS keychain. The machine holds NO provider key and NO virtual key -- all provider calls happen server-side.

**Architecture:** The repo's `app/` is already Electron + Vite + React (Ourobores). The testable seams are: a keychain wrapper over an INJECTED keytar-shaped client (refresh token in the OS keychain, main process only), and an OpenAI-compatible gateway client over an INJECTED fetch (attaches the short-lived JWT bearer, asserts no provider key). The renderer never sees the refresh token; it receives only a short-lived JWT over a narrow IPC contract.

**Tech Stack:** Electron 31, React 18, Jest. Real keychain (keytar) and real OAuth browser-redirect are external/app-composition; the seams are tested with mocks.

---

## Scope
In scope (in-repo, TDD): `app/electron/keychain.js` (injected keytar), `app/src/api/gatewayClient.js` (injected fetch, OpenAI-compatible, JWT-only).

OUT of scope (app composition / external): real `keytar` native module + OS keychain; OAuth browser-redirect flow + refresh; Electron packaging/signing; the running gateway. The IPC contract is specified here and its token-shaping helper is unit-tested, but the live `ipcMain`/`ipcRenderer` registration is wired at app composition.

## Key Design Decisions
1. **Refresh token never leaves the main process.** `keychain.js` (main) stores/reads the refresh token via injected keytar; the renderer only ever receives a short-lived JWT via IPC. This is the core custody rule (Q10/Q12).
2. **Gateway client holds JWT only.** `createGatewayClient({ fetch, gatewayUrl, getToken })` attaches `Authorization: Bearer <jwt>`; it has no field for a provider key or virtual key. A test asserts no `sk-` ever appears in a request.
3. **OpenAI-compatible shape.** The client calls `POST {gatewayUrl}/v1/chat/completions` so the gateway is a drop-in OpenAI endpoint (Q12).
4. **Injected clients, no native deps in-repo.** Tests pass a mock keytar and mock fetch; `keytar` is not added to `app/package.json` in this task (it is an app-composition concern with native build implications).

## File Structure
- Create: `app/electron/keychain.js`, `app/src/api/gatewayClient.js`
- Test: `app/electron/keychain.test.js`, `app/src/api/gatewayClient.test.js`

## Test command
Match the app's existing jest invocation (see `app/src/loaderRegistry.test.js`); e.g. `npx jest app/electron app/src/api/gatewayClient --no-coverage`.

---

## Task 1: Keychain wrapper (refresh token, main process)

**Files:** Create `app/electron/keychain.js`; Test `app/electron/keychain.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { createKeychain } = require('./keychain');

function mockKeytar() {
  const store = new Map();
  return {
    store,
    setPassword: jest.fn(async (svc, acct, val) => { store.set(svc + ':' + acct, val); }),
    getPassword: jest.fn(async (svc, acct) => store.has(svc + ':' + acct) ? store.get(svc + ':' + acct) : null),
    deletePassword: jest.fn(async (svc, acct) => store.delete(svc + ':' + acct)),
  };
}

test('stores, reads, and clears a refresh token', async () => {
  const keytar = mockKeytar();
  const kc = createKeychain(keytar, { service: 'ourobores' });
  await kc.storeRefreshToken('tenant-a', 'rt-123');
  expect(await kc.getRefreshToken('tenant-a')).toBe('rt-123');
  await kc.clearRefreshToken('tenant-a');
  expect(await kc.getRefreshToken('tenant-a')).toBe(null);
});

test('createKeychain requires an injected keytar-shaped client', () => {
  expect(() => createKeychain(null)).toThrow(/keytar/i);
});
```

- [ ] **Step 2: Run to verify FAIL**

- [ ] **Step 3: Implement**

```javascript
'use strict';

// Q10/Q12 OS-keychain custody for the OAuth REFRESH token. Main process only.
// Wraps an injected keytar-shaped client (tests pass a mock); the real keytar
// native module is wired at app composition. The renderer never calls this --
// it receives only a short-lived JWT over IPC.

function createKeychain(keytar, options = {}) {
  if (!keytar || typeof keytar.setPassword !== 'function') {
    throw new Error('keytar-shaped client is required (setPassword/getPassword/deletePassword)');
  }
  const service = options.service || 'ourobores';

  return {
    storeRefreshToken: (account, token) => keytar.setPassword(service, account, token),
    getRefreshToken: (account) => keytar.getPassword(service, account),
    clearRefreshToken: (account) => keytar.deletePassword(service, account),
  };
}

module.exports = { createKeychain };
```

- [ ] **Step 4: Run to verify PASS**
- [ ] **Step 5: Commit** -- `git add app/electron/keychain.js app/electron/keychain.test.js && git commit -m "feat(desktop): OS-keychain refresh-token wrapper over injected keytar"`

---

## Task 2: OpenAI-compatible gateway client (JWT only, no key)

**Files:** Create `app/src/api/gatewayClient.js`; Test `app/src/api/gatewayClient.test.js`

- [ ] **Step 1: Write the failing test**

```javascript
const { createGatewayClient } = require('./gatewayClient');

function mockFetch(body, status = 200) {
  const calls = [];
  const fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: status < 400, status, json: async () => body }; };
  fetch.calls = calls;
  return fetch;
}

test('calls the OpenAI-compatible endpoint with a JWT bearer and no provider key', async () => {
  const fetch = mockFetch({ id: 'cmpl-1' });
  const client = createGatewayClient({ fetch, gatewayUrl: 'https://gw.test', getToken: () => 'jwt-xyz' });
  const out = await client.chat({ model: 'gpt-x', messages: [{ role: 'user', content: 'hi' }] });
  expect(out.id).toBe('cmpl-1');
  const { url, opts } = fetch.calls[0];
  expect(url).toBe('https://gw.test/v1/chat/completions');
  expect(opts.headers.Authorization).toBe('Bearer jwt-xyz');
  expect(JSON.stringify(opts)).not.toMatch(/sk-/); // never a provider key
});

test('throws on a non-ok gateway response (fail closed)', async () => {
  const fetch = mockFetch({ error: 'budget' }, 402);
  const client = createGatewayClient({ fetch, gatewayUrl: 'https://gw.test', getToken: () => 'jwt-xyz' });
  await expect(client.chat({ model: 'gpt-x', messages: [] })).rejects.toThrow();
});
```

- [ ] **Step 2: Run to verify FAIL**

- [ ] **Step 3: Implement**

```javascript
'use strict';

// Q12 desktop model client. OpenAI-compatible; endpoint is the operator gateway.
// Holds the short-lived JWT only (injected getToken) -- NO provider key, NO
// virtual key. All provider calls happen server-side behind the gateway.

function createGatewayClient({ fetch, gatewayUrl, getToken } = {}) {
  if (typeof fetch !== 'function') throw new Error('fetch is required (injected)');
  if (typeof gatewayUrl !== 'string' || !gatewayUrl) throw new Error('gatewayUrl is required');
  if (typeof getToken !== 'function') throw new Error('getToken is required');

  async function chat(payload) {
    const res = await fetch(gatewayUrl + '/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + getToken(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('gateway chat failed: ' + res.status);
    return res.json();
  }

  return { chat };
}

module.exports = { createGatewayClient };
```

- [ ] **Step 4: Run to verify PASS**
- [ ] **Step 5: Commit** -- `git add app/src/api/gatewayClient.js app/src/api/gatewayClient.test.js && git commit -m "feat(desktop): OpenAI-compatible gateway client, JWT-only, no local key"`

---

## Task 3: IPC token contract (specified; helper unit-tested)

**Files:** Create `app/electron/tokenIpc.js`; Test `app/electron/tokenIpc.test.js`

The renderer must receive ONLY a short-lived JWT, never the refresh token. This task ships the pure shaping helper and documents the IPC channel names; the live `ipcMain.handle` / `ipcRenderer.invoke` registration is wired at app composition.

- [ ] **Step 1: Write the failing test**

```javascript
const { shapeRendererToken } = require('./tokenIpc');

test('shapeRendererToken exposes the JWT and its expiry, NEVER the refresh token', () => {
  const out = shapeRendererToken({ jwt: 'jwt-abc', expiresAt: 1234, refreshToken: 'rt-secret' });
  expect(out).toEqual({ jwt: 'jwt-abc', expiresAt: 1234 });
  expect(JSON.stringify(out)).not.toMatch(/rt-secret/);
});
```

- [ ] **Step 2: Run to verify FAIL**

- [ ] **Step 3: Implement**

```javascript
'use strict';

// Q12 IPC token contract. The main process owns the refresh token (keychain.js);
// the renderer receives ONLY a short-lived JWT + its expiry over this channel.
// Channel name: 'auth:getToken' (ipcMain.handle in main, ipcRenderer.invoke in
// renderer) -- registered at app composition.

const CHANNEL = 'auth:getToken';

// Strip everything except the JWT and its expiry before sending to the renderer.
function shapeRendererToken({ jwt, expiresAt } = {}) {
  return { jwt, expiresAt };
}

module.exports = { shapeRendererToken, CHANNEL };
```

- [ ] **Step 4: Run to verify PASS**
- [ ] **Step 5: Commit** -- `git add app/electron/tokenIpc.js app/electron/tokenIpc.test.js && git commit -m "feat(desktop): IPC token contract -- renderer gets JWT only, never refresh token"`

---

## Self-Review
- Q12 custody: refresh token in keychain main-only (Task 1), JWT-only gateway client with no key (Task 2), renderer never sees the refresh token (Task 3). OAuth redirect, real keytar, packaging external.
- C10-08 (desktop Claude-Code UX, JWT-only auth, no local key): the gateway client + IPC contract enforce the no-key invariant structurally; tests assert no `sk-` and no refresh token reach the wrong layer.
- Type consistency: `createKeychain(keytar,{service})` -> storeRefreshToken/getRefreshToken/clearRefreshToken; `createGatewayClient({fetch,gatewayUrl,getToken})` -> chat; `shapeRendererToken({jwt,expiresAt})`.
- All seams mirror `adapters/stripe.js` (injected client, fail-closed validation, no business logic) so no native dep or live Electron context is needed for the unit tests.
