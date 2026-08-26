# Plan 07 -- Landing Page + Web Onboarding Flow

**Status: COMPLETE -- all tasks shipped as of 2026-08-25 audit.**

---

**Wave:** 4 (parallel with Plan 06)
**Consumes:**
- `POST /auth/callback` shape from Plan 04: `{ code, codeVerifier } -> { accessToken, refreshToken, expiresAt }`
- `POST /topup` shape from Plan 02: `{ amountUsd } -> { ok, checkoutUrl }`
- Auth0 domain + clientId env vars from Plan 04 manifest
- `GET /runs` shape from Plan 02: `[{ runId, state, totalUsd }]`
**Produces:**
- `web/index.html` -- landing page with hero, feature grid, pricing, CTA
- `web/signup.html` -- Auth0 PKCE login entry point
- `web/dashboard.html` -- balance, run history, New Run form, Top-Up button
- `web/style.css` -- shared styles (dark theme, matches console tokens)
- `web/app.js` -- Auth0 PKCE flow, token storage, API calls, dashboard data binding
- Signup flow: Google OAuth -> `$3` trial credit acknowledged -> Stripe `$10` first top-up -> dashboard
**Owns exclusively:** `web/` directory (new)

---

**Goal:** Build the public web surface: a landing page that converts visitors to signups,
an Auth0-based signup/login flow, and a dashboard where users monitor balance and start runs.

**Architecture:** Pure static HTML/CSS/JS -- no framework, no build step. The files are
served from `server/public/web/` (or directly from the Express `/web` route added in Plan 04)
or deployed as a Vercel static site. Auth0 PKCE happens entirely in the browser using the
Auth0 SPA SDK loaded from CDN. After login, the dashboard calls the Express API (`/runs`,
`/topup`) with the JWT in `Authorization: Bearer`. No React, no bundler -- the files ship
as-is.

**Tech Stack:** Vanilla HTML5, CSS3, ES2022 modules, Auth0 SPA SDK (CDN), Stripe.js (CDN for
Checkout redirect).

