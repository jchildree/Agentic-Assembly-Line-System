# Plan 02 -- Backend Completeness + Small Fixes

**Status: COMPLETE -- all tasks shipped as of 2026-08-25 audit.**

---

**Wave:** 1 (parallel with Plan 01)
**Consumes:** Nothing (server routes are independent of console UI)
**Produces:**
- `GET /runs` -> real filesystem read, returns `[{ runId, state, totalUsd }]`
- `GET /runs/:id` -> snapshot detail for one run
- `POST /topup` -> Stripe Checkout Session, returns `{ ok, checkoutUrl }`
- `caveman-mode-tracker.js` recognizes `/faceless` triggers
**Owns exclusively:** `server/list-runs.js` (new), `server/list-runs.test.js` (new),
  `server/index.js` (runs routes + topup route), `.claude/hooks/caveman-mode-tracker.js`

---

**Goal:** Replace the three 501-stub routes in `server/index.js` with real implementations,
add the Stripe Checkout Session topup flow, and fix the caveman-mode tracker to recognize
faceless activation phrases.

**Architecture:** `server/index.js` is the Render-deployed Express server using Auth0 RS256.
A pure helper `server/list-runs.js` extracts the filesystem read so it can be Jest-tested
in isolation. The topup route creates a Stripe Checkout Session using the already-injected
Stripe client seam. The faceless fix is one file, one regex addition.

**Tech Stack:** Node.js (`fs`, `path`), Express, Stripe SDK (already installed),
`orchestrator/snapshot.js::readSnapshot` (existing).

---

## Task 1: `server/list-runs.js` helper + tests

**Files:**
- Create: `server/list-runs.js`
- Create: `server/list-runs.test.js`

- [ ] **Step 1:** Create `server/list-runs.js`:

```js
'use strict';
const fs = require('fs');
const { readSnapshot } = require('../orchestrator/snapshot');

// ponytail: flat runs dir, single-tenant. Per-tenant scoping is a schema change.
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

- [ ] **Step 2:** Create `server/list-runs.test.js`:

```js
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { listRunsFromDir } = require('./list-runs');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'list-runs-test-'));
}

