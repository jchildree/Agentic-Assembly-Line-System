# Plan 04 -- Auth0 Production OAuth + Web App Deployment

**Status: COMPLETE -- all tasks shipped as of 2026-08-25 audit.**

---

**Wave:** 3 (parallel with Plan 05)
**Consumes:**
- `POST /topup` returning `{ ok, checkoutUrl }` from Plan 02
- `GET /runs` returning `[{ runId, state, totalUsd }]` from Plan 02
**Produces:**
- `POST /auth/callback` -- Auth0 code exchange -> `{ accessToken, refreshToken, expiresAt }`
- `POST /auth/refresh` -- refresh token -> `{ accessToken, expiresAt }`
- Auth0 tenant config shape: `{ domain, clientId, audience }` (documented in SETUP.md)
- JWT claim shape: `{ sub, tenant_id, email }` (used by Plan 05 keychain wiring)
- Web app build pipeline: `npm run build:web` -> `dist/` deployable to Render
- Env var manifest: AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_AUDIENCE,
  STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, APP_BASE_URL, GATEWAY_URL
**Owns exclusively:** `server/auth.js` (new), `server/index.js` (auth routes section only --
  append after Plan 02 routes), `server/render.yaml` (new), `SETUP.md` (addendum section),
  `app/vite.config.js` (web build target)

---

**Goal:** Wire Auth0 authorization-code-with-PKCE flow into the Express server, expose token
refresh for the Electron client, add a Render deploy config, and document every env var
needed to run the system in production.

**Architecture:** Auth0 issues RS256 JWTs. The Electron app does the PKCE dance in-browser
(no client secret exposed) and hands the authorization code to the Express server for
exchange -- this keeps the Stripe and LiteLLM secrets on the server, never in the desktop
bundle. The web app (same Express server, different route prefix `/web`) is compiled by Vite
into `dist/` and served as static files from the Express process. Render reads `render.yaml`
for the service definition; no manual dashboard wiring required.

**Tech Stack:** Node.js, Express, `openid-client` (Auth0 recommended Node SDK, install if not
present), Auth0 Management API (dashboard-only config steps are documented, not scripted),
Vite (already present from the Electron app), Render.

**Gate:** `npm test` green + `node server/index.js` starts without error + Auth0 test tenant
login flow completes in a browser before committing the deploy config.

---

## Task 1: Install `openid-client` if not present

**Files:** `package.json` (root)

- [ ] **Step 1:** Check `package.json` for `openid-client`. If absent:

```bash
npm install openid-client
```

- [ ] **Step 2:** Commit lock file only if `openid-client` was newly added.

```bash
git add package.json package-lock.json
git commit -m "chore(deps): add openid-client for Auth0 token exchange"
```

---

## Task 2: `server/auth.js` -- Auth0 client + token helpers

**Files:**
- Create: `server/auth.js`

- [ ] **Step 1:** Create `server/auth.js`:

```js
'use strict';
const { Issuer } = require('openid-client');

let _client = null;

async function getClient() {
  if (_client) return _client;
  const issuer = await Issuer.discover('https://' + process.env.AUTH0_DOMAIN + '/');
  _client = new issuer.Client({
    client_id: process.env.AUTH0_CLIENT_ID,
    client_secret: process.env.AUTH0_CLIENT_SECRET,
    redirect_uris: [(process.env.APP_BASE_URL || 'http://localhost:3000') + '/auth/callback'],
    response_types: ['code'],
    token_endpoint_auth_method: 'client_secret_post',
  });
  return _client;
}

async function exchangeCode(code, codeVerifier) {
  const client = await getClient();
  const tokens = await client.callback(
    (process.env.APP_BASE_URL || 'http://localhost:3000') + '/auth/callback',
    { code },
    { code_verifier: codeVerifier }
  );
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + (tokens.expires_in || 3600) * 1000,
  };
}

async function refreshAccessToken(refreshToken) {
  const client = await getClient();
  const tokens = await client.refresh(refreshToken);
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || refreshToken,
    expiresAt: Date.now() + (tokens.expires_in || 3600) * 1000,
  };
}

module.exports = { exchangeCode, refreshAccessToken };
```

- [ ] **Step 2:** Commit.

```bash
git add server/auth.js
git commit -m "feat(server): auth.js -- Auth0 PKCE code exchange + token refresh"
```

---

## Task 3: Add auth routes to `server/index.js`

**Files:**
- Modify: `server/index.js`

- [ ] **Step 1:** Near the top of `server/index.js`, after existing `require` statements, add:

```js
const { exchangeCode, refreshAccessToken } = require('./auth');
```

- [ ] **Step 2:** After the existing Plan 02 routes (after `GET /runs/:id`), append:

```js
// Auth0 PKCE callback -- Electron hands us the code + verifier
app.post('/auth/callback', async (req, res) => {
  const { code, codeVerifier } = req.body;
  if (!code || !codeVerifier) {
    return res.status(400).json({ error: 'code and codeVerifier required' });
  }
  try {
    const tokens = await exchangeCode(code, codeVerifier);
    res.json(tokens);
  } catch (err) {
    res.status(502).json({ error: 'Auth0 exchange failed: ' + err.message });
  }
});

app.post('/auth/refresh', async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) return res.status(400).json({ error: 'refreshToken required' });
  try {
    const tokens = await refreshAccessToken(refreshToken);
    res.json(tokens);
  } catch (err) {
    res.status(502).json({ error: 'Token refresh failed: ' + err.message });
  }
});
```

- [ ] **Step 3:** Verify the server starts without error:

```bash
node server/index.js &
curl -s http://localhost:3000/health
kill %1
```

- [ ] **Step 4:** Commit.

```bash
git add server/index.js
git commit -m "feat(server): POST /auth/callback and POST /auth/refresh"
```

