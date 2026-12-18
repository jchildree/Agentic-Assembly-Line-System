# s5 Web Client Implementation Plan

> OVERRIDE (wave 5, owner): the web client is served by the canonical server under `/web` on https://api.greensidegaming.org (same origin as the API, so apiBase defaults to '' / same origin; /web/config.js supplies auth0Domain, auth0ClientId, auth0Audience). The marketing site at greensidegaming.org just links to it. P1 already added minimal `web/topup-success.html` and `web/topup-cancel.html` and routes `/topup/success|cancel`: overwrite their content with real pages (same filenames); top-up uses POST /wallet/topup { amountUsd, idempotencyKey } and redirects to the returned `url` (response also has `checkoutUrl`). Sending a stable idempotencyKey per click-attempt is required (16-64 chars). The wallet API returns balanceUsd as a number; getRun for an unknown id returns 200 with found:false. Margin/pricing display must not hardcode 1.15; read from the API if exposed, else omit. The Vite config builds the Electron app: do not use it for web; build:web is a static check.

> For agentic workers: execute task-by-task with TDD. Steps use checkbox (`- [ ]`) syntax. ASCII only in every file you write (a pre-commit hook blocks non-ASCII). Work on a feature branch, never main.

**Goal:** Turn the 509-line prototype in `web/` into a launch-ready browser client for greensidegaming.org: Auth0 PKCE login against `POST /auth/callback` and `POST /auth/refresh`, safe token handling, wallet balance, Stripe Checkout top-up with real `/topup/success` and `/topup/cancel` pages, runs list/detail/resume against the tenant-scoped API, and clear 401 / 402 / low-balance / rate-limit error states.