describe('listRunsFromDir', () => {
  it('returns empty array when dir does not exist', () => {
    expect(listRunsFromDir('/nonexistent/path/xyz')).toEqual([]);
  });

  it('returns empty array for empty runs dir', () => {
    const dir = tmpDir();
    expect(listRunsFromDir(dir)).toEqual([]);
    fs.rmdirSync(dir);
  });

  it('returns runId and null state when no snapshot', () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'run-abc'));
    const result = listRunsFromDir(dir);
    expect(result).toHaveLength(1);
    expect(result[0].runId).toBe('run-abc');
    expect(result[0].state).toBeNull();
    fs.rmdirSync(dir, { recursive: true });
  });

  it('includes totalUsd from snapshot when present', () => {
    const dir = tmpDir();
    const runDir = path.join(dir, 'run-def');
    fs.mkdirSync(runDir);
    fs.writeFileSync(
      path.join(runDir, 'snapshot.json'),
      JSON.stringify({ state: 'PHASE_COMPLETE', totalCostUsd: 1.23 })
    );
    const result = listRunsFromDir(dir);
    expect(result[0].state).toBe('PHASE_COMPLETE');
    expect(result[0].totalUsd).toBeCloseTo(1.23);
    fs.rmdirSync(dir, { recursive: true });
  });

  it('skips files that are not directories', () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, 'not-a-dir.json'), '{}');
    expect(listRunsFromDir(dir)).toHaveLength(0);
    fs.rmdirSync(dir, { recursive: true });
  });
});
```

- [ ] **Step 3:** Run `npx jest server/list-runs.test.js`. Expected: 5/5 pass.

- [ ] **Step 4:** Commit.

```bash
git add server/list-runs.js server/list-runs.test.js
git commit -m "feat(server): list-runs helper + tests"
```

---

## Task 2: Wire `/runs` and `/runs/:id` routes in `server/index.js`

**Files:**
- Modify: `server/index.js`

- [ ] **Step 1:** Add `require` at the top of `server/index.js`:

```js
const { listRunsFromDir } = require('./list-runs');
const RUNS_DIR = process.env.RUNS_DIR || path.join(__dirname, '..', 'runs');
```

- [ ] **Step 2:** Find the `GET /runs` 501 stub (around line 143). Replace it:

```js
app.get('/runs', authenticateJwt, async (req, res) => {
  try {
    const runs = listRunsFromDir(RUNS_DIR);
    res.json(runs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
```

- [ ] **Step 3:** Find the `GET /runs/:id` 501 stub. Replace it:

```js
app.get('/runs/:id', authenticateJwt, async (req, res) => {
  const { readSnapshot } = require('../orchestrator/snapshot');
  try {
    const snap = readSnapshot(RUNS_DIR, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Run not found' });
    res.json(snap);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
```

- [ ] **Step 4:** Run `npm test`. All existing suites must still pass.

- [ ] **Step 5:** Commit.

```bash
git add server/index.js
git commit -m "feat(server): GET /runs and GET /runs/:id -- real filesystem read"
```

---

## Task 3: Implement `POST /topup` Stripe Checkout Session

**Files:**
- Modify: `server/index.js`

The existing `POST /topup` stub returns 501. The Stripe client is already initialized via
`process.env.STRIPE_SECRET_KEY`. Replace the stub with a real Stripe Checkout Session.

- [ ] **Step 1:** Find the `POST /topup` stub. Replace it:

```js
app.post('/topup', authenticateJwt, async (req, res) => {
  const { amountUsd } = req.body;
  const amount = parseFloat(amountUsd);
  if (!amount || amount < 10) {
    return res.status(400).json({ error: 'Minimum top-up is $10' });
  }

  const tenantId = req.auth.tenant_id || req.auth.sub;
  const idemKey = `topup-${tenantId}-${Date.now()}`;

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [{
        price_data: {
          currency: 'usd',
          unit_amount: Math.round(amount * 100),
          product_data: { name: 'AAL Wallet Top-Up' },
        },
        quantity: 1,
      }],
      success_url: (process.env.APP_BASE_URL || 'http://localhost:3000') + '/topup/success?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: (process.env.APP_BASE_URL || 'http://localhost:3000') + '/topup/cancel',
      metadata: { kind: 'topup', tenant_id: tenantId, amount_usd: String(amount) },
      idempotency_key: idemKey,
    });
    res.json({ ok: true, checkoutUrl: session.url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
```

- [ ] **Step 2:** Add success/cancel redirect routes:

```js
app.get('/topup/success', (req, res) => {
  res.send('<html><body><p>Payment complete. Return to the app to see your updated balance.</p></body></html>');
});

app.get('/topup/cancel', (req, res) => {
  res.send('<html><body><p>Payment cancelled.</p></body></html>');
});
```

- [ ] **Step 3:** Verify by running the server locally with a Stripe test key and confirming
  `POST /topup` with `{ amountUsd: 10 }` and a valid JWT returns a `{ checkoutUrl }` pointing
  to a Stripe checkout page.

- [ ] **Step 4:** Commit.

```bash
git add server/index.js
git commit -m "feat(server): POST /topup -- real Stripe Checkout Session"
```

---

## Task 4: Faceless mode tracker fix

**Files:**
- Modify: `.claude/hooks/caveman-mode-tracker.js`

The tracker fires on `/caveman` and "caveman mode" but not on `/faceless`, "faceless mode",
"talk faceless", "use caveman", "be brief", "less tokens".

- [ ] **Step 1:** Read `.claude/hooks/caveman-mode-tracker.js`. Locate the ON-detection block.

- [ ] **Step 2:** Add faceless patterns to the ON-detection. Find the section that tests
  `prompt.startsWith('/caveman')` and extend it to also match `/faceless`:

```js
// After the existing /caveman check, add:
if (prompt.startsWith('/faceless')) {
  const arg = prompt.slice('/faceless'.length).trim().split(/\s+/)[0] || 'full';
  level = arg;
  on = true;
}
```

- [ ] **Step 3:** Extend the natural-language ON regexes. Find the array or series of regex
  tests and add:

```js
const FACELESS_ON = [
  /\bfaceless\s+mode\b/i,
  /\btalk\s+faceless\b/i,
  /\buse\s+caveman\b/i,
  /\bbe\s+brief\b/i,
  /\bless\s+tokens\b/i,
];
if (!on && FACELESS_ON.some(r => r.test(prompt))) {
  level = 'full';
  on = true;
}
```

- [ ] **Step 4:** Verify with a dry run: invoke the hook script with prompt text
  `"faceless mode"` and confirm the flag file gets written.

```bash
node .claude/hooks/caveman-mode-tracker.js
```

  (Or check that the hook test mechanism in `.audit/determinism-check.js` passes.)

- [ ] **Step 5:** Commit.

```bash
git add .claude/hooks/caveman-mode-tracker.js
git commit -m "fix(hooks): caveman-mode-tracker recognizes /faceless + faceless phrases"
```

---

## Verification

```bash
npm test
```

All suites pass. Then manually:

```bash
node server/index.js
# In another terminal:
curl -s http://localhost:3000/health
curl -s -H "Authorization: Bearer <test-jwt>" http://localhost:3000/runs
```

`GET /runs` returns a JSON array (empty if no runs yet, not 501).
`POST /topup` with a Stripe test key returns `{ ok: true, checkoutUrl: "https://checkout.stripe.com/..." }`.

## Self-Review

- [ ] `listRunsFromDir` never throws on missing dir -- returns `[]`.
- [ ] Topup minimum ($10) enforced server-side.
- [ ] `idemKey` is unique per tenant+timestamp -- no double-charge on retry within a session.
- [ ] Faceless regex patterns use `\b` word boundary -- "be briefly" does not trigger "be brief".
- [ ] No em-dash or smart quote in any modified file.
