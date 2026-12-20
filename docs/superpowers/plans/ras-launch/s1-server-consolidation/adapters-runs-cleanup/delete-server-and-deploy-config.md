# Delete server/ and Ship Single-Backend Deploy Config Implementation Plan

> OVERRIDE (wave 5, owner): production is a Raspberry Pi + Cloudflare Tunnel; the infra plan (s4) owns Dockerfile, docker-compose and CI, so here ONLY: delete `server/` (index.js, alerts.js, list-runs.js, auth.js, render.yaml and their remaining tests), remove references in package.json scripts, `vite.web.config.js`, .gitignore, `.projects/state.local.json` (only if tracked by git; otherwise leave and report), and docs; do NOT rewrite the Dockerfile or create render.yaml (s4 does). Verify nothing imports server/ before deleting (grep), and run the full suite. Note: `orchestrator/snapshot.js` is still imported by services.js; leave it (runs-repository retirement is deferred).

> For agentic workers: execute task by task. Steps use checkbox (`- [ ]`) syntax. Run every command from `E:\repos\AALS` (PowerShell 7 shown). ASCII only in every file you write. Do not run `git rm -r` (recursive deletes are blocked by auto mode; delete the listed files by name).

**Goal:** Make `orchestrator/server.js` the only backend: delete the legacy `server/` tree after the edge-port plan has ported its behavior, repoint the start script, Dockerfile, docker-compose, and Vite web outDir away from `server/`, and add a root `render.yaml` that boots the canonical server with `/health` as its health check.

**Architecture:** Config-as-tests. A new Jest file `orchestrator/test/no-server-dir.test.js` is written first and fails (red). Then the deletions and config edits make it pass (green). The test pins the backend contract (no `server/` tree, no requires of it, `start` script, Dockerfile COPY set and CMD, root `render.yaml` env contract) so later plans cannot silently reintroduce a second server.

**Tech stack:** Node 20, Jest 29.7 (`npx jest <path>`), js-yaml (existing dependency), Docker (node:20-alpine), Render blueprint YAML.

**Branch:** `feat/s1-delete-server-deploy-config` created from `feat/ouroboros-console`. Never commit to `main`.

---

## Seam contracts

### Inputs (must already be merged; verified in Task 0)

| From | Contract this plan relies on |
|------|------------------------------|
| Edge-port plan (S1 sibling, `s1-server-consolidation/`) | `orchestrator/jwt-verify.js` verifies Auth0 RS256 tokens via JWKS (contains `RS256` and `jwks`). `orchestrator/server.js` handles `GET /health` (exact path string `'/health'`). `orchestrator/server.js` serves the static web root (the directory is `web`, resolved from the repo root). The Auth0 code-exchange and refresh calls (`exchangeCode`, `refreshAccessToken`, formerly `server/auth.js`) and `/auth/callback`, `/auth/refresh` are reachable through the orchestrator server. |
| Adapter-factory plan and run-wiring plan | They only change `orchestrator/` and `adapters/` internals. They must not re-add any `require` of `server/`. This plan's test enforces that. |

If any Task 0 gate fails, STOP and report which input is absent. Do not port server behavior in this plan.

### Outputs (other plans consume)

| To | Contract provided |
|----|-------------------|
| s2 security hardening | `orchestrator/server.js` is the only server. `server/index.js` is gone, so no test may `require('../server')`. (The s2 plan currently has a `require('../server')` line in one test sketch; s2 must use `require('../orchestrator/server')` instead.) `Dockerfile` and `docker-compose.yml` no longer carry `JWT_SECRET` or `JWT_ALG`. |
| s3 Neon/Postgres | Env var names `AAL_RUNS_DIR` and `AAL_TENANT_STORE` remain the tenant-store knobs until s3 replaces them. `render.yaml` has the env list s3 extends with `DATABASE_URL`. |
| s4 deploy-infra | Root `render.yaml` exists (created here, not by `git mv`). s4 must edit the root file, not `git mv server/render.yaml` (that source is deleted by this plan). s4 also rewrites the Dockerfile to multi-stage; its `COPY --from=web-build /build/server/public` lines must be replaced with `web/` handling. s4 must update `orchestrator/test/no-server-dir.test.js` Dockerfile assertions if it changes COPY lines. |
| s5 web client | Static root is `web/` (tracked files, served today). The Vite build (`npm run build:web`) now writes to `dist/web` (gitignored), never into `web/` or `server/`. If s5 decides the Vite build output is served, s5 changes `AAL_STATIC_DIR` and the Dockerfile. |
| s6 desktop | No direct dependency. |