**Architecture:** Plain static HTML plus small UMD JavaScript modules (no framework, no bundler). Logic lives in three pure, dependency-injected modules (`web/lib/format.js`, `web/lib/auth.js`, `web/lib/api.js`) that run unchanged in the browser and in Jest (node env), so all auth/API behavior is unit tested. Page scripts (`web/*.js`) are thin DOM glue using `textContent` only (no `innerHTML` with API data; the prototype's `innerHTML` table was an XSS hole). Every page is CSP-clean: no inline scripts, `script-src 'self'`.

**Tech stack:** Vanilla JS (ES2017, async/await), Jest 29 (existing), Node 20+. No new npm dependencies.

---

## Decisions made by this plan (binding for executors)

1. **No Vite for the web client.** `vite.web.config.js` currently points at `root: 'app'` (the Electron React app) and writes to `server/public`; it is wrong for `web/`, and `web/` is plain static files. `npm run build:web` becomes `node scripts/check-web.js` (a static lint/verify step); `vite.web.config.js` is deleted. The canonical server serves `web/` directly.
2. **Token storage:** one JSON blob under localStorage key `aal_tokens` = `{accessToken, refreshToken, expiresAt}`. PKCE verifier/state live in sessionStorage only. Rationale: the access token is short lived; XSS exposure is reduced by CSP + no innerHTML, not by storage choice. Logout clears it and calls Auth0 `/v2/logout`.
3. **All asset and link URLs in pages are absolute (`/web/...`)** because `/topup/success` and `/topup/cancel` are served from outside `/web/` and relative URLs would break there.
4. **Money display:** client reads `balanceUsd` (number) and falls back to `balanceMicros / 1e6` so it survives plan s3's micro-dollar migration.
5. **Top-up bounds enforced client side to match the server:** minimum $10 (server rejects below), maximum $500 (UX guard; server s2 is authoritative).

## Seam contracts

### Inputs this plan REQUIRES from other plans (verify in Task 0)

| From | Contract |
|------|----------|
| s1 (server consolidation) | `orchestrator/server.js` serves the `web/` dir under `/web/*` with correct MIME types and a traversal guard; serves `GET /web/config.js` as `window.AAL_CONFIG = {auth0Domain, auth0ClientId, auth0Audience, apiBase};`; serves `POST /auth/callback` (body `{code, codeVerifier}` -> `{accessToken, refreshToken, expiresAt}` with `expiresAt` in epoch ms) and `POST /auth/refresh` (body `{refreshToken}` -> same shape, `refreshToken` optional); `POST /runs` -> `{runId}`; `POST /runs/:id/resume`; `GET /runs` -> array or `{runs:[{runId,state,totalUsd}]}`; `GET /runs/:id` -> snapshot object with at least `state`. |
| s1 / s2 | Static handler maps `/topup/success` -> `web/topup-success.html` and `/topup/cancel` -> `web/topup-cancel.html` (Task 7 verifies; adds the alias if missing). The Stripe `success_url`/`cancel_url` are built from `APP_BASE_URL` and already use those two paths. |
| s2 (security) | `GET /wallet`, `/runs*` are tenant scoped. Invalid or expired refresh token returns HTTP 401 (not 502) from `/auth/refresh`. Insufficient funds on `POST /runs` and `POST /runs/:id/resume` returns HTTP 402 with `{error}`. Rate limiting returns 429. Error bodies are `{error: "<generic string>"}`. CORS allow-list includes the production origin when `apiBase` is cross-origin. |
| s3 (billing) | `GET /wallet` returns `{balanceUsd}` or `{balanceMicros}`, optionally `avgRunCostUsd` (used for "about N runs left"). `/wallet/topup` returns `{ok:true, checkoutUrl}`. Credit is posted by the Stripe webhook, asynchronously (so the success page polls). |
| s4 (deploy) | `APP_BASE_URL`, `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_AUDIENCE` set in the environment so `/web/config.js` is populated. |
| Owner (manual, Auth0 dashboard) | Application type "Single Page Application". Allowed Callback URLs: `https://greensidegaming.org/web/callback.html` (plus `http://localhost:3000/web/callback.html` for dev). Allowed Logout URLs: `https://greensidegaming.org/web/index.html`. Allowed Web Origins: `https://greensidegaming.org`. API audience matches `AUTH0_AUDIENCE`. Refresh token rotation enabled. |

### Outputs this plan PROVIDES

- Files under `web/` listed below (the browser client).
- `npm run build:web` (static verification) and `npm run check:web`.
- `scripts/check-web.js` exporting `checkWeb(dir) -> string[]` (problems), reused by Jest.
- Client-side API wrapper `window.AAL.api` with `getWallet, topup, listRuns, getRun, startRun, resumeRun`; error class `ApiError` with `.status` and `.kind` in `{auth, funds, forbidden, notfound, conflict, rate, server, network, client}`.

## Files touched (exact)

Create:
- `web/lib/format.js`
- `web/lib/auth.js`
- `web/lib/api.js`
- `web/app.js` (REPLACED, full rewrite)
- `web/callback.js`
- `web/signup.js`
- `web/dashboard.js`
- `web/run.html`
- `web/run.js`
- `web/topup-success.html`
- `web/topup-success.js`
- `web/topup-cancel.html`
- `scripts/check-web.js`
- `orchestrator/test/web-format.test.js`
- `orchestrator/test/web-auth.test.js`
- `orchestrator/test/web-api.test.js`
- `orchestrator/test/web-check.test.js`
- `orchestrator/test/web-serving.test.js`

Modify:
- `web/index.html` (CSP meta, absolute links)
- `web/signup.html`
- `web/callback.html`
- `web/dashboard.html`
- `web/style.css` (append status and alert classes)
- `package.json` (scripts `build:web`, `check:web`)

Delete:
- `vite.web.config.js`

Possibly modify (only if Task 7 finds the alias missing): the static handler in `orchestrator/server.js`.

---

## Task 0: Preflight (verify seams, no code)

- [ ] **Step 1: Branch and baseline**

```bash
git checkout -b feat/s5-web-client
npm test 2>&1 | tail -15
```
Expected: suite passes (note the pass count; it is the baseline).

- [ ] **Step 2: Verify s1 landed the pieces this plan depends on**

```bash
grep -n "web/config.js\|/auth/callback\|/auth/refresh\|'/web'\|/topup" orchestrator/server.js
ls server/index.js 2>&1
```
Expected: matches for each route in `orchestrator/server.js`; `server/index.js` gone ("No such file"). If any is missing, STOP and report the missing seam to the owner; do not re-implement server work in this plan.

- [ ] **Step 3: Read the real `/runs` and `/wallet` response shapes**

```bash
grep -n "getWallet\|listRuns\|startRun\|resumeRun\|402\|429" orchestrator/api-router.js | head -30
```
Expected: shapes match the seam table. Record any difference in a one-line note in the commit message of Task 7.

---

## Task 1: `web/lib/format.js` (pure helpers)

**Files:** Create `web/lib/format.js`, `orchestrator/test/web-format.test.js`

- [ ] **Step 1: Write the failing test**

```js
// orchestrator/test/web-format.test.js
const fmt = require('../../web/lib/format');

test('escapeHtml escapes the five dangerous characters and nullish', () => {
  expect(fmt.escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  expect(fmt.escapeHtml(null)).toBe('');
});

test('formatUsd', () => {
  expect(fmt.formatUsd(3)).toBe('$3.00');
  expect(fmt.formatUsd(0.0123, 3)).toBe('$0.012');
  expect(fmt.formatUsd(undefined)).toBe('--');
  expect(fmt.formatUsd(NaN)).toBe('--');
});

test('walletUsd prefers balanceUsd then balanceMicros', () => {
  expect(fmt.walletUsd({ balanceUsd: 12.5 })).toBe(12.5);
  expect(fmt.walletUsd({ balanceMicros: 2500000 })).toBe(2.5);
  expect(fmt.walletUsd({})).toBeNull();
  expect(fmt.walletUsd(null)).toBeNull();
});

test('runsRemaining uses avgRunCostUsd', () => {
  expect(fmt.runsRemaining({ balanceUsd: 10, avgRunCostUsd: 4 })).toBe(2);
  expect(fmt.runsRemaining({ balanceUsd: 10 })).toBeNull();
  expect(fmt.runsRemaining({ balanceUsd: 10, avgRunCostUsd: 0 })).toBeNull();
});

test('isLowBalance', () => {
  expect(fmt.isLowBalance(0.5)).toBe(true);
  expect(fmt.isLowBalance(1)).toBe(false);
  expect(fmt.isLowBalance(null)).toBe(false);
});

test('parseTopupAmount', () => {
  expect(fmt.parseTopupAmount('25')).toEqual({ ok: true, amount: 25 });
  expect(fmt.parseTopupAmount('10.005')).toEqual({ ok: true, amount: 10.01 });
  expect(fmt.parseTopupAmount('9.99').ok).toBe(false);
  expect(fmt.parseTopupAmount('9.99').error).toMatch(/Minimum top-up is \$10/);
  expect(fmt.parseTopupAmount('501').error).toMatch(/Maximum/);
  expect(fmt.parseTopupAmount('abc').error).toMatch(/valid amount/);
});

test('parseRunInput validates slug and cap', () => {
  expect(fmt.parseRunInput('my-feature-1', '2.5')).toEqual({ ok: true, slug: 'my-feature-1', capUsd: 2.5 });
  expect(fmt.parseRunInput('', '2').ok).toBe(false);
  expect(fmt.parseRunInput('bad slug!', '2').ok).toBe(false);
  expect(fmt.parseRunInput('ok', '0.05').error).toMatch(/at least \$0.10/);
});

test('state helpers', () => {
  expect(fmt.isRunning('BUILD_RUNNING')).toBe(true);
  expect(fmt.isRunning('PHASE_COMPLETE')).toBe(false);
  expect(fmt.isResumable('ABORTED')).toBe(true);
  expect(fmt.isResumable('BUILD_RUNNING')).toBe(false);
  expect(fmt.stateClass('QA_RUNNING')).toBe('status-QA_RUNNING');
  expect(fmt.stateClass('<x>')).toBe('status-unknown');
  expect(fmt.stateClass(undefined)).toBe('status-unknown');
  expect(fmt.validRunId('run-2026_01.a')).toBe(true);
  expect(fmt.validRunId('../etc')).toBe(false);
});

test('safeCheckoutUrl only allows https stripe.com hosts', () => {
  expect(fmt.safeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_test_1')).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
  expect(fmt.safeCheckoutUrl('http://checkout.stripe.com/x')).toBeNull();
  expect(fmt.safeCheckoutUrl('https://evil.example.com/x')).toBeNull();
  expect(fmt.safeCheckoutUrl('https://stripe.com.evil.com/x')).toBeNull();
  expect(fmt.safeCheckoutUrl('javascript:alert(1)')).toBeNull();
  expect(fmt.safeCheckoutUrl(undefined)).toBeNull();
});
```

- [ ] **Step 2: Run, confirm failure**

Run: `npx jest orchestrator/test/web-format.test.js`
Expected: FAIL, `Cannot find module '../../web/lib/format'`.

- [ ] **Step 3: Implement**

```js
// web/lib/format.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AALFormat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var LOW_BALANCE_USD = 1;
  var MIN_TOPUP_USD = 10;
  var MAX_TOPUP_USD = 500;
  var MIN_CAP_USD = 0.1;
  var RUNNING = ['INPUT_RUNNING', 'BUILD_RUNNING', 'QA_RUNNING', 'UAT_RUNNING'];
  var RESUMABLE = ['ABORTED', 'INPUT_COMPLETE', 'BUILD_COMPLETE', 'QA_COMPLETE', 'UAT_PACKAGED'];
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  function formatUsd(n, digits) {
    if (typeof n !== 'number' || !isFinite(n)) return '--';
    return '$' + n.toFixed(digits == null ? 2 : digits);
  }

  function walletUsd(w) {
    if (!w || typeof w !== 'object') return null;
    if (typeof w.balanceUsd === 'number') return w.balanceUsd;
    if (typeof w.balanceMicros === 'number') return w.balanceMicros / 1e6;
    return null;
  }

  function runsRemaining(w) {
    var usd = walletUsd(w);
    if (usd == null || !w.avgRunCostUsd || w.avgRunCostUsd <= 0) return null;
    return Math.floor(usd / w.avgRunCostUsd);
  }

  function isLowBalance(usd) {
    return typeof usd === 'number' && usd < LOW_BALANCE_USD;
  }

  function parseTopupAmount(raw) {
    var s = String(raw == null ? '' : raw).trim();
    var n = Number(s);
    if (s === '' || !isFinite(n)) return { ok: false, error: 'Enter a valid amount.' };
    if (n < MIN_TOPUP_USD) return { ok: false, error: 'Minimum top-up is $' + MIN_TOPUP_USD + '.' };
    if (n > MAX_TOPUP_USD) return { ok: false, error: 'Maximum top-up is $' + MAX_TOPUP_USD + '.' };
    return { ok: true, amount: Math.round(n * 100) / 100 };
  }

  function parseRunInput(slug, cap) {
    var s = String(slug || '').trim();
    if (!s) return { ok: false, error: 'Project slug is required.' };
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(s)) {
      return { ok: false, error: 'Slug may only contain letters, digits, - and _ (max 64).' };
    }
    var c = Number(cap);
    if (!isFinite(c) || c < MIN_CAP_USD) return { ok: false, error: 'Cap must be at least $0.10.' };
    return { ok: true, slug: s, capUsd: Math.round(c * 100) / 100 };
  }

  function isRunning(state) { return RUNNING.indexOf(state) !== -1; }
  function isResumable(state) { return RESUMABLE.indexOf(state) !== -1; }
  function stateClass(state) {
    return 'status-' + (/^[A-Z_]+$/.test(state || '') ? state : 'unknown');
  }
  function validRunId(id) { return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(String(id || '')); }

  function safeCheckoutUrl(u) {
    try {
      var url = new URL(u);
      var host = url.hostname;
      if (url.protocol !== 'https:') return null;
      if (host !== 'stripe.com' && !/\.stripe\.com$/.test(host)) return null;
      return url.toString();
    } catch (e) { return null; }
  }

  return {
    LOW_BALANCE_USD: LOW_BALANCE_USD, MIN_TOPUP_USD: MIN_TOPUP_USD, MAX_TOPUP_USD: MAX_TOPUP_USD,
    escapeHtml: escapeHtml, formatUsd: formatUsd, walletUsd: walletUsd, runsRemaining: runsRemaining,
    isLowBalance: isLowBalance, parseTopupAmount: parseTopupAmount, parseRunInput: parseRunInput,
    isRunning: isRunning, isResumable: isResumable, stateClass: stateClass, validRunId: validRunId,
    safeCheckoutUrl: safeCheckoutUrl,
  };
});
```

- [ ] **Step 4: Run, confirm pass**

Run: `npx jest orchestrator/test/web-format.test.js`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add web/lib/format.js orchestrator/test/web-format.test.js
git commit -m "feat(web): pure format and validation helpers with tests" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 2: `web/lib/auth.js` (PKCE, token store, single-flight refresh)

**Files:** Create `web/lib/auth.js`, `orchestrator/test/web-auth.test.js`

- [ ] **Step 1: Write the failing test**

```js
// orchestrator/test/web-auth.test.js
const { webcrypto } = require('crypto');
const { createAuth, AuthError } = require('../../web/lib/auth');

function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function build(over) {
  const storage = memStore();
  const session = memStore();
  const loc = { origin: 'https://greensidegaming.org', href: '' };
  let t = 1000000;
  const deps = Object.assign({
    config: { auth0Domain: 'tenant.auth0.com', auth0ClientId: 'cid', auth0Audience: 'https://api.aal', apiBase: '' },
    storage, session, location: loc, crypto: webcrypto,
    fetchFn: jest.fn(),
    now: () => t,
  }, over || {});
  return { auth: createAuth(deps), storage, session, loc, deps, tick: (ms) => { t += ms; } };
}

test('startLogin stores verifier+state and redirects with S256 challenge', async () => {
  const { auth, session, loc } = build();
  await auth.startLogin();
  const verifier = session.getItem('pkce_verifier');
  const state = session.getItem('pkce_state');
  expect(verifier.length).toBeGreaterThanOrEqual(43);
  const url = new URL(loc.href);
  expect(url.origin).toBe('https://tenant.auth0.com');
  expect(url.pathname).toBe('/authorize');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('state')).toBe(state);
  expect(url.searchParams.get('client_id')).toBe('cid');
  expect(url.searchParams.get('audience')).toBe('https://api.aal');
  expect(url.searchParams.get('redirect_uri')).toBe('https://greensidegaming.org/web/callback.html');
  expect(url.searchParams.get('scope')).toMatch(/offline_access/);
  const expected = require('crypto').createHash('sha256').update(verifier).digest('base64url');
  expect(url.searchParams.get('code_challenge')).toBe(expected);
});

test('startLogin throws when Auth0 is not configured', async () => {
  const { auth } = build({ config: { auth0Domain: '', auth0ClientId: '' } });
  await expect(auth.startLogin()).rejects.toThrow(/not configured/);
});

test('handleCallback exchanges code, saves tokens, clears pkce', async () => {
  const { auth, session, deps } = build();
  session.setItem('pkce_state', 'S1');
  session.setItem('pkce_verifier', 'V1');
  deps.fetchFn.mockResolvedValue(jsonRes(200, { accessToken: 'AT', refreshToken: 'RT', expiresAt: 2000000 }));
  await auth.handleCallback('?code=abc&state=S1');
  const [url, opts] = deps.fetchFn.mock.calls[0];
  expect(url).toBe('/auth/callback');
  expect(JSON.parse(opts.body)).toEqual({ code: 'abc', codeVerifier: 'V1' });
  expect(session.getItem('pkce_verifier')).toBeNull();
  expect(auth.getAccessToken()).toBe('AT');
});

test('handleCallback rejects state mismatch, auth0 error, and missing verifier without fetching', async () => {
  const { auth, session, deps } = build();
  session.setItem('pkce_state', 'S1');
  session.setItem('pkce_verifier', 'V1');
  await expect(auth.handleCallback('?code=abc&state=OTHER')).rejects.toThrow(/state mismatch/);
  await expect(auth.handleCallback('?error=access_denied&error_description=Nope')).rejects.toThrow(/Nope/);
  session.removeItem('pkce_verifier');
  await expect(auth.handleCallback('?code=abc&state=S1')).rejects.toThrow(/state mismatch/);
  expect(deps.fetchFn).not.toHaveBeenCalled();
});

test('handleCallback surfaces exchange failure', async () => {
  const { auth, session, deps } = build();
  session.setItem('pkce_state', 'S1');
  session.setItem('pkce_verifier', 'V1');
  deps.fetchFn.mockResolvedValue(jsonRes(502, { error: 'x' }));
  await expect(auth.handleCallback('?code=abc&state=S1')).rejects.toThrow(/Token exchange failed \(502\)/);
  expect(auth.getAccessToken()).toBeNull();
});

test('getAccessToken returns null within 60s of expiry and accepts seconds-based expiresAt', () => {
  const { auth, storage, tick } = build();
  auth.saveTokens({ accessToken: 'AT', refreshToken: 'RT', expiresAt: 1000000 + 120000 });
  expect(auth.getAccessToken()).toBe('AT');
  tick(61000);
  expect(auth.getAccessToken()).toBeNull();
  auth.saveTokens({ accessToken: 'B', expiresAt: 5000 });
  expect(JSON.parse(storage.getItem('aal_tokens')).expiresAt).toBe(5000000);
});

test('refresh posts refreshToken, keeps old refresh token if none returned, and is single-flight', async () => {
  const { auth, deps } = build();
  auth.saveTokens({ accessToken: 'old', refreshToken: 'RT', expiresAt: 1 });
  let resolve;
  deps.fetchFn.mockImplementation(() => new Promise((r) => { resolve = () => r(jsonRes(200, { accessToken: 'NEW', expiresAt: 9999999 })); }));
  const p1 = auth.refresh();
  const p2 = auth.refresh();
  resolve();
  await Promise.all([p1, p2]);
  expect(deps.fetchFn).toHaveBeenCalledTimes(1);
  expect(JSON.parse(deps.fetchFn.mock.calls[0][1].body)).toEqual({ refreshToken: 'RT' });
  expect(auth.getAccessToken()).toBe('NEW');
  expect(JSON.parse(deps.storage.getItem('aal_tokens')).refreshToken).toBe('RT');
});

test('refresh clears the session on 4xx but keeps it on 5xx (transient)', async () => {
  const a = build();
  a.auth.saveTokens({ accessToken: 'o', refreshToken: 'RT', expiresAt: 1 });
  a.deps.fetchFn.mockResolvedValue(jsonRes(401, { error: 'bad' }));
  await expect(a.auth.refresh()).rejects.toMatchObject({ name: 'AuthError', transient: false });
  expect(a.storage.getItem('aal_tokens')).toBeNull();

  const b = build();
  b.auth.saveTokens({ accessToken: 'o', refreshToken: 'RT', expiresAt: 1 });
  b.deps.fetchFn.mockResolvedValue(jsonRes(502, { error: 'bad' }));
  await expect(b.auth.refresh()).rejects.toMatchObject({ transient: true });
  expect(b.storage.getItem('aal_tokens')).not.toBeNull();
});

test('refresh without a refresh token fails non-transiently', async () => {
  const { auth } = build();
  auth.saveTokens({ accessToken: 'o', expiresAt: 1 });
  await expect(auth.refresh()).rejects.toMatchObject({ transient: false });
});

test('hasSession and logout', () => {
  const { auth, storage, loc } = build();
  expect(auth.hasSession()).toBe(false);
  auth.saveTokens({ accessToken: 'A', refreshToken: 'R', expiresAt: 9999999 });
  expect(auth.hasSession()).toBe(true);
  auth.logout();
  expect(storage.getItem('aal_tokens')).toBeNull();
  expect(loc.href).toMatch(/^https:\/\/tenant\.auth0\.com\/v2\/logout\?/);
  expect(loc.href).toContain(encodeURIComponent('https://greensidegaming.org/web/index.html'));
});

test('saveTokens rejects a malformed response', () => {
  const { auth } = build();
  expect(() => auth.saveTokens({})).toThrow(AuthError);
});
```

- [ ] **Step 2: Run, confirm failure**

Run: `npx jest orchestrator/test/web-auth.test.js`
Expected: FAIL, `Cannot find module '../../web/lib/auth'`.

- [ ] **Step 3: Implement**

```js
// web/lib/auth.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AALAuth = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var TOKEN_KEY = 'aal_tokens';
  var SKEW_MS = 60000;

  function AuthError(message, transient) {
    this.name = 'AuthError';
    this.message = message;
    this.transient = !!transient;
    if (Error.captureStackTrace) Error.captureStackTrace(this, AuthError);
  }
  AuthError.prototype = Object.create(Error.prototype);
  AuthError.prototype.constructor = AuthError;

  function b64url(bytes) {
    return btoa(String.fromCharCode.apply(null, Array.prototype.slice.call(bytes)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function createAuth(deps) {
    var config = deps.config || {};
    var storage = deps.storage;
    var session = deps.session;
    var fetchFn = deps.fetchFn;
    var loc = deps.location;
    var cryptoObj = deps.crypto;
    var now = deps.now || Date.now;
    var apiBase = config.apiBase || '';
    var inflight = null;

    function randomString(n) {
      var bytes = new Uint8Array(n);
      cryptoObj.getRandomValues(bytes);
      return b64url(bytes);
    }

    async function challengeFor(verifier) {
      var digest = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      return b64url(new Uint8Array(digest));
    }

    function normalizeExpiry(v) {
      var n = Number(v);
      if (!isFinite(n) || n <= 0) return 0;
      return n < 1e11 ? n * 1000 : n;
    }

    function readTokens() {
      var raw = storage.getItem(TOKEN_KEY);
      if (!raw) return null;
      try {
        var t = JSON.parse(raw);
        return t && typeof t.accessToken === 'string' ? t : null;
      } catch (e) { return null; }
    }

    function saveTokens(t) {
      if (!t || typeof t.accessToken !== 'string' || !t.accessToken) {
        throw new AuthError('Sign-in response was malformed.');
      }
      storage.setItem(TOKEN_KEY, JSON.stringify({
        accessToken: t.accessToken,
        refreshToken: t.refreshToken || '',
        expiresAt: normalizeExpiry(t.expiresAt),
      }));
    }

    function clearTokens() { storage.removeItem(TOKEN_KEY); }

    function getAccessToken() {
      var t = readTokens();
      if (!t) return null;
      if (now() > t.expiresAt - SKEW_MS) return null;
      return t.accessToken;
    }

    function hasSession() {
      var t = readTokens();
      return !!(t && (t.refreshToken || now() <= t.expiresAt - SKEW_MS));
    }

    async function startLogin() {
      if (!config.auth0Domain || !config.auth0ClientId) {
        throw new AuthError('Sign-in is not configured on this server.');
      }
      var verifier = randomString(64);
      var challenge = await challengeFor(verifier);
      var state = randomString(16);
      session.setItem('pkce_verifier', verifier);
      session.setItem('pkce_state', state);
      var params = new URLSearchParams({
        response_type: 'code',
        client_id: config.auth0ClientId,
        redirect_uri: loc.origin + '/web/callback.html',
        scope: 'openid profile email offline_access',
        audience: config.auth0Audience || '',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state: state,
      });
      loc.href = 'https://' + config.auth0Domain + '/authorize?' + params.toString();
    }

    async function handleCallback(search) {
      var p = new URLSearchParams(search || '');
      if (p.get('error')) throw new AuthError(p.get('error_description') || p.get('error'));
      var code = p.get('code');
      var state = p.get('state');
      var savedState = session.getItem('pkce_state');
      var verifier = session.getItem('pkce_verifier');
      if (!code || !state || state !== savedState || !verifier) {
        throw new AuthError('Sign-in failed: state mismatch. Please try again.');
      }
      session.removeItem('pkce_state');
      session.removeItem('pkce_verifier');
      var res = await fetchFn(apiBase + '/auth/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code, codeVerifier: verifier }),
      });
      if (!res.ok) throw new AuthError('Token exchange failed (' + res.status + ')');
      saveTokens(await res.json());
    }

    function refresh() {
      if (inflight) return inflight;
      var t = readTokens();
      if (!t || !t.refreshToken) {
        clearTokens();
        return Promise.reject(new AuthError('Session expired. Please sign in again.', false));
      }
      inflight = (async function () {
        var res;
        try {
          res = await fetchFn(apiBase + '/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: t.refreshToken }),
          });
        } catch (e) {
          throw new AuthError('Could not reach the sign-in service.', true);
        }
        if (!res.ok) {
          if (res.status >= 500) throw new AuthError('Sign-in service unavailable (' + res.status + ').', true);
          clearTokens();
          throw new AuthError('Session expired. Please sign in again.', false);
        }
        var next = await res.json();
        saveTokens({
          accessToken: next.accessToken,
          refreshToken: next.refreshToken || t.refreshToken,
          expiresAt: next.expiresAt,
        });
      })().finally(function () { inflight = null; });
      return inflight;
    }

    function logout() {
      clearTokens();
      if (config.auth0Domain && config.auth0ClientId) {
        loc.href = 'https://' + config.auth0Domain + '/v2/logout?' + new URLSearchParams({
          client_id: config.auth0ClientId,
          returnTo: loc.origin + '/web/index.html',
        }).toString();
      } else {
        loc.href = '/web/index.html';
      }
    }

    return {
      startLogin: startLogin, handleCallback: handleCallback, refresh: refresh, logout: logout,
      getAccessToken: getAccessToken, hasSession: hasSession, saveTokens: saveTokens, clearTokens: clearTokens,
    };
  }

  return { createAuth: createAuth, AuthError: AuthError };
});
```

- [ ] **Step 4: Run, confirm pass**

Run: `npx jest orchestrator/test/web-auth.test.js`
Expected: PASS, 10 tests. (`URLSearchParams.toString()` encodes `:` and `/` in the logout URL, which matches the test's `encodeURIComponent`.)

- [ ] **Step 5: Commit**

```bash
git add web/lib/auth.js orchestrator/test/web-auth.test.js
git commit -m "feat(web): PKCE auth module with single-flight refresh" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 3: `web/lib/api.js` (typed errors, 401 retry, 402 mapping)

**Files:** Create `web/lib/api.js`, `orchestrator/test/web-api.test.js`

- [ ] **Step 1: Write the failing test**

```js
// orchestrator/test/web-api.test.js
const { createApi, ApiError } = require('../../web/lib/api');

function res(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
}
function build(opts) {
  opts = opts || {};
  let token = opts.token === undefined ? 'AT' : opts.token;
  const auth = {
    getAccessToken: jest.fn(() => token),
    refresh: opts.refresh || jest.fn(async () => { token = 'AT2'; }),
  };
  const fetchFn = jest.fn();
  const onAuthLost = jest.fn();
  const api = createApi({ auth, fetchFn, apiBase: '', onAuthLost });
  return { api, auth, fetchFn, onAuthLost };
}

test('sends bearer token and parses json', async () => {
  const { api, fetchFn } = build();
  fetchFn.mockResolvedValue(res(200, { balanceUsd: 5 }));
  expect(await api.getWallet()).toEqual({ balanceUsd: 5 });
  const [url, o] = fetchFn.mock.calls[0];
  expect(url).toBe('/wallet');
  expect(o.headers.Authorization).toBe('Bearer AT');
});

test('refreshes proactively when no valid token, then calls', async () => {
  const { api, fetchFn, auth } = build({ token: null });
  fetchFn.mockResolvedValue(res(200, {}));
  await api.getWallet();
  expect(auth.refresh).toHaveBeenCalledTimes(1);
  expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe('Bearer AT2');
});

test('401 triggers one refresh and one retry; second 401 calls onAuthLost', async () => {
  const { api, fetchFn, auth } = build();
  fetchFn.mockResolvedValueOnce(res(401, { error: 'x' })).mockResolvedValueOnce(res(200, { runs: [] }));
  await api.listRuns();
  expect(auth.refresh).toHaveBeenCalledTimes(1);
  expect(fetchFn).toHaveBeenCalledTimes(2);

  const b = build();
  b.fetchFn.mockResolvedValue(res(401, { error: 'x' }));
  await expect(b.api.getWallet()).rejects.toMatchObject({ status: 401, kind: 'auth' });
  expect(b.onAuthLost).toHaveBeenCalledTimes(1);
});

test('refresh failure that is not transient calls onAuthLost; transient does not', async () => {
  const lost = build({ token: null, refresh: jest.fn(async () => { const e = new Error('gone'); e.transient = false; throw e; }) });
  await expect(lost.api.getWallet()).rejects.toMatchObject({ kind: 'auth' });
  expect(lost.onAuthLost).toHaveBeenCalledTimes(1);

  const flaky = build({ token: null, refresh: jest.fn(async () => { const e = new Error('down'); e.transient = true; throw e; }) });
  await expect(flaky.api.getWallet()).rejects.toMatchObject({ kind: 'server' });
  expect(flaky.onAuthLost).not.toHaveBeenCalled();
});

test('status to kind mapping and user messages', async () => {
  const cases = [[402, 'funds'], [403, 'forbidden'], [404, 'notfound'], [409, 'conflict'], [429, 'rate'], [500, 'server'], [400, 'client']];
  for (const [status, kind] of cases) {
    const { api, fetchFn } = build();
    fetchFn.mockResolvedValue(res(status, { error: 'boom' }));
    const err = await api.getRun('r1').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe(kind);
    expect(typeof err.userMessage()).toBe('string');
  }
  const { api, fetchFn } = build();
  fetchFn.mockResolvedValue(res(402, { error: 'Insufficient balance' }));
  const e402 = await api.startRun('s', 2).catch((e) => e);
  expect(e402.userMessage()).toMatch(/add funds/i);
});

test('network failure becomes ApiError kind network', async () => {
  const { api, fetchFn } = build();
  fetchFn.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(api.getWallet()).rejects.toMatchObject({ kind: 'network', status: 0 });
});

test('method wrappers use the right path, verb and body', async () => {
  const { api, fetchFn } = build();
  fetchFn.mockResolvedValue(res(200, { ok: true, checkoutUrl: 'u', runId: 'r' }));
  await api.topup(25);
  expect(fetchFn.mock.calls[0][0]).toBe('/wallet/topup');
  expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({ amountUsd: 25 });
  await api.startRun('slug-1', 2.5);
  expect(fetchFn.mock.calls[1][0]).toBe('/runs');
  expect(fetchFn.mock.calls[1][1].method).toBe('POST');
  expect(JSON.parse(fetchFn.mock.calls[1][1].body)).toEqual({ slug: 'slug-1', capUsd: 2.5 });
  await api.resumeRun('r 1');
  expect(fetchFn.mock.calls[2][0]).toBe('/runs/r%201/resume');
  await api.getRun('r1');
  expect(fetchFn.mock.calls[3][0]).toBe('/runs/r1');
});

test('listRuns normalizes array and {runs} shapes', async () => {
  const a = build();
  a.fetchFn.mockResolvedValue(res(200, [{ runId: '1' }]));
  expect(await a.api.listRuns()).toEqual([{ runId: '1' }]);
  const b = build();
  b.fetchFn.mockResolvedValue(res(200, { runs: [{ runId: '2' }] }));
  expect(await b.api.listRuns()).toEqual([{ runId: '2' }]);
  const c = build();
  c.fetchFn.mockResolvedValue(res(200, {}));
  expect(await c.api.listRuns()).toEqual([]);
});
```

- [ ] **Step 2: Run, confirm failure**

Run: `npx jest orchestrator/test/web-api.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

```js
// web/lib/api.js
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AALApi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function kindOf(status) {
    if (status === 0) return 'network';
    if (status === 401) return 'auth';
    if (status === 402) return 'funds';
    if (status === 403) return 'forbidden';
    if (status === 404) return 'notfound';
    if (status === 409) return 'conflict';
    if (status === 429) return 'rate';
    if (status >= 500) return 'server';
    return 'client';
  }

  var MESSAGES = {
    auth: 'Your session has expired. Please sign in again.',
    funds: 'Insufficient balance. Add funds to continue.',
    forbidden: 'You do not have access to that.',
    notfound: 'Not found.',
    conflict: 'That action is not allowed in the current state.',
    rate: 'Too many requests. Wait a moment and try again.',
    server: 'The service had a problem. Try again shortly.',
    network: 'Network error. Check your connection and try again.',
    client: 'The request was rejected.',
  };

  function ApiError(status, message, body) {
    this.name = 'ApiError';
    this.status = status;
    this.message = message || '';
    this.body = body;
    this.kind = kindOf(status);
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;
  ApiError.prototype.userMessage = function () {
    if (this.kind === 'client' && this.message) return this.message;
    return MESSAGES[this.kind] || MESSAGES.client;
  };

  function createApi(deps) {
    var auth = deps.auth;
    var fetchFn = deps.fetchFn;
    var apiBase = deps.apiBase || '';
    var onAuthLost = deps.onAuthLost || function () {};

    async function refreshOrLose() {
      try {
        await auth.refresh();
      } catch (e) {
        if (e && e.transient) throw new ApiError(503, 'Sign-in service unavailable.');
        onAuthLost();
        throw new ApiError(401, 'Session expired.');
      }
      var token = auth.getAccessToken();
      if (!token) { onAuthLost(); throw new ApiError(401, 'Session expired.'); }
      return token;
    }

    async function send(path, opts, token) {
      var headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.body ? { 'Content-Type': 'application/json' } : {});
      try {
        return await fetchFn(apiBase + path, { method: opts.method || 'GET', headers: headers, body: opts.body });
      } catch (e) {
        throw new ApiError(0, 'Network error');
      }
    }

    async function request(path, opts) {
      opts = opts || {};
      var token = auth.getAccessToken() || (await refreshOrLose());
      var res = await send(path, opts, token);
      if (res.status === 401) {
        token = await refreshOrLose();
        res = await send(path, opts, token);
        if (res.status === 401) { onAuthLost(); throw new ApiError(401, 'Session expired.'); }
      }
      var text = '';
      try { text = await res.text(); } catch (e) { text = ''; }
      var body;
      try { body = text ? JSON.parse(text) : {}; } catch (e) { body = {}; }
      if (!res.ok) {
        throw new ApiError(res.status, body && typeof body.error === 'string' ? body.error : '', body);
      }
      return body;
    }

    function post(path, payload) {
      return request(path, { method: 'POST', body: JSON.stringify(payload || {}) });
    }

    return {
      request: request,
      getWallet: function () { return request('/wallet'); },
      topup: function (amountUsd) { return post('/wallet/topup', { amountUsd: amountUsd }); },
      listRuns: async function () {
        var data = await request('/runs');
        if (Array.isArray(data)) return data;
        return data && Array.isArray(data.runs) ? data.runs : [];
      },
      getRun: function (id) { return request('/runs/' + encodeURIComponent(id)); },
      startRun: function (slug, capUsd) { return post('/runs', { slug: slug, capUsd: capUsd }); },
      resumeRun: function (id) { return post('/runs/' + encodeURIComponent(id) + '/resume', {}); },
    };
  }

  return { createApi: createApi, ApiError: ApiError };
});
```

- [ ] **Step 4: Run, confirm pass**

Run: `npx jest orchestrator/test/web-api.test.js`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add web/lib/api.js orchestrator/test/web-api.test.js
git commit -m "feat(web): API client with typed errors and 401 refresh-retry" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 4: Page bootstrap, CSS, login and callback pages, static checker

**Files:** Replace `web/app.js`; create `web/callback.js`, `web/signup.js`, `scripts/check-web.js`, `orchestrator/test/web-check.test.js`; modify `web/callback.html`, `web/signup.html`, `web/index.html`, `web/style.css`, `package.json`.

- [ ] **Step 1: Write the failing checker test**

```js
// orchestrator/test/web-check.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkWeb } = require('../../scripts/check-web');

function tmpWeb(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webchk-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}
const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">';

test('flags inline scripts, missing csp, missing assets, and non-ascii', () => {
  const dir = tmpWeb({
    'a.html': '<html><head><script>alert(1)</script></head></html>',
    'b.html': '<html><head>' + CSP + '<script src="/web/missing.js"></script></head></html>',
    'c.html': '<html><head>' + CSP + '</head><body>caf\u00e9</body></html>',
  });
  const problems = checkWeb(dir).join('\n');
  expect(problems).toMatch(/a\.html: inline script/);
  expect(problems).toMatch(/a\.html: missing Content-Security-Policy/);
  expect(problems).toMatch(/b\.html: missing asset \/web\/missing\.js/);
  expect(problems).toMatch(/c\.html: non-ASCII/);
});

test('passes a clean page; /web/config.js is exempt', () => {
  const dir = tmpWeb({
    'ok.html': '<html><head>' + CSP + '<link rel="stylesheet" href="/web/style.css"><script src="/web/config.js"></script><script src="/web/app.js"></script></head></html>',
    'style.css': 'body{}',
    'app.js': 'var a=1;',
  });
  expect(checkWeb(dir)).toEqual([]);
});

test('the real web/ directory is clean', () => {
  expect(checkWeb(path.join(__dirname, '..', '..', 'web'))).toEqual([]);
});
```

- [ ] **Step 2: Run, confirm failure**

Run: `npx jest orchestrator/test/web-check.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `scripts/check-web.js`**

```js
// scripts/check-web.js
const fs = require('fs');
const path = require('path');

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function checkWeb(dir) {
  const problems = [];
  for (const file of walk(dir)) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    if (/[^\x00-\x7F]/.test(text)) problems.push(rel + ': non-ASCII characters');
    if (!rel.endsWith('.html')) continue;
    if (!/http-equiv="Content-Security-Policy"/.test(text)) problems.push(rel + ': missing Content-Security-Policy meta');
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text)) problems.push(rel + ': inline script');
    const refs = [];
    text.replace(/\b(?:src|href)="(\/web\/[^"#?]+)"/g, function (m, u) { refs.push(u); return m; });
    for (const u of refs) {
      if (u === '/web/config.js') continue;
      const target = path.join(dir, u.slice('/web/'.length));
      if (!fs.existsSync(target)) problems.push(rel + ': missing asset ' + u);
    }
  }
  return problems;
}