**Gate:** Open `web/index.html` in a browser (file:// or local server). Click Sign Up.
Auth0 login page opens. After login, dashboard shows balance and run list (empty on first
visit). Top Up opens Stripe checkout. All without a build step.

---

## Task 1: `web/style.css` -- shared styles

**Files:**
- Create: `web/style.css`

- [ ] **Step 1:** Create `web/style.css`:

```css
:root {
  --bg: #0a0b0e;
  --bg-card: #12141a;
  --bg-input: #1a1c24;
  --border: #2a2c36;
  --text: #e8e8f0;
  --text-2: #b0b0c8;
  --muted: #6b6b8a;
  --accent: #39b549;
  --accent-2: #00d4ff;
  --danger: #ff4444;
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --font-mono: "JetBrains Mono", "Fira Code", Consolas, monospace;
}

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  line-height: 1.6;
  min-height: 100vh;
}

a { color: var(--accent-2); text-decoration: none; }
a:hover { text-decoration: underline; }

.container { max-width: 1100px; margin: 0 auto; padding: 0 24px; }

nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  border-bottom: 1px solid var(--border);
  max-width: 1100px;
  margin: 0 auto;
}

.nav-brand { font-family: var(--font-mono); font-size: 14px; color: var(--accent); letter-spacing: 1px; }
.nav-links { display: flex; gap: 24px; align-items: center; }
.nav-links a { font-size: 14px; color: var(--text-2); }

.btn {
  display: inline-block;
  padding: 10px 22px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  border: none;
  transition: opacity 0.15s;
}
.btn:hover { opacity: 0.85; text-decoration: none; }
.btn-primary { background: var(--accent); color: #fff; }
.btn-outline { background: transparent; border: 1px solid var(--border); color: var(--text-2); }
.btn-accent { background: var(--accent-2); color: #000; }

.hero {
  text-align: center;
  padding: 80px 24px 60px;
}
.hero h1 { font-size: clamp(28px, 5vw, 52px); line-height: 1.15; margin-bottom: 20px; }
.hero h1 span { color: var(--accent); }
.hero p { font-size: 18px; color: var(--text-2); max-width: 580px; margin: 0 auto 36px; }
.hero-cta { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; }

.features {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 20px;
  padding: 40px 0;
}
.feature-card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 28px;
}
.feature-card h3 { font-size: 16px; margin-bottom: 10px; color: var(--text); }
.feature-card p { font-size: 14px; color: var(--text-2); }
.feature-icon { font-size: 24px; margin-bottom: 14px; }

.pricing-section { text-align: center; padding: 60px 0; }
.pricing-section h2 { font-size: 32px; margin-bottom: 12px; }
.pricing-section .sub { font-size: 16px; color: var(--text-2); margin-bottom: 40px; }
.pricing-card {
  display: inline-block;
  background: var(--bg-card);
  border: 1px solid var(--accent);
  border-radius: 16px;
  padding: 40px;
  min-width: 320px;
  text-align: left;
}
.price { font-size: 48px; font-weight: 700; color: var(--accent); }
.price span { font-size: 18px; color: var(--muted); font-weight: 400; }
.price-features { list-style: none; margin: 24px 0 32px; display: flex; flex-direction: column; gap: 10px; }
.price-features li { font-size: 14px; color: var(--text-2); padding-left: 16px; position: relative; }
.price-features li::before { content: "+"; position: absolute; left: 0; color: var(--accent); font-weight: 700; }

.section-label { font-family: var(--font-mono); font-size: 11px; letter-spacing: 2px; color: var(--muted); text-transform: uppercase; margin-bottom: 8px; }

footer { border-top: 1px solid var(--border); padding: 32px 24px; text-align: center; font-size: 13px; color: var(--muted); }

.form-group { display: flex; flex-direction: column; gap: 6px; margin-bottom: 18px; }
.form-group label { font-size: 12px; color: var(--text-2); }
.form-group input, .form-group select {
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 14px;
  color: var(--text);
  font-size: 14px;
  outline: none;
}
.form-group input:focus, .form-group select:focus { border-color: var(--accent-2); }

.card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 24px;
  margin-bottom: 20px;
}
.card h2 { font-size: 16px; margin-bottom: 16px; }

.balance-display { font-size: 36px; font-weight: 700; color: var(--accent); font-family: var(--font-mono); }
.balance-sub { font-size: 13px; color: var(--muted); margin-top: 4px; }

table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { text-align: left; padding: 10px 12px; color: var(--muted); font-weight: 500; border-bottom: 1px solid var(--border); }
td { padding: 10px 12px; border-bottom: 1px solid var(--border); color: var(--text-2); }
tr:hover td { background: var(--bg-input); }

.status-badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-family: var(--font-mono); }
.status-PHASE_COMPLETE { background: #1a3a1e; color: var(--accent); }
.status-ABORTED { background: #3a1a1a; color: var(--danger); }
.status-unknown { background: var(--bg-input); color: var(--muted); }

.alert { padding: 12px 16px; border-radius: 8px; font-size: 13px; margin-bottom: 16px; }
.alert-success { background: #1a3a1e; color: var(--accent); border: 1px solid #2a5a2e; }
.alert-error { background: #3a1a1a; color: var(--danger); border: 1px solid #5a2a2a; }

.hidden { display: none !important; }
```

- [ ] **Step 2:** Commit.

```bash
git add web/style.css
git commit -m "feat(web): shared CSS -- dark theme, nav, cards, forms, table"
```

---

## Task 2: `web/index.html` -- landing page

**Files:**
- Create: `web/index.html`

- [ ] **Step 1:** Create `web/index.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Agentic Assembly Line -- Ship software with a 3-AI pipeline</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <nav class="container">
    <span class="nav-brand">AAL</span>
    <div class="nav-links">
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a href="signup.html" class="btn btn-primary">Get Started</a>
    </div>
  </nav>

  <section class="hero container">
    <h1>Ship software with a<br><span>3-AI assembly line</span></h1>
    <p>Input AI gathers requirements. Build AI writes the code. QA AI stress-tests it. You review and ship.</p>
    <div class="hero-cta">
      <a href="signup.html" class="btn btn-primary">Start free trial</a>
      <a href="#features" class="btn btn-outline">See how it works</a>
    </div>
  </section>

  <section class="container" id="features">
    <p class="section-label">How it works</p>
    <div class="features">
      <div class="feature-card">
        <div class="feature-icon">1.</div>
        <h3>Input AI -- Requirements</h3>
        <p>Gemini-powered agent interviews you about the feature. Produces a structured handover with acceptance criteria.</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">2.</div>
        <h3>Build AI -- Implementation</h3>
        <p>Claude reads the handover and writes production code. No scaffolding -- lazy scaffolding on demand only.</p>
      </div>
      <div class="feature-card">
        <div class="feature-icon">3.</div>
        <h3>QA AI -- Review</h3>
        <p>OpenAI acts as a skeptical reviewer. Checks the delta since the last checkpoint. Raises blockers before you do.</p>
      </div>
    </div>
  </section>

  <section class="pricing-section container" id="pricing">
    <h2>Simple pricing</h2>
    <p class="sub">Flat subscription plus prepaid compute. Pay for what you use.</p>
    <div class="pricing-card">
      <div class="price">$15 <span>/ month</span></div>
      <ul class="price-features">
        <li>$3 trial credit on signup</li>
        <li>Prepaid wallet -- top up any amount ($10 minimum)</li>
        <li>Full pipeline access (Input + Build + QA + UAT)</li>
        <li>Cost cap per run -- never over-spend</li>
        <li>Desktop app + web dashboard</li>
        <li>Cancel any time</li>
      </ul>
      <a href="signup.html" class="btn btn-primary" style="width:100%;text-align:center;">Start free trial</a>
    </div>
  </section>

  <footer>
    <p>Agentic Assembly Line -- Built by Joseph Childree</p>
  </footer>
</body>
</html>
```

- [ ] **Step 2:** Commit.

```bash
git add web/index.html
git commit -m "feat(web): landing page -- hero, features, pricing"
```

---

## Task 3: `web/signup.html` + Auth0 PKCE login

**Files:**
- Create: `web/signup.html`
- Create: `web/app.js` (Auth0 helpers -- shared by signup + dashboard)

- [ ] **Step 1:** Create `web/app.js`:

```js
const AUTH0_DOMAIN = window.AAL_CONFIG?.auth0Domain || '';
const AUTH0_CLIENT_ID = window.AAL_CONFIG?.auth0ClientId || '';
const AUTH0_AUDIENCE = window.AAL_CONFIG?.auth0Audience || '';
const API_BASE = window.AAL_CONFIG?.apiBase || '';

function generateRandom(len) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function sha256(plain) {
  const enc = new TextEncoder().encode(plain);
  const hash = await crypto.subtle.digest('SHA-256', enc);
  return btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function startLogin() {
  const verifier = generateRandom(64);
  const challenge = await sha256(verifier);
  const state = generateRandom(16);
  sessionStorage.setItem('pkce_verifier', verifier);
  sessionStorage.setItem('pkce_state', state);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: AUTH0_CLIENT_ID,
    redirect_uri: window.location.origin + '/web/callback.html',
    scope: 'openid profile email offline_access',
    audience: AUTH0_AUDIENCE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  window.location.href = 'https://' + AUTH0_DOMAIN + '/authorize?' + params.toString();
}

async function exchangeCode(code) {
  const verifier = sessionStorage.getItem('pkce_verifier');
  const res = await fetch(API_BASE + '/auth/callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, codeVerifier: verifier }),
  });
  if (!res.ok) throw new Error('Token exchange failed: ' + res.status);
  return res.json();
}

function saveTokens(tokens) {
  localStorage.setItem('aal_access_token', tokens.accessToken);
  localStorage.setItem('aal_refresh_token', tokens.refreshToken || '');
  localStorage.setItem('aal_expires_at', String(tokens.expiresAt));
}

function getAccessToken() {
  const exp = parseInt(localStorage.getItem('aal_expires_at') || '0', 10);
  if (Date.now() > exp - 60000) return null;
  return localStorage.getItem('aal_access_token');
}

function requireAuth() {
  const token = getAccessToken();
  if (!token) { window.location.href = 'signup.html'; return null; }
  return token;
}

async function apiFetch(path, opts = {}) {
  const token = requireAuth();
  if (!token) return null;
  const res = await fetch(API_BASE + path, {
    ...opts,
    headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (res.status === 401) { window.location.href = 'signup.html'; return null; }
  return res.json();
}
```

- [ ] **Step 2:** Create `web/signup.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Sign Up -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <nav class="container">
    <a href="index.html" class="nav-brand">AAL</a>
  </nav>
  <div class="container" style="max-width:480px;margin-top:80px;">
    <div class="card">
      <h2>Create your account</h2>
      <p style="font-size:14px;color:var(--text-2);margin-bottom:24px;">
        Sign up with Google. You get $3 trial credit on first login.
      </p>
      <button class="btn btn-primary" style="width:100%;" id="loginBtn">
        Continue with Google
      </button>
      <p style="font-size:12px;color:var(--muted);margin-top:16px;text-align:center;">
        Already have an account? <a href="signup.html">Log in</a>
      </p>
    </div>
  </div>
  <script>
    window.AAL_CONFIG = {
      auth0Domain: document.currentScript.getAttribute('data-auth0-domain') || '',
      auth0ClientId: document.currentScript.getAttribute('data-client-id') || '',
      auth0Audience: document.currentScript.getAttribute('data-audience') || '',
      apiBase: document.currentScript.getAttribute('data-api-base') || '',
    };
  </script>
  <script src="app.js"></script>
  <script>
    document.getElementById('loginBtn').addEventListener('click', startLogin);
    const token = getAccessToken();
    if (token) window.location.href = 'dashboard.html';
  </script>
</body>
</html>
```

- [ ] **Step 3:** Create `web/callback.html` -- Auth0 redirects here after login:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Signing in...</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div class="container" style="margin-top:80px;text-align:center;">
    <p style="color:var(--text-2);">Completing sign-in...</p>
  </div>
  <script>
    window.AAL_CONFIG = {
      auth0Domain: '',
      auth0ClientId: '',
      auth0Audience: '',
      apiBase: '',
    };
  </script>
  <script src="app.js"></script>
  <script>
    (async function () {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const state = params.get('state');
      const saved = sessionStorage.getItem('pkce_state');

      if (!code || state !== saved) {
        document.querySelector('p').textContent = 'Sign-in failed. State mismatch.';
        return;
      }

      try {
        const tokens = await exchangeCode(code);
        saveTokens(tokens);
        window.location.href = 'dashboard.html';
      } catch (err) {
        document.querySelector('p').textContent = 'Sign-in failed: ' + err.message;
      }
    })();
  </script>
</body>
</html>
```

- [ ] **Step 4:** Commit.

```bash
git add web/signup.html web/callback.html web/app.js
git commit -m "feat(web): signup.html Auth0 PKCE flow + callback handler"
```

---

## Task 4: `web/dashboard.html` -- balance, runs, new run form

**Files:**
- Create: `web/dashboard.html`

- [ ] **Step 1:** Create `web/dashboard.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Dashboard -- Agentic Assembly Line</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <nav class="container">
    <a href="index.html" class="nav-brand">AAL</a>
    <div class="nav-links">
      <span id="userEmail" style="font-size:13px;color:var(--muted);"></span>
      <button class="btn btn-outline" id="logoutBtn" style="padding:6px 14px;font-size:13px;">Log out</button>
    </div>
  </nav>

  <main class="container" style="padding-top:32px;">
    <div id="alertBox" class="hidden"></div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:20px;">
      <div class="card">
        <p class="section-label">Wallet Balance</p>
        <div class="balance-display" id="balance">$-.--</div>
        <p class="balance-sub" id="runsRemaining"></p>
        <button class="btn btn-accent" id="topupBtn" style="margin-top:16px;">Top Up</button>
      </div>
      <div class="card">
        <p class="section-label">Start a Run</p>
        <div class="form-group">
          <label>Project slug</label>
          <input type="text" id="slugInput" placeholder="my-feature-123">
        </div>
        <div class="form-group">
          <label>Cost cap (USD)</label>
          <input type="number" id="capInput" value="2.00" min="0.10" step="0.10">
        </div>
        <button class="btn btn-primary" id="startRunBtn" style="width:100%;">Start Run</button>
      </div>
    </div>

    <div class="card">
      <h2>Run History</h2>
      <table>
        <thead>
          <tr>
            <th>Run ID</th>
            <th>State</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody id="runsTable">
          <tr><td colspan="3" style="color:var(--muted);text-align:center;">Loading...</td></tr>
        </tbody>
      </table>
    </div>
  </main>

  <script>
    window.AAL_CONFIG = {
      auth0Domain: '',
      auth0ClientId: '',
      auth0Audience: '',
      apiBase: '',
    };
  </script>
  <script src="app.js"></script>
  <script>
    (async function () {
      if (!requireAuth()) return;

      function showAlert(msg, type) {
        const box = document.getElementById('alertBox');
        box.className = 'alert alert-' + type;
        box.textContent = msg;
      }

      document.getElementById('logoutBtn').addEventListener('click', () => {
        localStorage.removeItem('aal_access_token');
        localStorage.removeItem('aal_refresh_token');
        localStorage.removeItem('aal_expires_at');
        window.location.href = 'index.html';
      });

      const runs = await apiFetch('/runs');
      const tbody = document.getElementById('runsTable');
      if (runs && runs.length > 0) {
        tbody.innerHTML = runs.map(r => {
          const badge = 'status-' + (r.state || 'unknown');
          const cost = r.totalUsd != null ? '$' + r.totalUsd.toFixed(3) : '--';
          return '<tr><td style="font-family:monospace;font-size:11px;">' + r.runId + '</td>' +
            '<td><span class="status-badge ' + badge + '">' + (r.state || 'unknown') + '</span></td>' +
            '<td>' + cost + '</td></tr>';
        }).join('');
      } else if (runs) {
        tbody.innerHTML = '<tr><td colspan="3" style="color:var(--muted);text-align:center;">No runs yet. Start your first run above.</td></tr>';
      }

      document.getElementById('topupBtn').addEventListener('click', async () => {
        const res = await apiFetch('/topup', {
          method: 'POST',
          body: JSON.stringify({ amountUsd: 10 }),
        });
        if (res && res.checkoutUrl) {
          window.open(res.checkoutUrl, '_blank');
        } else if (res && !res.ok) {
          showAlert(res.error || 'Top-up failed.', 'error');
        }
      });

      document.getElementById('startRunBtn').addEventListener('click', async () => {
        const slug = document.getElementById('slugInput').value.trim();
        const cap = parseFloat(document.getElementById('capInput').value);
        if (!slug) { showAlert('Project slug is required.', 'error'); return; }
        if (isNaN(cap) || cap < 0.10) { showAlert('Cap must be at least $0.10.', 'error'); return; }
        const res = await apiFetch('/runs/start', {
          method: 'POST',
          body: JSON.stringify({ slug, capUsd: cap }),
        });
        if (res && res.runId) {
          showAlert('Run ' + res.runId + ' started. Refresh to see it in the list.', 'success');
        } else {
          showAlert((res && res.error) || 'Failed to start run.', 'error');
        }
      });
    })();
  </script>
</body>
</html>
```

- [ ] **Step 2:** Commit.

```bash
git add web/dashboard.html
git commit -m "feat(web): dashboard.html -- balance, run history, new run form, top-up"
```

---

## Task 5: Wire `AAL_CONFIG` at runtime

The `window.AAL_CONFIG` object is set inline in each HTML file but left with empty strings
above. In production, Express serves the files and can inject config via a `/web/config.js`
route that the pages load. Add this to `server/index.js` (append after the static serve
block from Plan 04):

**Files:**
- Modify: `server/index.js`

- [ ] **Step 1:** Add after the static file serve block:

```js
app.get('/web/config.js', (req, res) => {
  res.type('application/javascript');
  res.send(
    'window.AAL_CONFIG = ' + JSON.stringify({
      auth0Domain: process.env.AUTH0_DOMAIN || '',
      auth0ClientId: process.env.AUTH0_CLIENT_ID || '',
      auth0Audience: process.env.AUTH0_AUDIENCE || '',
      apiBase: process.env.APP_BASE_URL || '',
    }) + ';'
  );
});
```

- [ ] **Step 2:** In each HTML file (`signup.html`, `callback.html`, `dashboard.html`), add
  a `<script src="/web/config.js"></script>` tag BEFORE the inline `window.AAL_CONFIG = {}`
  block. When `config.js` loads first, it populates the real values; the inline block is then
  overwritten. When serving as plain files (dev), `config.js` 404s silently and the inline
  empty-string block is used -- developers set values manually.

- [ ] **Step 3:** Commit.

```bash
git add server/index.js web/signup.html web/callback.html web/dashboard.html
git commit -m "feat(web): inject Auth0 + API config from server at runtime"
```

---

## Verification

```bash
node server/index.js
```

Open `http://localhost:3000/web/index.html`. Confirm:
1. Landing page renders without JS errors in console.
2. "Get Started" leads to `signup.html` -- Google OAuth button present.
3. After Auth0 test login (use test tenant from Plan 04), redirected to `dashboard.html`.
4. Dashboard shows balance (`$-.--` or real value) and run history table.
5. Top Up button sends `POST /topup` and opens Stripe URL in new tab.
6. Start Run form sends `POST /runs/start` (may return 404 if that route not yet added --
   acceptable; verify the request goes out with correct JWT header).

## Self-Review

- [ ] `generateRandom` and `sha256` use Web Crypto API -- no external lib for PKCE.
- [ ] `pkce_verifier` stored in `sessionStorage`, not `localStorage` -- cleared on tab close.
- [ ] State parameter verified in `callback.html` before exchanging code.
- [ ] `requireAuth()` redirects to `signup.html` on missing/expired token -- no silent 401s.
- [ ] `window.AAL_CONFIG` populated from server-injected `config.js` -- no client secrets
  in static files.
- [ ] No em-dash or smart quote in any file.