---

## Files

Create:
- `orchestrator/test/no-server-dir.test.js`
- `render.yaml` (repo root)

Modify:
- `package.json` (add `start` script)
- `Dockerfile` (full rewrite)
- `docker-compose.yml` (api `environment` block only)
- `vite.web.config.js` (`build.outDir` only)
- `.gitignore` (append `dist/` if not already ignored)

Delete (by name, no recursive delete):
- `server/index.js`
- `server/auth.js`
- `server/alerts.js`
- `server/list-runs.js`
- `server/alerts.test.js`
- `server/list-runs.test.js`
- `server/render.yaml`

Not touched on purpose: `jest.config.*` (none exists; the `jest` block in `package.json` has only a `transform` key, so no `roots` or `testMatch` entry for `server/` exists to remove). `.projects/state.local.json` line 90 references `node server/index.js`; if `git ls-files .projects/state.local.json` prints that path, change that `start_command` value to `node orchestrator/server.js` in Task 9, otherwise leave it.

---

## Task 0: Branch and input gates

- [ ] **Step 1: Create the feature branch**

```powershell
git switch -c feat/s1-delete-server-deploy-config
git status --short
```

Expected: `Switched to a new branch 'feat/s1-delete-server-deploy-config'`. `git status --short` shows only the pre-existing `M .claude/settings.json` and untracked `docs/superpowers/` entries. Nothing under `server/` or `orchestrator/` is modified.

- [ ] **Step 2: Gate 1 - edge-port JWKS/RS256 verifier present**

```powershell
Select-String -Path orchestrator/jwt-verify.js -Pattern 'RS256' | Measure-Object | Select-Object -ExpandProperty Count
Select-String -Path orchestrator/jwt-verify.js,orchestrator/server.js -Pattern 'jwks' | Measure-Object | Select-Object -ExpandProperty Count
```

Expected: both counts are `1` or greater. If the first count is `0`, STOP (edge-port Auth0 RS256 not ported).

- [ ] **Step 3: Gate 2 - canonical /health route present**

```powershell
Select-String -Path orchestrator/server.js -Pattern "'/health'" | Measure-Object | Select-Object -ExpandProperty Count
```

Expected: `1` or greater. If `0`, STOP.