module.exports = { checkWeb };

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'web');
  const problems = checkWeb(dir);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('web/ OK');
}
```

- [ ] **Step 4: Replace `web/app.js`**

```js
// web/app.js - browser bootstrap. Requires lib/format.js, lib/auth.js, lib/api.js loaded first.
(function () {
  var cfg = window.AAL_CONFIG || {};
  var fetchFn = window.fetch.bind(window);

  var auth = window.AALAuth.createAuth({
    config: cfg,
    storage: window.localStorage,
    session: window.sessionStorage,
    fetchFn: fetchFn,
    location: window.location,
    crypto: window.crypto,
  });

  var api = window.AALApi.createApi({
    auth: auth,
    fetchFn: fetchFn,
    apiBase: cfg.apiBase || '',
    onAuthLost: function () { window.location.href = '/web/signup.html?expired=1'; },
  });

  function showAlert(msg, type, linkHref, linkText) {
    var box = document.getElementById('alertBox');
    if (!box) return;
    box.className = 'alert alert-' + (type || 'error');
    box.textContent = msg;
    if (linkHref) {
      box.appendChild(document.createTextNode(' '));
      var a = document.createElement('a');
      a.href = linkHref;
      a.textContent = linkText || 'Continue';
      box.appendChild(a);
    }
  }

  function clearAlert() {
    var box = document.getElementById('alertBox');
    if (box) { box.className = 'hidden'; box.textContent = ''; }
  }

  function showApiError(err) {
    if (err && err.kind === 'funds') return showAlert(err.userMessage(), 'error', '/web/dashboard.html#wallet', 'Go to wallet');
    showAlert(err && err.userMessage ? err.userMessage() : 'Something went wrong.', 'error');
  }

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }

  function bindLogout() {
    var b = document.getElementById('logoutBtn');
    if (b) b.addEventListener('click', function () { auth.logout(); });
  }

  window.AAL = { auth: auth, api: api, fmt: window.AALFormat, showAlert: showAlert, clearAlert: clearAlert, showApiError: showApiError, el: el, bindLogout: bindLogout };
})();
```

- [ ] **Step 5: Create `web/signup.js` and `web/callback.js`**

```js
// web/signup.js
(function () {
  var A = window.AAL;
  if (A.auth.hasSession()) { window.location.href = '/web/dashboard.html'; return; }
  if (/[?&]expired=1/.test(window.location.search)) {
    A.showAlert('Your session expired. Please sign in again.', 'error');
  }
  document.getElementById('loginBtn').addEventListener('click', function () {
    A.clearAlert();
    A.auth.startLogin().catch(function (err) { A.showAlert(err.message, 'error'); });
  });
})();
```

```js
// web/callback.js
(function () {
  var A = window.AAL;
  var status = document.getElementById('status');
  A.auth.handleCallback(window.location.search).then(function () {
    window.history.replaceState(null, '', '/web/callback.html');
    window.location.replace('/web/dashboard.html');
  }).catch(function (err) {
    status.textContent = err.message;
    var retry = document.getElementById('retry');
    if (retry) retry.classList.remove('hidden');
  });
})();
```

- [ ] **Step 6: Rewrite `web/signup.html`, `web/callback.html`; patch `web/index.html`**

Every page uses this CSP meta (`connect-src https:` permits a cross-origin `apiBase`; Auth0 is reached by top-level navigation so it needs no CSP entry):

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
```