---

## Task 4: Serve static web build from Express

**Files:**
- Modify: `server/index.js`
- Modify: `app/vite.config.js` (or root `vite.config.js` -- read first)

- [ ] **Step 1:** Read `app/vite.config.js` (or `vite.config.js` at repo root). Identify the
  build output directory.

- [ ] **Step 2:** Add a `build:web` Vite config that outputs to `server/public/` (colocated
  with the server for easy static serving). In `vite.config.js` (or create
  `vite.web.config.js`):

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../server/public',
    emptyOutDir: true,
  },
  root: 'app/src',
});
```

Add script to root `package.json`:

```json
"build:web": "vite build --config vite.web.config.js"
```

- [ ] **Step 3:** In `server/index.js`, after the existing middleware setup and before routes:

```js
const WEB_DIST = path.join(__dirname, 'public');
if (require('fs').existsSync(WEB_DIST)) {
  app.use('/web', require('express').static(WEB_DIST));
  app.get('/web/*', (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
}
```

- [ ] **Step 4:** Commit.

```bash
git add server/index.js vite.web.config.js package.json
git commit -m "feat(server): serve compiled web build from /web static route"
```

---

## Task 5: Render deploy config

**Files:**
- Create: `server/render.yaml`

- [ ] **Step 1:** Create `server/render.yaml`:

```yaml
services:
  - type: web
    name: aal-server
    runtime: node
    plan: starter
    buildCommand: npm install && npm run build:web
    startCommand: node server/index.js
    healthCheckPath: /health
    envVars:
      - key: NODE_ENV
        value: production
      - key: AUTH0_DOMAIN
        sync: false
      - key: AUTH0_CLIENT_ID
        sync: false
      - key: AUTH0_CLIENT_SECRET
        sync: false
      - key: AUTH0_AUDIENCE
        sync: false
      - key: STRIPE_SECRET_KEY
        sync: false
      - key: STRIPE_WEBHOOK_SECRET
        sync: false
      - key: APP_BASE_URL
        sync: false
      - key: GATEWAY_URL
        sync: false
      - key: OPERATOR_SLACK_URL
        sync: false
      - key: SENTRY_DSN
        sync: false
      - key: RUNS_DIR
        value: /opt/render/project/src/runs
      - key: WALLET_SERVER_URL
        value: http://localhost:3000
```

- [ ] **Step 2:** Commit.

```bash
git add server/render.yaml
git commit -m "feat(infra): render.yaml service definition for aal-server"
```

---

## Task 6: SETUP.md addendum -- Auth0 config + env vars

**Files:**
- Modify: `SETUP.md`

- [ ] **Step 1:** Append a new section at the end of `SETUP.md`:

```markdown
## Production Auth0 Configuration

1. Create an Auth0 tenant at https://manage.auth0.com/.
2. Create a Regular Web Application. Note the Domain, Client ID, Client Secret.
3. Under Allowed Callback URLs: `https://your-render-url.onrender.com/auth/callback`
4. Under Allowed Logout URLs: `https://your-render-url.onrender.com`
5. Enable Refresh Token Rotation under Advanced Settings -> Grant Types.
6. Create an API audience: `https://aal.api` (or your custom domain).
7. Add custom claim `tenant_id` via an Auth0 Action (Post-Login):

   ```js
   exports.onExecutePostLogin = async (event, api) => {
     api.accessToken.setCustomClaim('tenant_id', event.user.user_id);
   };
   ```

## Required Environment Variables

| Variable | Description |
|----------|-------------|
| AUTH0_DOMAIN | e.g. `your-tenant.us.auth0.com` |
| AUTH0_CLIENT_ID | Auth0 application Client ID |
| AUTH0_CLIENT_SECRET | Auth0 application Client Secret |
| AUTH0_AUDIENCE | Auth0 API audience identifier |
| STRIPE_SECRET_KEY | Stripe secret key (sk_live_... or sk_test_...) |
| STRIPE_WEBHOOK_SECRET | Stripe webhook signing secret (whsec_...) |
| APP_BASE_URL | Deployed server base URL (e.g. `https://aal.onrender.com`) |
| GATEWAY_URL | LiteLLM gateway URL (e.g. `http://litellm:8000`) |
| RUNS_DIR | Absolute path to runs directory (default: `./runs`) |
| OPERATOR_SLACK_URL | Slack webhook URL for low-balance alerts |
| SENTRY_DSN | Sentry DSN for error tracking |
```

- [ ] **Step 2:** Commit.

```bash
git add SETUP.md
git commit -m "docs: SETUP.md Auth0 config guide + env var manifest"
```

---

## Verification

```bash
npm test
```

Manual flow:
1. Set `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`, `AUTH0_AUDIENCE` in `.env`.
2. `node server/index.js` -- server starts, no crash.
3. From Electron devtools or curl, `POST /auth/callback` with a valid code+verifier from a
   real Auth0 test tenant login -- returns `{ accessToken, refreshToken, expiresAt }`.
4. `POST /auth/refresh` with the refresh token -- returns updated `{ accessToken, expiresAt }`.
5. `npm run build:web` -- compiles without error, `server/public/index.html` exists.
6. With server running, `GET http://localhost:3000/web/` -- returns the built HTML.

## Self-Review

- [ ] `exchangeCode` never exposes `client_secret` to the Electron renderer (exchange is server-side).
- [ ] `render.yaml` uses `sync: false` for all secrets -- no plaintext in git.
- [ ] `AUTH0_AUDIENCE` used in server JWT verification middleware (`authenticateJwt`) --
  confirm the audience claim matches.
- [ ] Static serve guard (`existsSync`) prevents crash when `server/public/` not yet built.
- [ ] No em-dash or smart quote in any file.