- [ ] **Step 4: Gate 3 - static root is web/**

```powershell
Select-String -Path orchestrator/server.js -Pattern "'web'|/web|AAL_STATIC_DIR" | ForEach-Object { $_.Line.Trim() }
```

Expected: at least one line resolving the static root to `web` (for example `path.join(__dirname, '..', 'web')`). If the root resolves to `server/public` or any other `server/` path, STOP: that directory is deleted by this plan and the static root must be moved first.

- [ ] **Step 5: Gate 4 - no runtime require of directories this plan drops**

```powershell
Select-String -Path orchestrator/*.js,adapters/*.js,config/*.js,schemas/*.js -Pattern "require\(['""]\.\./(scripts|hooks|server|app|cli)" | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }
```

Expected: no output. Interpretation:
- Hits under `hooks` or `scripts`: add `COPY hooks ./hooks` or `COPY scripts ./scripts` to the Dockerfile in Task 6, and add the same directory to the Dockerfile test's required list in Task 2.
- Hits under `server` or `app` or `cli`: STOP (a runtime dependency on a deleted or out-of-scope tree).

- [ ] **Step 6: Gate 5 - env var inventory for render.yaml**

```powershell
Select-String -Path orchestrator/server.js -Pattern 'env\.[A-Z_0-9]+|process\.env\.[A-Z_0-9]+' -AllMatches | ForEach-Object { $_.Matches.Value } | Sort-Object -Unique
```

Expected: a list that includes at least `AAL_RUNS_DIR`, `AAL_TENANT_STORE`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `AAL_MIN_TOPUP_USD`. Any key in this list that is not `PORT` and is not in the Task 5 `render.yaml` list must be added to that list (plain `value:` if non-secret, `sync: false` if secret) and to `REQUIRED_KEYS` in Task 2. Record the decision in the commit message.

- [ ] **Step 7: Confirm no old-server files have uncommitted edits**

```powershell
git status --short -- server
```

Expected: no output (no modified or untracked files under `server/`). If there is output, STOP and ask the owner whether to keep those edits.

---

## Task 1: Baseline test run

- [ ] **Step 1: Run the full suite before changes**

```powershell
npm test 2>&1 | Select-Object -Last 6
```

Expected: a summary line of the form `Tests:       N passed, N total` with zero failures. Record N as the baseline. If any suite fails before any change, STOP and report the failing suite names; do not proceed on a red baseline.

---

## Task 2: Write the failing contract test (red)

- [ ] **Step 1: Create the test file**

Create `orchestrator/test/no-server-dir.test.js` with exactly this content:

```javascript
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..', '..');
const SELF = 'orchestrator/test/no-server-dir.test.js';
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const SECRET_KEYS = [
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'AUTH0_CLIENT_SECRET',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'SENTRY_DSN',
];
const REQUIRED_KEYS = [
  ...SECRET_KEYS,
  'AUTH0_DOMAIN',
  'AUTH0_AUDIENCE',
  'APP_BASE_URL',
  'AAL_RUNS_DIR',
  'AAL_TENANT_STORE',
];

describe('single canonical backend', () => {
  test('server/ directory no longer exists', () => {
    expect(fs.existsSync(path.join(ROOT, 'server'))).toBe(false);
  });

  test('no tracked JS file requires the deleted server/ tree', () => {
    const files = execFileSync('git', ['ls-files', '*.js'], { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && f !== SELF);
    const offenders = files.filter((f) =>
      /(\.\.\/|\.\/)server(\/|['"])/.test(fs.readFileSync(path.join(ROOT, f), 'utf8'))
    );
    expect(offenders).toEqual([]);
  });

  test('package.json start and server scripts run orchestrator/server.js', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.scripts.start).toBe('node orchestrator/server.js');
    expect(pkg.scripts.server).toBe('node orchestrator/server.js');
  });

  test('Dockerfile copies only canonical sources and boots the canonical server', () => {
    const df = read('Dockerfile');
    for (const line of [
      'COPY adapters ./adapters',
      'COPY config ./config',
      'COPY orchestrator ./orchestrator',
      'COPY schemas ./schemas',
      'COPY web ./web',
    ]) {
      expect(df).toContain(line);
    }
    expect(df).not.toMatch(/\bserver\b/);
    expect(df).toContain('CMD ["node", "orchestrator/server.js"]');
  });

  test('root render.yaml boots canonical server with /health and the full env contract', () => {
    const svc = yaml.load(read('render.yaml')).services[0];
    expect(svc.startCommand).toBe('node orchestrator/server.js');
    expect(svc.healthCheckPath).toBe('/health');
    const byKey = Object.fromEntries(svc.envVars.map((v) => [v.key, v]));
    for (const key of REQUIRED_KEYS) expect(byKey[key]).toBeDefined();
    for (const key of SECRET_KEYS) expect(byKey[key].sync).toBe(false);
    expect(byKey.AAL_ADAPTERS).toBeUndefined();
    expect(fs.existsSync(path.join(ROOT, 'server', 'render.yaml'))).toBe(false);
  });
});
```

Note: the regex in the second test matches the literal text `./server` or `../server` in a require or path; it intentionally does not match `orchestrator/server.js` itself because that file never contains those strings.

- [ ] **Step 2: Run the new test and confirm it fails for the right reasons**

```powershell
npx jest orchestrator/test/no-server-dir.test.js 2>&1 | Select-Object -Last 40
```

Expected output (red):

```
Tests:       4 failed, 1 passed, 5 total
```

Failing: `server/ directory no longer exists`, `package.json start and server scripts...`, `Dockerfile copies only...`, `root render.yaml boots...` (the last fails with `ENOENT` on `render.yaml`). Passing: `no tracked JS file requires the deleted server/ tree` (already true today). If the counts differ, STOP and inspect before changing anything.

- [ ] **Step 3: Commit the red test**

```powershell
git add -- orchestrator/test/no-server-dir.test.js
git commit -m "test(s1): pin single-backend contract (red)" -m "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

Expected: commit created with one file changed.

---

## Task 3: Delete the legacy server/ tree

- [ ] **Step 1: Remove the seven tracked files by name**

```powershell
git rm -- server/index.js server/auth.js server/alerts.js server/list-runs.js server/alerts.test.js server/list-runs.test.js server/render.yaml
```

Expected: seven lines of the form `rm 'server/...'`.

- [ ] **Step 2: Confirm the directory is gone**

```powershell
Test-Path server
```

Expected: `False`. If `True`, list what remains with `Get-ChildItem -Force server` and STOP; do not delete untracked content without asking the owner.

- [ ] **Step 3: Confirm nothing in the repo still requires the tree**

```powershell
Select-String -Path (git ls-files '*.js') -Pattern "(\.\./|\./)server(/|['""])" | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }
```

Expected: no output. Any hit is a missed require: fix it to point at `orchestrator/` (for example `require('../orchestrator/jwt-verify')` from a root file) and re-run.

- [ ] **Step 4: Commit the deletion**

```powershell
git commit -m "chore(s1): delete legacy server/ tree" -m "Behavior ported to orchestrator/server.js by the edge-port plan. Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
```

Note: this commit leaves the red test failing until Tasks 4 to 7 land; that is intended and each later task is verified individually. If you need every commit green, squash Tasks 3 to 7 before pushing.

---

## Task 4: Start script

- [ ] **Step 1: Add the start script**

Use the Edit tool on `package.json`:

- old_string:
```
  "scripts": {
    "test": "jest",
```
- new_string:
```
  "scripts": {
    "start": "node orchestrator/server.js",
    "test": "jest",
```

Keep the existing `"server"` entry (it already reads `node orchestrator/server.js`).

- [ ] **Step 2: Validate JSON and the script value**

```powershell
node -e "const p=require('./package.json'); console.log(p.scripts.start, '|', p.scripts.server)"
```

Expected: `node orchestrator/server.js | node orchestrator/server.js`.

- [ ] **Step 3: Confirm jest has no server/ roots**

```powershell
Test-Path jest.config.js, jest.config.cjs, jest.config.mjs, jest.config.ts
Select-String -Path package.json -Pattern 'roots|testMatch|server' | Measure-Object | Select-Object -ExpandProperty Count
```

Expected: four `False` values, and count `0`.

---

## Task 5: Root render.yaml

- [ ] **Step 1: Create render.yaml at the repo root**

Create `render.yaml` with exactly this content:

```yaml
services:
  - type: web
    name: aal-server
    runtime: node
    plan: starter
    buildCommand: npm ci --omit=dev
    startCommand: node orchestrator/server.js
    healthCheckPath: /health
    envVars:
      - key: NODE_ENV
        value: production
      - key: AAL_RUNS_DIR
        value: /opt/render/project/src/runs
      - key: AAL_TENANT_STORE
        value: /opt/render/project/src/runs/tenant-store.json
      - key: APP_BASE_URL
        sync: false
      - key: AUTH0_DOMAIN
        sync: false
      - key: AUTH0_AUDIENCE
        sync: false
      - key: AUTH0_CLIENT_ID
        sync: false
      - key: AUTH0_CLIENT_SECRET
        sync: false
      - key: ANTHROPIC_API_KEY
        sync: false
      - key: GEMINI_API_KEY
        sync: false
      - key: OPENAI_API_KEY
        sync: false
      - key: STRIPE_SECRET_KEY
        sync: false
      - key: STRIPE_WEBHOOK_SECRET
        sync: false
      - key: SENTRY_DSN
        sync: false
```

Decisions recorded here:
- `buildCommand` is `npm ci --omit=dev`, not `npm run build:web`: root `package.json` has no `vite` dependency, and `web/` is tracked static content that needs no build. The old `npm install && npm run build:web` line is dropped.
- `AAL_ADAPTERS` is intentionally absent (must remain unset).
- `GATEWAY_URL`, `WALLET_SERVER_URL`, `RUNS_DIR`, `OPERATOR_SLACK_URL` from the deleted file are dropped. `RUNS_DIR` is replaced by `AAL_RUNS_DIR`. If the edge-port `/health` reads `GATEWAY_URL`, add it back as `sync: false` and add it to `REQUIRED_KEYS`.
- Render's filesystem is ephemeral. `AAL_RUNS_DIR` and `AAL_TENANT_STORE` are temporary until s3 moves the ledger to Neon. Do not treat this as durable storage.
- `PORT` is not set; Render injects it.

- [ ] **Step 2: Validate YAML and key set**

```powershell
node -e "const y=require('js-yaml'),fs=require('fs');const s=y.load(fs.readFileSync('render.yaml','utf8')).services[0];console.log(s.startCommand,'|',s.healthCheckPath,'|',s.envVars.length,'env vars')"
```

Expected: `node orchestrator/server.js | /health | 14 env vars`.

---

## Task 6: Dockerfile

- [ ] **Step 1: Replace the Dockerfile**

Write `Dockerfile` with exactly this content (if Task 0 Gate 4 added `hooks` or `scripts`, add the matching `COPY` line after `COPY config ./config`):

```dockerfile
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY adapters ./adapters
COPY config ./config
COPY orchestrator ./orchestrator
COPY schemas ./schemas
COPY web ./web

ENV PORT=8080
ENV AAL_RUNS_DIR=/data/runs
EXPOSE 8080

CMD ["node", "orchestrator/server.js"]
```

Removed: `COPY scripts`, `COPY hooks` (not needed at runtime per Gate 4), and the `AAL_TENANT_STORE` default (the code already derives it from `AAL_RUNS_DIR`, and compose sets it explicitly).

- [ ] **Step 2: Run the contract test**

```powershell
npx jest orchestrator/test/no-server-dir.test.js -t "Dockerfile" 2>&1 | Select-Object -Last 8
```

Expected: `Tests:       1 passed` (the Dockerfile test). The other tests still fail until Tasks 5 and 3 are complete; this run is only to check the Dockerfile test.

---

## Task 7: docker-compose and Vite outDir

- [ ] **Step 1: Replace the auth lines in the api service**

Use the Edit tool on `docker-compose.yml`:

- old_string:
```
      JWT_SECRET: ${JWT_SECRET:-change-me}
      JWT_ALG: ${JWT_ALG:-HS256}
```
- new_string:
```
      AUTH0_DOMAIN: ${AUTH0_DOMAIN:-}
      AUTH0_AUDIENCE: ${AUTH0_AUDIENCE:-}
      AUTH0_CLIENT_ID: ${AUTH0_CLIENT_ID:-}
      AUTH0_CLIENT_SECRET: ${AUTH0_CLIENT_SECRET:-}
      APP_BASE_URL: ${APP_BASE_URL:-http://localhost:8080}
      ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY:-}
      GEMINI_API_KEY: ${GEMINI_API_KEY:-}
      OPENAI_API_KEY: ${OPENAI_API_KEY:-}
      SENTRY_DSN: ${SENTRY_DSN:-}
```

The `change-me` default is removed on purpose (ADR-0002 section 2: no insecure JWT default). Fail-closed behavior is s2's job.

- [ ] **Step 2: Repoint Vite outDir off server/ and off web/**

Use the Edit tool on `vite.web.config.js`:

- old_string: `    outDir: '../server/public',`
- new_string: `    outDir: '../dist/web',`

Reason: `emptyOutDir: true` would wipe tracked files in `web/` if the output pointed there, and `server/` no longer exists.

- [ ] **Step 3: Ensure dist/ is gitignored**

```powershell
git check-ignore -v dist/web/index.html
```

If this prints a matching rule, nothing else to do. If it prints nothing (exit code 1), append the line `dist/` to `.gitignore` with the Edit tool (the file ends with the existing `coverage/` block; add `dist/` directly after `coverage/`), then re-run `git check-ignore -v dist/web/index.html` and expect a `.gitignore` rule in the output.

- [ ] **Step 4: Validate compose syntax**

```powershell
docker compose config --quiet; if ($LASTEXITCODE -eq 0) { "compose OK" } else { "compose FAILED" }
```

Expected: `compose OK`. If Docker is not installed, the command prints an error about `docker`; record "compose not validated (no Docker)" and continue. If it prints `compose FAILED`, read the error and fix the YAML indentation in the api block.

---

## Task 8: Full verification

- [ ] **Step 1: Contract test fully green**

```powershell
npx jest orchestrator/test/no-server-dir.test.js 2>&1 | Select-Object -Last 8
```

Expected: `Tests:       5 passed, 5 total`.

- [ ] **Step 2: Full suite green**

```powershell
npm test 2>&1 | Select-Object -Last 6
```

Expected: `Tests:       N+5 passed, N+5 total`, where N is the Task 1 baseline. Zero failures. Read the summary line; do not infer from the exit code alone.

- [ ] **Step 3: Canonical server module loads without starting a listener**

```powershell
node -e "const m=require('./orchestrator/server.js'); console.log(typeof m.createServer, typeof m.start); process.exit(0)"
```

Expected: `function function`. If the output shows `undefined`, the exports changed in the edge-port plan; STOP and report. If the process hangs, the module auto-starts a listener on import; stop it and report, because `require.main` guarding is then missing.

- [ ] **Step 4: Build web output lands outside server/ and web/**

```powershell
npm run build:web 2>&1 | Select-Object -Last 4
```

Expected: either a `vite` error `command not found` (vite is not a root dependency; record it and move on, the web build is s4/s5 scope), or `built in ...` with `dist/web/index.html` present. In both cases verify: `Test-Path server` is `False` and `Test-Path web/index.html` is `True`. If `dist/web` was created, remove it with `Remove-Item -Recurse -Force dist` (this is a gitignored build output you just created, so this specific path is allowed).

- [ ] **Step 5: Docker build and image contents (only if Docker is running)**

```powershell
docker info --format "{{.ServerVersion}}" 2>$null; if ($LASTEXITCODE -ne 0) { "docker daemon not running - skip Step 5" }
```

If the daemon is running:

```powershell
docker build -t aal-server:s1 . 2>&1 | Select-Object -Last 5
docker run --rm aal-server:s1 sh -c "ls /app; test -d /app/server && echo HAS_SERVER || echo NO_SERVER"
```

Expected: build ends with `naming to docker.io/library/aal-server:s1` (or `writing image`), and the run prints a listing containing `adapters config orchestrator package.json package-lock.json schemas web` with no `server` entry, followed by `NO_SERVER`. Any other listing is a failure.

---

## Task 9: Stray references and commit

- [ ] **Step 1: Check the stray project-state file**

```powershell
git ls-files .projects/state.local.json
```

If it prints the path, edit line 90 with the Edit tool: replace `"start_command": "node server/index.js",` with `"start_command": "node orchestrator/server.js",`. If it prints nothing, leave the file alone.

- [ ] **Step 2: Re-run the repo-wide require check and the whole suite**

```powershell
Select-String -Path (git ls-files '*.js') -Pattern "(\.\./|\./)server(/|['""])" | Measure-Object | Select-Object -ExpandProperty Count
npm test 2>&1 | Select-Object -Last 4
```

Expected: `0`, then the same green summary as Task 8 Step 2.

- [ ] **Step 3: Stage explicit files only and review**

```powershell
git add -- package.json Dockerfile docker-compose.yml vite.web.config.js .gitignore render.yaml
git status --short
git diff --cached --stat
```

Expected staged set: `package.json`, `Dockerfile`, `docker-compose.yml`, `vite.web.config.js`, `render.yaml` (new), and `.gitignore` only if Task 7 Step 3 changed it, plus `.projects/state.local.json` only if Task 9 Step 1 changed it. The seven `server/` deletions are already staged from Task 3. Nothing else.

- [ ] **Step 4: Check ASCII in every file this plan wrote**

```powershell
Select-String -Path render.yaml,Dockerfile,docker-compose.yml,package.json,orchestrator/test/no-server-dir.test.js -Pattern '[^\x00-\x7F]' | Measure-Object | Select-Object -ExpandProperty Count
```

Expected: `0`.

- [ ] **Step 5: Commit**

```powershell
git commit -m "feat(s1): single canonical backend deploy config" -m "Delete server/ tree (behavior ported to orchestrator/server.js). Add start script, root render.yaml with /health and env contract, Dockerfile COPY set without server/, compose auth vars without insecure JWT default, Vite outDir moved to dist/web. Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>"
git log --oneline -3
```

Expected: the new commit at the top of the log, following the red test commit from Task 2.

---

## Rollback

- If Task 8 fails and cannot be fixed in one pass, `git reset --soft HEAD~2` returns to the red-test commit with the deletions staged; investigate before retrying. Do not use `git reset --hard` (it would discard the deletions and config edits).
- If the edge-port plan later re-adds a `server/` file, the Task 2 test fails and that plan must be corrected, not this test.

## Done when

- `npx jest orchestrator/test/no-server-dir.test.js` reports `5 passed`.
- `npm test` is green with the baseline plus 5 tests.
- `Test-Path server` is `False`; no `.js` file references `server/`.
- `package.json` has `start` set to `node orchestrator/server.js`.
- Root `render.yaml`, `Dockerfile`, and `docker-compose.yml` match the contracts above; Docker verification (Task 8 Step 5) is recorded as passed or explicitly skipped with reason.