`web/signup.html` (full file):

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
  <title>Sign In -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="/web/style.css">
</head>
<body>
  <nav class="container">
    <a href="/web/index.html" class="nav-brand">AAL</a>
  </nav>
  <div class="container" style="max-width:480px;margin-top:80px;">
    <div id="alertBox" class="hidden"></div>
    <div class="card">
      <h2>Sign in or create your account</h2>
      <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;">
        New accounts get trial credit on first sign-in.
      </p>
      <button class="btn btn-primary" style="width:100%;" id="loginBtn">Continue</button>
    </div>
  </div>
  <script src="/web/config.js"></script>
  <script src="/web/lib/format.js"></script>
  <script src="/web/lib/auth.js"></script>
  <script src="/web/lib/api.js"></script>
  <script src="/web/app.js"></script>
  <script src="/web/signup.js"></script>
</body>
</html>
```

The old pages used `onerror` inline handlers on the config script; those are gone (CSP). If `/web/config.js` fails to load, `window.AAL_CONFIG` is undefined, `app.js` falls back to `{}`, and the login button shows "Sign-in is not configured on this server."

`web/callback.html` (full file):

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
  <title>Signing in...</title>
  <link rel="stylesheet" href="/web/style.css">
</head>
<body>
  <div class="container" style="margin-top:80px;text-align:center;">
    <p style="color:var(--text-2);" id="status">Completing sign-in...</p>
    <p id="retry" class="hidden"><a class="btn btn-primary" href="/web/signup.html">Try again</a></p>
  </div>
  <script src="/web/config.js"></script>
  <script src="/web/lib/format.js"></script>
  <script src="/web/lib/auth.js"></script>
  <script src="/web/lib/api.js"></script>
  <script src="/web/app.js"></script>
  <script src="/web/callback.js"></script>
</body>
</html>
```

`web/index.html`: add the CSP meta line inside `<head>`, change `href="style.css"` to `href="/web/style.css"`, and replace every `href="signup.html"` with `href="/web/signup.html"`. Leave marketing copy untouched, except confirm with the owner that the "free trial" copy matches whether trial credit is actually granted (the old signup page promised $3).

- [ ] **Step 7: Append status/alert/utility CSS to `web/style.css`**

```css
.status-INIT, .status-INPUT_COMPLETE, .status-BUILD_COMPLETE, .status-QA_COMPLETE, .status-UAT_PACKAGED, .status-OWNER_UAT { background: #2a2a1a; color: #e0c060; }
.status-INPUT_RUNNING, .status-BUILD_RUNNING, .status-QA_RUNNING, .status-UAT_RUNNING { background: #1a2a3a; color: #6ab0ff; }
.alert-warn { background: #3a331a; color: #e0c060; border: 1px solid #5a4e2a; }
.alert a { color: inherit; text-decoration: underline; }
.row { display: flex; gap: 10px; align-items: flex-end; }
.row .form-group { margin-bottom: 0; flex: 1; }
.kv { display: grid; grid-template-columns: 160px 1fr; gap: 8px 16px; font-size: 14px; }
.kv dt { color: var(--muted); }
pre.raw { background: var(--bg-input); padding: 12px; border-radius: 8px; overflow: auto; font-size: 12px; max-height: 360px; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
```

- [ ] **Step 8: Update `package.json` scripts and run tests**

In `package.json` replace `"build:web": "vite build --config vite.web.config.js"` with:

```json
"build:web": "node scripts/check-web.js",
"check:web": "node scripts/check-web.js",
```

Run: `npx jest orchestrator/test/web-check.test.js ; npm run build:web`
Expected: the two synthetic checker tests PASS. "the real web/ directory is clean" is expected RED until Task 5 converts `dashboard.html` (it still has inline scripts and no CSP); `npm run build:web` lists problems for `dashboard.html` only.

- [ ] **Step 9: Commit**

```bash
git add web/app.js web/signup.js web/callback.js web/signup.html web/callback.html web/index.html web/style.css scripts/check-web.js orchestrator/test/web-check.test.js package.json
git commit -m "feat(web): CSP-clean login and callback pages, bootstrap, static checker" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Dashboard (wallet, top-up, start run, runs list, polling)

**Files:** Rewrite `web/dashboard.html`; create `web/dashboard.js`.

- [ ] **Step 1: Replace `web/dashboard.html` (full file)**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
  <title>Dashboard -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="/web/style.css">
</head>
<body>
  <nav class="container">
    <a href="/web/index.html" class="nav-brand">AAL</a>
    <div class="nav-links">
      <button class="btn btn-outline" id="logoutBtn" style="padding:6px 14px;font-size:13px;">Log out</button>
    </div>
  </nav>

  <main class="container" style="padding-top:32px;">
    <div id="alertBox" class="hidden"></div>
    <div id="lowBalance" class="alert alert-warn hidden"></div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px;">
      <div class="card" id="wallet">
        <p class="section-label">Wallet Balance</p>
        <div class="balance-display" id="balance">$--</div>
        <p class="balance-sub" id="runsRemaining"></p>
        <div class="row" style="margin-top:16px;">
          <div class="form-group">
            <label for="amountInput">Top up (USD, $10 - $500)</label>
            <input type="number" id="amountInput" value="10" min="10" max="500" step="1">
          </div>
          <button class="btn btn-accent" id="topupBtn">Add funds</button>
        </div>
      </div>
      <div class="card">
        <p class="section-label">Start a Run</p>
        <div class="form-group">
          <label for="slugInput">Project slug</label>
          <input type="text" id="slugInput" placeholder="my-feature-123" maxlength="64">
        </div>
        <div class="form-group">
          <label for="capInput">Cost cap (USD)</label>
          <input type="number" id="capInput" value="2.00" min="0.10" step="0.10">
        </div>
        <button class="btn btn-primary" id="startRunBtn" style="width:100%;">Start Run</button>
      </div>
    </div>

    <div class="card">
      <h2>Run History</h2>
      <table>
        <thead><tr><th>Run ID</th><th>State</th><th>Cost</th></tr></thead>
        <tbody id="runsTable"><tr><td colspan="3" style="color:var(--muted);text-align:center;">Loading...</td></tr></tbody>
      </table>
    </div>
  </main>

  <script src="/web/config.js"></script>
  <script src="/web/lib/format.js"></script>
  <script src="/web/lib/auth.js"></script>
  <script src="/web/lib/api.js"></script>
  <script src="/web/app.js"></script>
  <script src="/web/dashboard.js"></script>
</body>
</html>
```

- [ ] **Step 2: Create `web/dashboard.js`**

```js
// web/dashboard.js
(function () {
  var A = window.AAL;
  var F = A.fmt;
  if (!A.auth.hasSession()) { window.location.href = '/web/signup.html'; return; }
  A.bindLogout();

  var currentBalance = null;
  var pollTimer = null;

  function $(id) { return document.getElementById(id); }

  function renderWallet(w) {
    var usd = F.walletUsd(w);
    currentBalance = usd;
    $('balance').textContent = F.formatUsd(usd);
    var left = F.runsRemaining(w);
    $('runsRemaining').textContent = left == null ? '' : 'About ' + left + ' run' + (left === 1 ? '' : 's') + ' remaining';
    var low = $('lowBalance');
    if (F.isLowBalance(usd)) {
      low.textContent = 'Your balance is low. Add funds to keep starting runs.';
      low.classList.remove('hidden');
    } else {
      low.classList.add('hidden');
    }
  }

  function renderRuns(runs) {
    var tbody = $('runsTable');
    tbody.textContent = '';
    if (!runs.length) {
      var tr = A.el('tr');
      var td = A.el('td', 'No runs yet. Start your first run above.');
      td.colSpan = 3;
      td.style.cssText = 'color:var(--muted);text-align:center;';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }
    runs.forEach(function (r) {
      var row = A.el('tr');
      var idCell = A.el('td');
      idCell.style.cssText = 'font-family:monospace;font-size:11px;';
      if (F.validRunId(r.runId)) {
        var a = A.el('a', r.runId);
        a.href = '/web/run.html?id=' + encodeURIComponent(r.runId);
        idCell.appendChild(a);
      } else {
        idCell.textContent = String(r.runId || '');
      }
      var stCell = A.el('td');
      stCell.appendChild(A.el('span', r.state || 'unknown', 'status-badge ' + F.stateClass(r.state)));
      row.appendChild(idCell);
      row.appendChild(stCell);
      row.appendChild(A.el('td', F.formatUsd(r.totalUsd, 3)));
      tbody.appendChild(row);
    });
  }

  function schedulePoll(runs) {
    clearTimeout(pollTimer);
    if (runs.some(function (r) { return F.isRunning(r.state); })) {
      pollTimer = setTimeout(loadRuns, 10000);
    }
  }

  function loadWallet() {
    return A.api.getWallet().then(renderWallet).catch(A.showApiError);
  }

  function loadRuns() {
    return A.api.listRuns().then(function (runs) {
      renderRuns(runs);
      schedulePoll(runs);
    }).catch(function (err) {
      $('runsTable').textContent = '';
      A.showApiError(err);
    });
  }

  $('topupBtn').addEventListener('click', function () {
    A.clearAlert();
    var parsed = F.parseTopupAmount($('amountInput').value);
    if (!parsed.ok) return A.showAlert(parsed.error, 'error');
    var btn = $('topupBtn');
    btn.disabled = true;
    A.api.topup(parsed.amount).then(function (res) {
      var url = F.safeCheckoutUrl(res && res.checkoutUrl);
      if (!url) { btn.disabled = false; return A.showAlert('Could not start checkout. Try again.', 'error'); }
      try { sessionStorage.setItem('aal_balance_before', String(currentBalance == null ? 0 : currentBalance)); } catch (e) {}
      window.location.assign(url);
    }).catch(function (err) {
      btn.disabled = false;
      A.showApiError(err);
    });
  });

  $('startRunBtn').addEventListener('click', function () {
    A.clearAlert();
    var parsed = F.parseRunInput($('slugInput').value, $('capInput').value);
    if (!parsed.ok) return A.showAlert(parsed.error, 'error');
    var btn = $('startRunBtn');
    btn.disabled = true;
    A.api.startRun(parsed.slug, parsed.capUsd).then(function (res) {
      if (res && F.validRunId(res.runId)) {
        window.location.href = '/web/run.html?id=' + encodeURIComponent(res.runId);
      } else {
        btn.disabled = false;
        A.showAlert('Run started but no run id was returned. Refresh the list.', 'error');
      }
    }).catch(function (err) {
      btn.disabled = false;
      A.showApiError(err);
    });
  });

  loadWallet();
  loadRuns();
})();
```

- [ ] **Step 3: Verify**

```bash
npx jest orchestrator/test/web-check.test.js
npm run build:web
```
Expected: all 3 checker tests PASS (`dashboard.html` now has CSP and no inline script; nothing yet references `run.html` or `topup-*.html` by href). Output `web/ OK`.

- [ ] **Step 4: Commit**

```bash
git add web/dashboard.html web/dashboard.js
git commit -m "feat(web): dashboard with wallet, top-up, start run, polling run list" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Run detail with resume, top-up success and cancel pages

**Files:** Create `web/run.html`, `web/run.js`, `web/topup-success.html`, `web/topup-success.js`, `web/topup-cancel.html`.

- [ ] **Step 1: `web/run.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
  <title>Run -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="/web/style.css">
</head>
<body>
  <nav class="container">
    <a href="/web/dashboard.html" class="nav-brand">AAL</a>
    <div class="nav-links">
      <a href="/web/dashboard.html">Dashboard</a>
      <button class="btn btn-outline" id="logoutBtn" style="padding:6px 14px;font-size:13px;">Log out</button>
    </div>
  </nav>
  <main class="container" style="padding-top:32px;">
    <div id="alertBox" class="hidden"></div>
    <div class="card">
      <h2 id="runTitle">Run</h2>
      <dl class="kv" id="runFields"></dl>
      <div style="margin-top:16px;">
        <button class="btn btn-primary hidden" id="resumeBtn">Resume run</button>
      </div>
    </div>
    <div class="card">
      <h2>Snapshot</h2>
      <pre class="raw" id="rawSnapshot">Loading...</pre>
    </div>
  </main>
  <script src="/web/config.js"></script>
  <script src="/web/lib/format.js"></script>
  <script src="/web/lib/auth.js"></script>
  <script src="/web/lib/api.js"></script>
  <script src="/web/app.js"></script>
  <script src="/web/run.js"></script>
</body>
</html>
```

- [ ] **Step 2: `web/run.js`**

```js
// web/run.js
(function () {
  var A = window.AAL;
  var F = A.fmt;
  if (!A.auth.hasSession()) { window.location.href = '/web/signup.html'; return; }
  A.bindLogout();

  var id = new URLSearchParams(window.location.search).get('id');
  if (!F.validRunId(id)) { A.showAlert('Invalid run id.', 'error', '/web/dashboard.html', 'Back to dashboard'); return; }
  document.getElementById('runTitle').textContent = 'Run ' + id;

  var FIELDS = [['State', 'state'], ['Project', 'projectSlug'], ['Cost so far', 'totalUsd'], ['Cost cap', 'capUsd'], ['Updated', 'updatedAt']];
  var timer = null;

  function render(snap) {
    var dl = document.getElementById('runFields');
    dl.textContent = '';
    FIELDS.forEach(function (f) {
      var v = snap[f[1]];
      if (v == null) return;
      if (f[1] === 'totalUsd' || f[1] === 'capUsd') v = F.formatUsd(Number(v), 3);
      dl.appendChild(A.el('dt', f[0]));
      var dd = A.el('dd');
      if (f[1] === 'state') dd.appendChild(A.el('span', String(v), 'status-badge ' + F.stateClass(String(v))));
      else dd.textContent = String(v);
      dl.appendChild(dd);
    });
    document.getElementById('rawSnapshot').textContent = JSON.stringify(snap, null, 2);
    document.getElementById('resumeBtn').classList.toggle('hidden', !F.isResumable(snap.state));
    clearTimeout(timer);
    if (F.isRunning(snap.state)) timer = setTimeout(load, 5000);
  }

  function load() {
    return A.api.getRun(id).then(render).catch(function (err) {
      if (err.kind === 'notfound') return A.showAlert('Run not found.', 'error', '/web/dashboard.html', 'Back to dashboard');
      A.showApiError(err);
    });
  }

  document.getElementById('resumeBtn').addEventListener('click', function () {
    A.clearAlert();
    var btn = document.getElementById('resumeBtn');
    btn.disabled = true;
    A.api.resumeRun(id).then(function () {
      A.showAlert('Run resumed.', 'success');
      btn.disabled = false;
      return load();
    }).catch(function (err) {
      btn.disabled = false;
      A.showApiError(err);
    });
  });

  load();
})();
```

- [ ] **Step 3: `web/topup-success.html` and `web/topup-success.js`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
  <title>Payment received -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="/web/style.css">
</head>
<body>
  <nav class="container"><a href="/web/dashboard.html" class="nav-brand">AAL</a></nav>
  <div class="container" style="max-width:520px;margin-top:80px;">
    <div id="alertBox" class="hidden"></div>
    <div class="card">
      <h2>Payment received</h2>
      <p id="msg" style="font-size:14px;color:var(--text-2);">Confirming your credit...</p>
      <div class="balance-display" id="balance">$--</div>
      <p style="margin-top:20px;"><a class="btn btn-primary" href="/web/dashboard.html">Back to dashboard</a></p>
    </div>
  </div>
  <script src="/web/config.js"></script>
  <script src="/web/lib/format.js"></script>
  <script src="/web/lib/auth.js"></script>
  <script src="/web/lib/api.js"></script>
  <script src="/web/app.js"></script>
  <script src="/web/topup-success.js"></script>
</body>
</html>
```

```js
// web/topup-success.js
// Stripe credit is posted by webhook, so poll the wallet until it rises above the pre-checkout balance.
(function () {
  var A = window.AAL;
  var F = A.fmt;
  var msg = document.getElementById('msg');
  if (!A.auth.hasSession()) {
    msg.textContent = 'Sign in to see your updated balance.';
    A.showAlert('You are signed out.', 'error', '/web/signup.html', 'Sign in');
    return;
  }
  var before = parseFloat(sessionStorage.getItem('aal_balance_before'));
  var attempts = 0;
  var MAX = 12;

  function tick() {
    attempts++;
    A.api.getWallet().then(function (w) {
      var usd = F.walletUsd(w);
      document.getElementById('balance').textContent = F.formatUsd(usd);
      var credited = isFinite(before) ? usd > before : true;
      if (credited) {
        msg.textContent = 'Your balance has been updated.';
        sessionStorage.removeItem('aal_balance_before');
      } else if (attempts < MAX) {
        setTimeout(tick, 2500);
      } else {
        msg.textContent = 'Your payment is processing. The credit usually posts within a minute; refresh the dashboard shortly.';
      }
    }).catch(A.showApiError);
  }
  tick();
})();
```

- [ ] **Step 4: `web/topup-cancel.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https:; base-uri 'none'; form-action 'self'">
  <title>Checkout canceled -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="/web/style.css">
</head>
<body>
  <nav class="container"><a href="/web/dashboard.html" class="nav-brand">AAL</a></nav>
  <div class="container" style="max-width:520px;margin-top:80px;">
    <div class="card">
      <h2>Checkout canceled</h2>
      <p style="font-size:14px;color:var(--text-2);">No charge was made.</p>
      <p style="margin-top:20px;"><a class="btn btn-primary" href="/web/dashboard.html#wallet">Back to wallet</a></p>
    </div>
  </div>
</body>
</html>
```

- [ ] **Step 5: Verify**

```bash
npx jest orchestrator/test/web-check.test.js ; npm run build:web
```
Expected: PASS and `web/ OK` (checker confirms every `/web/...` reference resolves, no inline scripts, CSP on all html pages, ASCII only).

- [ ] **Step 6: Commit**

```bash
git add web/run.html web/run.js web/topup-success.html web/topup-success.js web/topup-cancel.html
git commit -m "feat(web): run detail with resume, top-up success and cancel pages" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 7: Serving seam test, cleanup, full verification

**Files:** Create `orchestrator/test/web-serving.test.js`; delete `vite.web.config.js`; possibly modify the static handler in `orchestrator/server.js`.

- [ ] **Step 1: Write the serving seam test**

First read the post-s1 signatures (`grep -n "function createServer\|function buildDeps" orchestrator/server.js`) and adapt only the env literal if s1 renamed a variable.

```js
// orchestrator/test/web-serving.test.js
const http = require('http');
const { createServer, buildDeps } = require('../server');

function get(port, p) {
  return new Promise((resolve, reject) => {
    http.get({ port, path: p }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: data }));
    }).on('error', reject);
  });
}

describe('canonical server serves the web client', () => {
  let server;
  let port;
  beforeAll((done) => {
    const env = Object.assign({}, process.env, {
      AUTH0_DOMAIN: 'tenant.auth0.com', AUTH0_CLIENT_ID: 'cid', AUTH0_AUDIENCE: 'https://api.aal',
      APP_BASE_URL: 'http://localhost', NODE_ENV: 'test',
    });
    server = createServer(buildDeps(env));
    server.listen(0, () => { port = server.address().port; done(); });
  });
  afterAll((done) => { server.close(done); });

  test('GET /web/config.js exposes runtime config', async () => {
    const r = await get(port, '/web/config.js');
    expect(r.status).toBe(200);
    expect(r.type).toMatch(/javascript/);
    expect(r.body).toContain('window.AAL_CONFIG');
    expect(r.body).toContain('tenant.auth0.com');
  });

  test.each([
    ['/web/dashboard.html', /Run History/],
    ['/web/lib/auth.js', /createAuth/],
    ['/web/run.html', /runFields/],
    ['/topup/success', /Payment received/],
    ['/topup/cancel', /Checkout canceled/],
  ])('GET %s', async (p, re) => {
    const r = await get(port, p);
    expect(r.status).toBe(200);
    expect(r.body).toMatch(re);
  });

  test('path traversal is refused', async () => {
    const r = await get(port, '/web/../package.json');
    expect([400, 403, 404]).toContain(r.status);
    expect(r.body).not.toContain('"scripts"');
  });
});
```

- [ ] **Step 2: Run**

Run: `npx jest orchestrator/test/web-serving.test.js`
Expected after s1: config, dashboard, auth, run tests PASS. If `/topup/success` or `/topup/cancel` return 404 (alias not provided by s1), do Step 3. If the server needs extra env (for example a JWT secret in production mode), add the minimum variables to `env` in the test; do not weaken s2's checks.

- [ ] **Step 3: Only if aliases are missing, add them in the static handler of `orchestrator/server.js`**

Locate the `/web` static branch and add before the file lookup:

```js
const WEB_ALIASES = { '/topup/success': '/web/topup-success.html', '/topup/cancel': '/web/topup-cancel.html' };
// at the top of the static-serving branch:
if (WEB_ALIASES[reqPath]) reqPath = WEB_ALIASES[reqPath];
```
Adapt names (`reqPath`, `let` vs `const`) to the real handler. Re-run Step 2; expected all PASS.

- [ ] **Step 4: Remove the stale vite config**

```bash
git rm vite.web.config.js
grep -rn "vite.web.config\|server/public" --include=*.js --include=*.json --include=Dockerfile* --include=*.yaml --include=*.yml . 2>/dev/null | grep -v node_modules
```
Expected: no remaining references. If s4 (Dockerfile / render.yaml) still copies `server/public`, report to the s4 owner (do not edit those files here); `npm run build:web` now succeeds as a verify step.

- [ ] **Step 5: Full verification (read the output, do not trust exit codes alone)**

```bash
npm run build:web
npm test 2>&1 | tail -25
```
Expected: `web/ OK`; Jest summary shows the baseline count plus 5 new test files (about 40 new tests), 0 failures.

- [ ] **Step 6: Manual end-to-end checklist (needs Auth0 and Stripe test mode configured per the seam table)**

Run `npm run server`, open `http://localhost:3000/web/signup.html`, and confirm each line:
1. Continue redirects to Auth0 `/authorize` with `code_challenge_method=S256`; after login you land on `/web/dashboard.html`; the URL no longer contains `code=`.
2. Balance renders as `$X.XX`; with a balance under $1 the yellow low-balance banner appears.
3. Add funds with 5 shows "Minimum top-up is $10."; with 10 redirects to checkout.stripe.com; pay with test card 4242 4242 4242 4242; the success page shows the new balance within about 30 seconds.
4. Cancel at Stripe lands on `/topup/cancel` with "No charge was made."
5. Start Run with a bad slug shows the slug error; valid input navigates to `run.html?id=...`, which polls while the state is `*_RUNNING`.
6. With zero balance, Start Run shows "Insufficient balance. Add funds to continue." with a "Go to wallet" link (402 path).
7. In DevTools set `aal_tokens.expiresAt` to 0: the next API call silently refreshes (one `/auth/refresh` request) and succeeds. Corrupt `refreshToken`: the next call redirects to `/web/signup.html?expired=1` with the "session expired" banner.
8. Browser console shows no CSP violations on any page.

Record results in the PR description. Any failure maps to the owning seam (s1/s2/s3), not a client workaround.

- [ ] **Step 7: Commit**

```bash
git add orchestrator/test/web-serving.test.js orchestrator/server.js
git commit -m "test(web): serving seam test; remove stale vite web config" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```
(If `orchestrator/server.js` was not modified, `git add` simply skips it.)

---

## Self-review against the item scope

- PKCE login vs `/auth/callback` and `/auth/refresh`: Tasks 2, 4.
- Token storage: Decision 2, Task 2.
- Wallet balance view: Task 5. Top-up via Checkout with `/topup/success` and `/topup/cancel`: Tasks 5, 6, 7.
- Runs list/detail/resume against tenant-scoped API: Tasks 3, 5, 6.
- Error states (401 relogin, 402, low balance, 429, 5xx, network): Tasks 3, 5, 6 and manual checklist items 6 and 7.
- Runtime `/web/config.js` consumption and `npm run build:web`: Tasks 4, 7.
- Out of scope (belongs to other plans): server routes, Auth0 tenant setup, Stripe webhook crediting, Docker packaging of `web/`.
