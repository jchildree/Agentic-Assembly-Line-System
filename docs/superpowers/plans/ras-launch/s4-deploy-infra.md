# S4 Deploy and Infra Implementation Plan

> OVERRIDE (wave 5, owner): production target is a RASPBERRY PI behind a Cloudflare Tunnel (cloudflared) at https://api.greensidegaming.org, not Render. Render is optional/secondary: keep one root `render.yaml` only if the plan already creates it, do not invest more.
> 1. Docker image must build for linux/arm64 (and amd64): multi-stage, node:20 slim/alpine arm64-safe, non-root, HEALTHCHECK, includes `web/`, `orchestrator`, `adapters`, `config`, `schemas`, `scripts`, `hooks`, `app` NOT included; .dockerignore. Check for native deps that break on arm64.
> 2. Pi runbook (docs/deploy/pi-cloudflare.md): install docker, compose file for the Pi (`infra/docker-compose.pi.yml`) binding the container port to 127.0.0.1 ONLY so the origin is reachable solely through the tunnel (required: the server trusts CF-Connecting-IP when AAL_TRUST_PROXY=cloudflare), cloudflared tunnel config for api.greensidegaming.org -> http://localhost:8080, restart policies, persistent volumes for RUNS_DIR and RELEASES_DIR on the Pi disk, run `npm run db:migrate` against Neon DATABASE_URL on deploy, log rotation, backup note for runs/ and Neon, firewall (ufw deny incoming except ssh).
> 3. Production env list (document in .env.example and runbook): NODE_ENV=production, PORT, DATABASE_URL (Neon, pooled, sslmode=require), STORAGE_BACKEND=postgres, JWT_SECRET or AUTH0_DOMAIN+AUTH0_AUDIENCE, AUTH0_CLIENT_ID/SECRET, AAL_TRUST_PROXY=cloudflare, AAL_CORS_ORIGINS, APP_BASE_URL=https://api.greensidegaming.org, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY, AAL_MARGIN_MULTIPLIER=1.15, RELEASES_DIR, SENTRY_DSN.
> 4. Cloudflare notes: tunnel instead of port forwarding, TLS mode Full, WAF/rate rules, cache rules already in config/cloudflare (from A4), real client IP header.
> 5. CI: add web build/static check, validate:* scripts, scripts/secret-scan.js, jest with a Postgres service container, and a docker buildx arm64 build (no push). Do NOT add a deploy-on-push step.
> 6. Money module orchestrator/money-math.js; do not touch application code except what the plan lists.

> For agentic workers: execute task by task. Steps use checkbox (`- [ ]`) syntax. Run every command from `E:\repos\AALS` (PowerShell 7 shown). ASCII only in every file you write.

**Goal:** Make `orchestrator/server.js` deployable as one portable Docker image (Render, or Docker behind Cloudflare, on greensidegaming.org) with a verified web build, non-root runtime, healthcheck, Neon-aware config, Sentry, expanded CI, and a written deploy runbook.

**Architecture:** One multi-stage Dockerfile (web-build stage, then runtime stage). Config-as-tests: `orchestrator/test/deploy-config.test.js` pins the Dockerfile / compose / render.yaml / CI contracts so drift fails `npm test`. Observability is a small injectable module (`orchestrator/observability.js`). Health verification is a reusable script (`scripts/smoke-health.js`) used by CI and the runbook.

**Tech stack:** Docker (node:20-alpine, su-exec), Render blueprint, GitHub Actions, Jest 29, js-yaml (already a dependency), @sentry/node (already a dependency), Vite 5 + @vitejs/plugin-react.

**Branch:** `feat/s4-deploy-infra` (create from the current integration branch; never work on `main`).

---

## Seam contracts

### Inputs (must already be merged; verified in Task 0)

| From | Contract this plan relies on |
|------|------------------------------|
| s1 (server consolidation) | `orchestrator/server.js` is the only server; `server/index.js` is deleted. `GET /health` returns JSON `{ ok: true, version: <string>, gateway: 'up'/'down'/'unconfigured', db: 'up'/'down'/'unconfigured' }` with HTTP 200 when ok and 503 when `db` is `down`. Static web files are served from env `AAL_STATIC_DIR` (default `server/public`, the Vite outDir). Stripe webhook path is `/stripe/webhook`. `createServer(deps)` and `start(env)` remain exported from `orchestrator/server.js`. |
| s2 (security) | Production fails closed without Auth0 (or JWT) config. The rate limiter resolves the client IP from the `CF-Connecting-IP` header only when env `AAL_TRUST_PROXY=cloudflare`; otherwise it uses the socket address. |
| s3 (Neon) | Env `DATABASE_URL` (Neon pooled connection string, `sslmode=require`). npm script `db:migrate` runs idempotent migrations and exits 0. SQL migrations live under `orchestrator/` (already copied into the image). `TENANT_MAP` may be retired by s3; if so, delete it from `render.yaml`, compose, `.env.production.example`, and `REQUIRED_ENV` in Task 2. |

If an input is missing, STOP and report which contract is absent. Do not invent server behavior in this plan.

### Outputs (other plans consume)

| To | Contract provided |
|----|-------------------|
| s5 (web client) | `npm run build:web` works from a clean checkout and in the Docker build stage; output dir is whatever `vite.web.config.js` `build.outDir` says (currently `../server/public` relative to root `app`, i.e. `server/public`). |
| s6 (desktop) | `.github/workflows/ci.yml` job `electron-build` (unsigned `--dir` build). s6 owns signing and release workflows and adds its own workflow file. |
| s7 (docs hygiene) | `docs/deploy/runbook-greensidegaming.md`, `docs/deploy/cloudflare.md`, root `render.yaml`, `.env.production.example` are the canonical deploy docs; CLAUDE.md should link to them. |
| Owner / runbook | `scripts/smoke-health.js <base-url> [--require-db] [--retries N]` exits 0 only when the /health contract holds. |

---

## Files touched (exact)

Create:
- `orchestrator/test/deploy-config.test.js`
- `orchestrator/test/observability.test.js`
- `orchestrator/test/smoke-health.test.js`
- `orchestrator/observability.js`
- `scripts/smoke-health.js`
- `scripts/docker-entrypoint.sh`
- `render.yaml` (moved from `server/render.yaml` with `git mv`, then rewritten)
- `.env.production.example`
- `docs/deploy/runbook-greensidegaming.md`
- `docs/deploy/cloudflare.md`

Modify:
- `package.json` and `package-lock.json` (root devDependencies)
- `Dockerfile` (rewrite)
- `.dockerignore` (rewrite)
- `.gitattributes` (append `*.sh text eol=lf`; create if absent)
- `docker-compose.yml` (rewrite)
- `orchestrator/server.js` (Sentry wiring only: `start()` and the 500 catch in `createServer`)
- `scripts/secret-scan.js` (add `--all` mode)
- `.github/workflows/ci.yml` (rewrite)
- `infra/README.md` (secrets and rotation section)
- `.gitignore` (only if `server/public` is not already ignored)

Delete:
- `server/render.yaml` (done by the `git mv` in Task 4)

---

## Task 0: Branch, baseline, input verification

- [ ] **Step 1: Branch**

```powershell
git switch -c feat/s4-deploy-infra
```

- [ ] **Step 2: Verify s1/s2/s3 inputs are present**

```powershell
Test-Path server/index.js
Select-String -Path orchestrator/server.js -Pattern "/health","AAL_STATIC_DIR"
Select-String -Path package.json -Pattern "db:migrate"
Select-String -Path orchestrator/*.js -Pattern "CF-Connecting-IP","AAL_TRUST_PROXY" -List
```

Expected: first prints `False`; each of the other three prints at least one match. If any is missing, stop and report which upstream plan has not landed.

- [ ] **Step 3: Baseline tests**

```powershell
npm ci
npm test 2>&1 | Select-Object -Last 15
```

Expected: all suites pass. Record the suite and test counts; later tasks must not reduce them.

---

## Task 1: Root build tooling so `build:web` works from a clean install

`vite.web.config.js` imports `vite` and `@vitejs/plugin-react`, but neither is a root dependency; only `app/package.json` has them. React sources under `app/src` resolve `react` from `app/node_modules`, so the web build needs BOTH the root config deps and an `app` install (with `--ignore-scripts` to skip the Electron postinstall binary download).

- [ ] **Step 1: Reproduce the failure**

```powershell
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
npm ci
npm run build:web 2>&1 | Select-Object -Last 8
```

Expected: FAIL with `Cannot find package 'vite'` (or `@vitejs/plugin-react`).

- [ ] **Step 2: Add the root dev dependencies (versions match `app/package.json`)**

```powershell
npm install --save-dev vite@^5.4.0 @vitejs/plugin-react@^4.3.0
npm --prefix app ci --ignore-scripts
npm run build:web 2>&1 | Select-Object -Last 8
```

Expected: build succeeds and prints `built in ...`; `server/public/index.html` exists.

- [ ] **Step 3: Make sure build output is not committed**

```powershell
git check-ignore -v server/public
```

Expected: prints the matching ignore rule. If it prints nothing, append `server/public/` to `.gitignore`.

- [ ] **Step 4: Commit**

```powershell
git add package.json package-lock.json .gitignore
git commit -m "build: add vite and plugin-react to root devDependencies for build:web" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 2: Config contract test (write first, red)

- [ ] **Step 1: Create `orchestrator/test/deploy-config.test.js`**

```js
'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = p => fs.existsSync(path.join(ROOT, p));

const REQUIRED_ENV = [
  'NODE_ENV', 'PORT', 'AAL_RUNS_DIR', 'AAL_TRUST_PROXY', 'DATABASE_URL',
  'AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET', 'AUTH0_AUDIENCE',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'APP_BASE_URL',
  'GATEWAY_URL', 'LITELLM_MASTER_KEY', 'TENANT_MAP',
  'SENTRY_DSN', 'OPERATOR_SLACK_URL',
];

describe('Dockerfile', () => {
  const df = read('Dockerfile');

  test('is multi-stage with a web-build stage that runs build:web', () => {
    expect((df.match(/^FROM /gm) || []).length).toBeGreaterThanOrEqual(2);
    expect(df).toMatch(/^FROM .+ AS web-build$/m);
    expect(df).toContain('npm run build:web');
  });

  test('copies web output from the vite outDir into the runtime image', () => {
    const cfg = read('vite.web.config.js');
    const outDir = /outDir:\s*'([^']+)'/.exec(cfg)[1];
    const rel = path.posix.normalize('app/' + outDir);
    const line = df.split('\n').find(l => l.startsWith('COPY --from=web-build'));
    expect(line).toBeDefined();
    expect(line).toContain('/build/' + rel);
  });

  test('installs production dependencies only in the runtime stage', () => {
    expect(df).toContain('npm ci --omit=dev');
  });

  test('drops to a non-root user via the entrypoint', () => {
    expect(df).toContain('su-exec');
    expect(df).toContain('ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]');
    expect(read('scripts/docker-entrypoint.sh')).toContain('su-exec node');
  });

  test('has a healthcheck against /health', () => {
    expect(df).toMatch(/HEALTHCHECK[\s\S]*\/health/);
  });

  test('starts the canonical server and sets AAL_RUNS_DIR', () => {
    expect(df).toContain('CMD ["node", "orchestrator/server.js"]');
    expect(df).toContain('AAL_RUNS_DIR=/data/runs');
  });
});

describe('.dockerignore', () => {
  const di = read('.dockerignore').split(/\r?\n/);
  test.each(['.git', 'node_modules', '.env', 'vault', 'runs', 'server/public'])(
    'excludes %s', entry => expect(di).toContain(entry)
  );
});

describe('render.yaml', () => {
  test('lives at repo root and the old server/ copy is gone', () => {
    expect(exists('render.yaml')).toBe(true);
    expect(exists('server/render.yaml')).toBe(false);
  });

  const svc = () => yaml.load(read('render.yaml')).services[0];
  const envKeys = () => svc().envVars.map(e => e.key);

  test('uses Docker runtime with /health check', () => {
    expect(svc().runtime).toBe('docker');
    expect(svc().dockerfilePath).toBe('./Dockerfile');
    expect(svc().healthCheckPath).toBe('/health');
  });

  test('declares every required env var', () => {
    for (const k of REQUIRED_ENV) expect(envKeys()).toContain(k);
  });

  test('has no stale or mismatched names', () => {
    expect(envKeys()).not.toContain('RUNS_DIR');
    expect(envKeys()).not.toContain('WALLET_SERVER_URL');
  });

  test('persistent disk mounts the parent of AAL_RUNS_DIR', () => {
    const runs = svc().envVars.find(e => e.key === 'AAL_RUNS_DIR').value;
    expect(path.posix.dirname(runs)).toBe(svc().disk.mountPath);
  });

  test('DATABASE_URL is never committed', () => {
    const db = svc().envVars.find(e => e.key === 'DATABASE_URL');
    expect(db.sync).toBe(false);
    expect(db.value).toBeUndefined();
  });

  test('trusts the Cloudflare client IP header', () => {
    expect(svc().envVars.find(e => e.key === 'AAL_TRUST_PROXY').value).toBe('cloudflare');
  });
});

describe('docker-compose.yml', () => {
  const c = yaml.load(read('docker-compose.yml'));
  test('single api service, no dev web service', () => {
    expect(Object.keys(c.services)).toEqual(['api']);
  });
  test('requires DATABASE_URL and has no insecure secret default', () => {
    const env = c.services.api.environment;
    expect(env.DATABASE_URL).toMatch(/\$\{DATABASE_URL:\?/);
    expect(JSON.stringify(env)).not.toContain('change-me');
  });
  test('persists the runs dir on a named volume', () => {
    expect(c.services.api.volumes).toContain('aal-data:/data');
  });
});

describe('ci.yml', () => {
  const ci = yaml.load(read('.github/workflows/ci.yml'));
  test.each(['test', 'web-build', 'electron-build', 'docker'])('has job %s', j => {
    expect(ci.jobs[j]).toBeDefined();
  });
  test('test job runs validators and the repo-wide secret scan', () => {
    const steps = JSON.stringify(ci.jobs.test.steps);
    for (const s of ['validate:handover', 'validate:acl', 'validate-handovers.js',
      'validate-project-yaml.js', 'secret-scan.js --all', 'check-pins.js']) {
      expect(steps).toContain(s);
    }
  });
});
```

- [ ] **Step 2: Run, confirm red**

```powershell
npx jest orchestrator/test/deploy-config.test.js --no-coverage 2>&1 | Select-Object -Last 25
```

Expected: FAIL (the first failure is `ENOENT` for `scripts/docker-entrypoint.sh`; render.yaml, compose and CI groups also fail).

- [ ] **Step 3: Commit the red test**

```powershell
git add orchestrator/test/deploy-config.test.js
git commit -m "test(deploy): pin Dockerfile, compose, render.yaml, CI contracts" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 3: Dockerfile, entrypoint, .dockerignore

Design notes: Render persistent disks mount root-owned, so a bare `USER node` could not write `/data/runs`. The entrypoint starts as root, fixes ownership of the runs dir, then `exec su-exec node ...`, so the server process never runs as root. The skill dispatcher reads `.claude/skills` relative to cwd (`orchestrator/index.js`), so that directory stays in the image.

- [ ] **Step 1: Write `scripts/docker-entrypoint.sh`**

```sh
#!/bin/sh
set -e

RUNS="${AAL_RUNS_DIR:-/data/runs}"
mkdir -p "$RUNS"

if [ "$(id -u)" = "0" ]; then
  if [ "$(stat -c %U "$RUNS")" != "node" ]; then
    chown -R node:node "$RUNS"
  fi
  exec su-exec node "$@"
fi

exec "$@"
```

- [ ] **Step 2: Force LF endings for shell scripts**

```powershell
Add-Content -Path .gitattributes -Value "*.sh text eol=lf"
```

- [ ] **Step 3: Rewrite `Dockerfile`**

```dockerfile
# syntax=docker/dockerfile:1

FROM node:20-alpine AS web-build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY app/package.json app/package-lock.json ./app/
RUN npm --prefix app ci --ignore-scripts
COPY vite.web.config.js ./
COPY app ./app
RUN npm run build:web

FROM node:20-alpine AS runtime
RUN apk add --no-cache su-exec
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY adapters ./adapters
COPY config ./config
COPY orchestrator ./orchestrator
COPY schemas ./schemas
COPY scripts ./scripts
COPY hooks ./hooks
COPY .claude/skills ./.claude/skills
COPY --from=web-build /build/server/public ./server/public

RUN chmod +x /app/scripts/docker-entrypoint.sh \
 && mkdir -p /data/runs \
 && chown -R node:node /data /app

ENV PORT=8080
ENV AAL_RUNS_DIR=/data/runs
ENV AAL_STATIC_DIR=/app/server/public
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT}/health || exit 1

ENTRYPOINT ["/app/scripts/docker-entrypoint.sh"]
CMD ["node", "orchestrator/server.js"]
```

- [ ] **Step 4: Rewrite `.dockerignore`**

```
.git
.github
node_modules
app/node_modules
app/dist
app/build
server/public
runs
logs
vault
.audit
.claude/*
!.claude/skills
docs
tests
orchestrator/test
**/*.test.js
**/*.test.jsx
.env
.env.*
!.env.example
!.env.production.example
infra/.env
Excalidraw
HTML import
the-question
ds-kit
*.png
*.canvas
```

- [ ] **Step 5: Run the Dockerfile and dockerignore tests**

```powershell
npx jest orchestrator/test/deploy-config.test.js -t "Dockerfile|dockerignore" --no-coverage 2>&1 | Select-Object -Last 20
```

Expected: PASS for the `Dockerfile` and `.dockerignore` groups.

- [ ] **Step 6: Build and inspect the image (real verification)**

```powershell
docker build -t aal-server:local .
docker run --rm aal-server:local sh -c "id -u; ls server/public | head -3; ls .claude/skills | head -2"
```

Expected: build succeeds; the entrypoint wraps `sh -c`, so `id -u` prints `1000`; `server/public` lists `index.html`; `.claude/skills` lists skill folders. If Docker prints `error during connect`, the daemon is not running: start Docker Desktop and rerun. That is not a pass.

- [ ] **Step 7: Commit**

```powershell
git add Dockerfile .dockerignore .gitattributes scripts/docker-entrypoint.sh
git commit -m "feat(docker): multi-stage build with web output, su-exec non-root, healthcheck" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 4: render.yaml (move and rewrite) and docker-compose.yml

- [ ] **Step 1: Move the file**

```powershell
git mv server/render.yaml render.yaml
```

- [ ] **Step 2: Replace `render.yaml` contents**

```yaml
services:
  - type: web
    name: aal-server
    runtime: docker
    dockerfilePath: ./Dockerfile
    plan: starter
    healthCheckPath: /health
    disk:
      name: aal-runs
      mountPath: /data
      sizeGB: 5
    envVars:
      - key: NODE_ENV
        value: production
      - key: PORT
        value: "8080"
      - key: AAL_RUNS_DIR
        value: /data/runs
      - key: AAL_TRUST_PROXY
        value: cloudflare
      - key: DATABASE_URL
        sync: false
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
      - key: LITELLM_MASTER_KEY
        sync: false
      - key: TENANT_MAP
        sync: false
      - key: SENTRY_DSN
        sync: false
      - key: OPERATOR_SLACK_URL
        sync: false
```

The disk now holds only run snapshots and cost reports (rebuildable). The money ledger and tenant state are in Neon, so a disk wipe no longer loses balances. The old `RUNS_DIR` name (which the code never read) and the bogus `WALLET_SERVER_URL=http://localhost:3000` are gone.

- [ ] **Step 3: Replace `docker-compose.yml`**

```yaml
services:
  api:
    build:
      context: .
      dockerfile: Dockerfile
    ports:
      - "8080:8080"
    environment:
      NODE_ENV: ${NODE_ENV:-production}
      PORT: "8080"
      AAL_RUNS_DIR: /data/runs
      AAL_TRUST_PROXY: ${AAL_TRUST_PROXY:-}
      DATABASE_URL: ${DATABASE_URL:?set DATABASE_URL to the Neon pooled connection string}
      AUTH0_DOMAIN: ${AUTH0_DOMAIN:?set AUTH0_DOMAIN}
      AUTH0_CLIENT_ID: ${AUTH0_CLIENT_ID:?set AUTH0_CLIENT_ID}
      AUTH0_CLIENT_SECRET: ${AUTH0_CLIENT_SECRET:-}
      AUTH0_AUDIENCE: ${AUTH0_AUDIENCE:?set AUTH0_AUDIENCE}
      STRIPE_SECRET_KEY: ${STRIPE_SECRET_KEY:-}
      STRIPE_WEBHOOK_SECRET: ${STRIPE_WEBHOOK_SECRET:-}
      APP_BASE_URL: ${APP_BASE_URL:-http://localhost:8080}
      GATEWAY_URL: ${GATEWAY_URL:-}
      LITELLM_MASTER_KEY: ${LITELLM_MASTER_KEY:-}
      TENANT_MAP: ${TENANT_MAP:-{}}
      SENTRY_DSN: ${SENTRY_DSN:-}
      OPERATOR_SLACK_URL: ${OPERATOR_SLACK_URL:-}
      AAL_MIN_TOPUP_USD: ${AAL_MIN_TOPUP_USD:-5}
      AAL_DEFAULT_CAP_USD: ${AAL_DEFAULT_CAP_USD:-5}
      AAL_MARGIN_MULTIPLIER: ${AAL_MARGIN_MULTIPLIER:-1.5}
      AAL_DAILY_CEILING_USD: ${AAL_DAILY_CEILING_USD:-0}
    volumes:
      - aal-data:/data
    restart: unless-stopped

volumes:
  aal-data:
```

The old `web` service (Vite preview via `app/Dockerfile`) is dropped: the canonical server serves the web build. Leave `app/Dockerfile` in place; s5 decides whether to delete it.

- [ ] **Step 4: Create `.env.production.example`**

```
# Copy to .env for a prod-like local run: docker compose up --build
# Never commit the filled-in copy. Production secrets live in the host secret store.
NODE_ENV=production
APP_BASE_URL=https://greensidegaming.org
DATABASE_URL=postgresql://USER:PASSWORD@ep-xxxx-pooler.REGION.aws.neon.tech/aal?sslmode=require
AUTH0_DOMAIN=your-tenant.us.auth0.com
AUTH0_CLIENT_ID=
AUTH0_CLIENT_SECRET=
AUTH0_AUDIENCE=https://api.greensidegaming.org
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
GATEWAY_URL=
LITELLM_MASTER_KEY=
TENANT_MAP={}
SENTRY_DSN=
OPERATOR_SLACK_URL=
AAL_TRUST_PROXY=cloudflare
```

- [ ] **Step 5: Validate compose interpolation (both branches)**

```powershell
$env:DATABASE_URL="postgresql://u:p@localhost/aal?sslmode=require"; $env:AUTH0_DOMAIN="t.auth0.com"; $env:AUTH0_CLIENT_ID="x"; $env:AUTH0_AUDIENCE="https://a"
docker compose config 2>&1 | Select-Object -First 15
Remove-Item Env:DATABASE_URL,Env:AUTH0_DOMAIN,Env:AUTH0_CLIENT_ID,Env:AUTH0_AUDIENCE
docker compose config 2>&1 | Select-Object -First 3
```

Expected: the first prints a resolved config; the second (vars unset) errors with `set DATABASE_URL to the Neon pooled connection string`.

- [ ] **Step 6: Run tests**

```powershell
npx jest orchestrator/test/deploy-config.test.js -t "render.yaml|docker-compose" --no-coverage 2>&1 | Select-Object -Last 20
```

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add render.yaml docker-compose.yml .env.production.example
git commit -m "feat(deploy): root render.yaml for Docker runtime, Neon-aware compose" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 5: Sentry in the canonical server (TDD)

`server/index.js` (deleted by s1) initialised Sentry and captured exceptions in its 500 path; `orchestrator/server.js` has neither. Add an injectable module and wire it with the smallest possible edit to `server.js`.

- [ ] **Step 1: Write `orchestrator/test/observability.test.js`**

```js
'use strict';

const http = require('http');
const { initObservability, scrubEvent } = require('../observability');
const { createServer } = require('../server');

describe('initObservability', () => {
  test('is a no-op without SENTRY_DSN', () => {
    const fake = { init: jest.fn(), captureException: jest.fn() };
    const obs = initObservability({}, fake);
    expect(obs.enabled).toBe(false);
    obs.captureException(new Error('x'));
    expect(fake.init).not.toHaveBeenCalled();
    expect(fake.captureException).not.toHaveBeenCalled();
  });

  test('inits Sentry with env, release and scrubber when DSN set', () => {
    const fake = { init: jest.fn(), captureException: jest.fn() };
    const obs = initObservability(
      { SENTRY_DSN: 'https://k@o0.ingest.sentry.io/1', NODE_ENV: 'production', AAL_RELEASE: 'abc123' },
      fake
    );
    expect(obs.enabled).toBe(true);
    const cfg = fake.init.mock.calls[0][0];
    expect(cfg.environment).toBe('production');
    expect(cfg.release).toBe('abc123');
    expect(cfg.beforeSend).toBe(scrubEvent);
    const err = new Error('boom');
    obs.captureException(err);
    expect(fake.captureException).toHaveBeenCalledWith(err, undefined);
  });
});

describe('scrubEvent', () => {
  test('removes credentials and bodies from request data', () => {
    const ev = scrubEvent({
      request: {
        headers: { Authorization: 'Bearer abc', Cookie: 'a=b', 'Stripe-Signature': 's', 'user-agent': 'ok' },
        cookies: { a: 'b' },
        data: '{"card":"4242"}',
      },
    });
    expect(ev.request.headers).toEqual({ 'user-agent': 'ok' });
    expect(ev.request.cookies).toBeUndefined();
    expect(ev.request.data).toBeUndefined();
  });
  test('passes through events without a request', () => {
    expect(scrubEvent({ message: 'm' })).toEqual({ message: 'm' });
  });
});

describe('createServer error path', () => {
  test('captures unhandled errors and still answers 500', async () => {
    const captureException = jest.fn();
    const deps = {
      apiRouter: async () => { throw new Error('router exploded'); },
      webhookHandler: async () => ({ status: 200, body: {} }),
      observability: { enabled: true, captureException },
    };
    const server = createServer(deps);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const status = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/wallet' }, res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }).on('error', reject);
    });
    await new Promise(r => server.close(r));
    expect(status).toBe(500);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException.mock.calls[0][0].message).toBe('router exploded');
  });
});
```

If s1/s2 changed `createServer`'s dependency shape (for example a required `authenticate` or `staticDir`), adapt only the `deps` literal in the last test so the request reaches a throwing `apiRouter`.

- [ ] **Step 2: Run, confirm red**

```powershell
npx jest orchestrator/test/observability.test.js --no-coverage 2>&1 | Select-Object -Last 12
```

Expected: FAIL `Cannot find module '../observability'`.

- [ ] **Step 3: Create `orchestrator/observability.js`**

```js
'use strict';

const SENSITIVE_HEADERS = /^(authorization|cookie|stripe-signature|x-api-key)$/i;

function scrubEvent(event) {
  if (event && event.request) {
    const headers = event.request.headers;
    if (headers) {
      for (const key of Object.keys(headers)) {
        if (SENSITIVE_HEADERS.test(key)) delete headers[key];
      }
    }
    delete event.request.cookies;
    delete event.request.data;
  }
  return event;
}

function initObservability(env = process.env, sentry) {
  if (!env.SENTRY_DSN) {
    return { enabled: false, captureException() {} };
  }
  const S = sentry || require('@sentry/node');
  S.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV || 'development',
    release: env.AAL_RELEASE || undefined,
    tracesSampleRate: Number(env.SENTRY_TRACES_SAMPLE_RATE) || 0.1,
    beforeSend: scrubEvent,
  });
  return {
    enabled: true,
    captureException(err, ctx) {
      S.captureException(err, ctx);
    },
  };
}

module.exports = { initObservability, scrubEvent };
```

- [ ] **Step 4: Wire into `orchestrator/server.js` (re-read the file first; s1 and s2 changed it)**

Apply to whatever the current text is:

1. Near the other requires add:

```js
const { initObservability } = require('./observability');
```

2. In `createServer(deps)`, inside the `catch (err)` that builds the 500 response (currently `out = { status: 500, body: { error: 'unhandled', detail: err.message } }`), add as the first statement of the catch block:

```js
if (deps.observability) deps.observability.captureException(err);
```

Do not change the response body; s2 owns making error bodies generic.

3. In `start(env)`, replace the `createServer(buildDeps(env))` call with:

```js
const observability = initObservability(env);
const server = createServer({ ...buildDeps(env), observability });
process.on('unhandledRejection', err => observability.captureException(err));
```

- [ ] **Step 5: Run green, then the full suite**

```powershell
npx jest orchestrator/test/observability.test.js --no-coverage 2>&1 | Select-Object -Last 12
npm test 2>&1 | Select-Object -Last 10
```

Expected: observability suite PASS (5 tests); full suite green at baseline plus new tests.

- [ ] **Step 6: Commit**

```powershell
git add orchestrator/observability.js orchestrator/test/observability.test.js orchestrator/server.js
git commit -m "feat(server): Sentry init and exception capture in canonical server" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 6: Health smoke script (TDD)

Used by the CI docker job, the runbook, and uptime checks. It enforces the /health contract from s1.

- [ ] **Step 1: Write `orchestrator/test/smoke-health.test.js`**

```js
'use strict';

const http = require('http');
const { check } = require('../../scripts/smoke-health');

function serve(status, body) {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    s.listen(0, '127.0.0.1', () => resolve({ s, url: 'http://127.0.0.1:' + s.address().port }));
  });
}

test('passes on a healthy contract', async () => {
  const { s, url } = await serve(200, { ok: true, version: '0.1.0', gateway: 'unconfigured', db: 'up' });
  const r = await check(url, { requireDb: true, retries: 1 });
  s.close();
  expect(r.ok).toBe(true);
});

test('fails when db is down and requireDb is set', async () => {
  const { s, url } = await serve(200, { ok: true, version: '0.1.0', gateway: 'up', db: 'down' });
  const r = await check(url, { requireDb: true, retries: 1 });
  s.close();
  expect(r.ok).toBe(false);
  expect(r.reason).toMatch(/db/);
});

test('fails on non-200', async () => {
  const { s, url } = await serve(503, { ok: false });
  const r = await check(url, { retries: 1 });
  s.close();
  expect(r.ok).toBe(false);
});

test('fails when the server is unreachable', async () => {
  const r = await check('http://127.0.0.1:1', { retries: 1, delayMs: 10 });
  expect(r.ok).toBe(false);
});
```

- [ ] **Step 2: Run, confirm red**

```powershell
npx jest orchestrator/test/smoke-health.test.js --no-coverage 2>&1 | Select-Object -Last 8
```

Expected: FAIL `Cannot find module '../../scripts/smoke-health'`.

- [ ] **Step 3: Create `scripts/smoke-health.js`**

```js
'use strict';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function once(base, requireDb) {
  const res = await fetch(base.replace(/\/$/, '') + '/health', {
    signal: AbortSignal.timeout(5000),
  });
  if (res.status !== 200) return { ok: false, reason: 'status ' + res.status };
  const body = await res.json();
  if (body.ok !== true) return { ok: false, reason: 'ok flag not true' };
  if (typeof body.version !== 'string') return { ok: false, reason: 'missing version' };
  if (requireDb && body.db !== 'up') return { ok: false, reason: 'db is ' + body.db };
  return { ok: true, body };
}

async function check(base, { requireDb = false, retries = 1, delayMs = 1500 } = {}) {
  let last = { ok: false, reason: 'not attempted' };
  for (let i = 0; i < retries; i++) {
    try {
      last = await once(base, requireDb);
    } catch (err) {
      last = { ok: false, reason: 'unreachable: ' + err.message };
    }
    if (last.ok) return last;
    if (i < retries - 1) await sleep(delayMs);
  }
  return last;
}

async function main(argv) {
  const base = argv.find(a => !a.startsWith('--') && !/^\d+$/.test(a));
  if (!base) {
    console.error('usage: node scripts/smoke-health.js <base-url> [--require-db] [--retries N]');
    return 2;
  }
  const ri = argv.indexOf('--retries');
  const retries = ri >= 0 ? Number(argv[ri + 1]) || 1 : 1;
  const r = await check(base, { requireDb: argv.includes('--require-db'), retries });
  console.log(r.ok ? 'health OK ' + JSON.stringify(r.body) : 'health FAIL: ' + r.reason);
  return r.ok ? 0 : 1;
}

if (require.main === module) main(process.argv.slice(2)).then(c => process.exit(c));

module.exports = { check };
```

- [ ] **Step 4: Run green**

```powershell
npx jest orchestrator/test/smoke-health.test.js --no-coverage 2>&1 | Select-Object -Last 10
```

Expected: 4 tests PASS.

- [ ] **Step 5: Commit**

```powershell
git add scripts/smoke-health.js orchestrator/test/smoke-health.test.js
git commit -m "feat(scripts): health contract smoke check with retries" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 7: secret-scan `--all` mode for CI

`scripts/secret-scan.js` only scans `git diff --cached`, which is empty in CI, so it would pass vacuously. Add a mode that scans every tracked file.

- [ ] **Step 1: Edit `scripts/secret-scan.js`**

Replace the two lines that compute `stagedOutput` and `staged`:

```js
const all = process.argv.includes('--all');
const listCmd = all ? 'git ls-files' : 'git diff --cached --name-only --diff-filter=ACM';
const stagedOutput = execSync(listCmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const staged = stagedOutput.trim().split('\n').filter(Boolean);
```

- [ ] **Step 2: Run it and triage findings**

```powershell
node scripts/secret-scan.js --all; "exit=$LASTEXITCODE"
```

Expected on a clean tree: `exit=0`. If it reports hits, open each. A real key means STOP and tell the owner to rotate it (see `infra/README.md`). Documentation or placeholder hits (for example `.env.example`, `docs/`, `*.md`) are false positives: extend `SCAN_EXCLUDES` with narrowly scoped patterns such as `/\.env\.example$/`, `/\.env\.production\.example$/`, `/^docs[\/\\]/`, `/\.md$/`. Do not exclude `infra/` wholesale.

- [ ] **Step 3: Re-run to exit 0, then commit**

```powershell
node scripts/secret-scan.js --all; "exit=$LASTEXITCODE"
git add scripts/secret-scan.js
git commit -m "feat(scripts): secret-scan --all for CI full-tree scans" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 8: Expand CI

- [ ] **Step 1: Replace `.github/workflows/ci.yml`**

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  test:
    name: Tests, validators, secret scan
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      - run: npm ci
      - name: Unit tests (no API keys required)
        run: npm test
        env:
          GEMINI_API_KEY: ''
          ANTHROPIC_API_KEY: ''
          OPENAI_API_KEY: ''
      - run: node scripts/check-pins.js
      - run: npm run validate:handover
      - run: npm run validate:acl
      - run: node scripts/validate-handovers.js
      - run: node scripts/validate-project-yaml.js
      - name: Secret scan (all tracked files)
        run: node scripts/secret-scan.js --all

  web-build:
    name: Web build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
          cache-dependency-path: |
            package-lock.json
            app/package-lock.json
      - run: npm ci
      - run: npm --prefix app ci --ignore-scripts
      - run: npm run build:web
      - name: Verify output
        run: test -f server/public/index.html

  electron-build:
    name: Electron build (unsigned)
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
          cache-dependency-path: app/package-lock.json
      - run: npm --prefix app ci
      - run: npm --prefix app run build
      - run: npm --prefix app run build:electron
        env:
          CSC_IDENTITY_AUTO_DISCOVERY: 'false'

  docker:
    name: Docker build and smoke
    needs: [test]
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: aal
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
    env:
      CI_DATABASE_URL: postgres://postgres:postgres@127.0.0.1:5432/aal
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - name: Build image
        run: docker build -t aal-server:ci .
      - name: Run migrations in the image
        run: docker run --rm --network host -e DATABASE_URL="$CI_DATABASE_URL" aal-server:ci npm run db:migrate
      - name: Boot container
        run: |
          docker run -d --name aal --network host \
            -e PORT=8080 -e NODE_ENV=production \
            -e DATABASE_URL="$CI_DATABASE_URL" \
            -e AUTH0_DOMAIN=ci.example.auth0.com \
            -e AUTH0_CLIENT_ID=ci \
            -e AUTH0_AUDIENCE=https://ci.example/api \
            aal-server:ci
      - name: Smoke /health
        run: |
          node scripts/smoke-health.js http://127.0.0.1:8080 --require-db --retries 20 \
            || { docker logs aal; exit 1; }
      - name: Container process is non-root
        run: test "$(docker exec aal id -u)" != "0"
```

If s2's fail-closed check needs other env at boot (for example a Stripe key in production), add the minimum dummy values to the `Boot container` step; do not weaken the server.

- [ ] **Step 2: Lint the YAML and run the CI contract test**

```powershell
node -e "require('js-yaml').load(require('fs').readFileSync('.github/workflows/ci.yml','utf8')); console.log('yaml ok')"
npx jest orchestrator/test/deploy-config.test.js --no-coverage 2>&1 | Select-Object -Last 15
```

Expected: `yaml ok`; the entire deploy-config suite PASS.

- [ ] **Step 3: Replay the Docker job locally**

```powershell
docker run -d --name aal-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=aal -p 5432:5432 postgres:16-alpine
docker build -t aal-server:ci .
docker run --rm --network host -e DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/aal aal-server:ci npm run db:migrate
docker run -d --name aal --network host -e PORT=8080 -e NODE_ENV=production -e DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/aal -e AUTH0_DOMAIN=ci.example.auth0.com -e AUTH0_CLIENT_ID=ci -e AUTH0_AUDIENCE=https://ci.example/api aal-server:ci
node scripts/smoke-health.js http://127.0.0.1:8080 --require-db --retries 20
docker exec aal id -u
docker rm -f aal aal-pg
```

Expected: `health OK {...}` then `1000`. `--network host` does not work on Docker Desktop for Windows: if the smoke cannot reach the container, replay with `-p 8080:8080` and `host.docker.internal` in `DATABASE_URL` for the local run only, and rely on the GitHub run for the host-network form. If the container exits, read `docker logs aal`; a nonzero exit is not a pass.

- [ ] **Step 4: Commit**

```powershell
git add .github/workflows/ci.yml
git commit -m "ci: web build, electron build, validators, secret scan, docker smoke" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 9: Secrets and rotation docs (`infra/README.md`)

- [ ] **Step 1: Edit existing headings and append the new section to `infra/README.md`**

Rename the heading `## GCP production setup` to `## GCP Secret Manager (LiteLLM provider keys only)`. Then append:

```markdown
## Production secrets (greensidegaming.org)

Production runs the root `Dockerfile` (Render, or any Docker host behind Cloudflare).
Secrets are set in the host's secret store (Render dashboard env vars marked
`sync: false`, or a Docker host env file with mode 0600). They are never committed.
The GCP script above only manages LiteLLM provider keys.

| Secret | Where it is issued | Rotation steps |
|--------|--------------------|----------------|
| `DATABASE_URL` | Neon dashboard, role password | Reset password in Neon, update env, redeploy, run `node scripts/smoke-health.js https://greensidegaming.org --require-db` |
| `AUTH0_CLIENT_SECRET` | Auth0 Application settings | Rotate in Auth0, update env, redeploy, sign in once |
| `STRIPE_SECRET_KEY` | Stripe dashboard API keys | Roll key (24h grace), update env, redeploy |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook endpoint | Roll signing secret (grace window), update env, redeploy, send a test event |
| `LITELLM_MASTER_KEY` | self-generated | Change on the LiteLLM host and in app env together, restart both |
| Provider keys (Anthropic, Google, OpenAI) | provider consoles | `GCP_PROJECT=... ./infra/rotate-keys.sh <secret> <value>`, restart LiteLLM |
| `SENTRY_DSN` | Sentry project settings | Rotate client key, update env, redeploy |
| `OPERATOR_SLACK_URL` | Slack incoming webhook | Regenerate webhook, update env, redeploy |

Rotation drill: after any rotation, hit `/health`, make one authenticated wallet read, and
confirm a Sentry test event only if the DSN changed. If `node scripts/secret-scan.js --all`
ever reports a real key, treat it as leaked and rotate it first.
```

- [ ] **Step 2: Commit**

```powershell
git add infra/README.md
git commit -m "docs(infra): production secrets inventory and rotation steps" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 10: Cloudflare notes and deploy runbook

- [ ] **Step 1: Create `docs/deploy/cloudflare.md`**

```markdown
# Cloudflare in front of the AAL server

## Topology

Browser -> Cloudflare (proxied, orange cloud) -> origin (Render service or Docker host
running `aal-server`). Render also serves its own `*.onrender.com` URL; keep it unpublished.

## DNS

- `greensidegaming.org` (apex) and `www`: proxied records pointing at the origin.
- Keep the origin hostname or IP private. On a Docker host, firewall ports 80/443/8080 to
  Cloudflare IP ranges only (https://www.cloudflare.com/ips/).

## TLS

- SSL/TLS mode: Full (strict). The origin must present a valid certificate (Render provides
  one for custom domains; on a Docker host use a Cloudflare Origin CA cert on the reverse
  proxy).
- Enable "Always Use HTTPS". Do not use Flexible mode: it sends traffic in clear text on the
  origin leg and breaks redirect assumptions for Auth0 and Stripe.

## Real client IP (rate limiting)

Cloudflare sends the visitor address in `CF-Connecting-IP`. The server trusts that header
only when `AAL_TRUST_PROXY=cloudflare` (set in `render.yaml` and `.env.production.example`).
Never set it when the origin is reachable without Cloudflare, or clients can spoof the
header and evade the auth rate limits. After deploy confirm the origin is not reachable
directly from the public internet (firewall rule above).

## Caching

Create these Cache Rules, in order:

1. Bypass cache: URI path starts with `/health`, `/stripe`, `/wallet`, `/runs`, `/auth`,
   `/api`. Authenticated and webhook traffic must never be cached.
2. Cache everything, Edge TTL 1 year: URI path starts with `/assets/` (Vite emits
   content-hashed filenames).
3. `/` and `index.html`: standard behavior (respect origin Cache-Control; the server should
   send `no-cache` for HTML). Purge `index.html` only if stale HTML is seen after a deploy.

## Stripe webhook

Cloudflare must not challenge `POST /stripe/webhook`. Add a WAF custom rule with action Skip
for that exact path and method. Stripe verifies the signature; a bot challenge would cause
silent delivery failures.

## Timeouts

Cloudflare closes idle proxied connections at 100 seconds. Pipeline runs are asynchronous
(started by POST, polled by GET), so no long-held requests are needed. Do not add streaming
endpoints without revisiting this.
```

- [ ] **Step 2: Create `docs/deploy/runbook-greensidegaming.md`**

```markdown
# Deploy runbook: greensidegaming.org

Prereqs: plans s1, s2, s3 merged; CI green on `main`; Neon, Auth0, Stripe and Sentry
accounts exist.

## One-time account setup

1. Neon: create project `aal-prod`, database `aal`. Copy the POOLED connection string (host
   contains `-pooler`) with `sslmode=require` into `DATABASE_URL`. Create a `staging` branch
   for dry runs.
2. Auth0: a Regular Web Application plus an API with identifier
   `https://api.greensidegaming.org` (this is `AUTH0_AUDIENCE`). Allowed Callback URLs:
   `https://greensidegaming.org/callback.html` plus the Electron callback defined by s6.
   Allowed Logout URLs and Web Origins: `https://greensidegaming.org`.
3. Stripe: webhook endpoint `https://greensidegaming.org/stripe/webhook`, events
   `checkout.session.completed` and `payment_intent.succeeded`. Copy the signing secret to
   `STRIPE_WEBHOOK_SECRET`. Stay in TEST mode until the go-live gate below passes.
4. Sentry: create a Node project, copy the DSN to `SENTRY_DSN`.
5. Cloudflare: follow `docs/deploy/cloudflare.md`.

## Path A: Render (default)

1. Render dashboard -> New -> Blueprint -> select this repo; it reads root `render.yaml`.
2. Fill every `sync: false` variable (list in `.env.production.example`). Set
   `APP_BASE_URL=https://greensidegaming.org`.
3. Before first traffic, from the Render shell run: `npm run db:migrate`
4. Add the custom domain `greensidegaming.org` in Render, then point Cloudflare DNS at it.

## Path B: Docker host behind Cloudflare

    cp .env.production.example .env      # fill in values, chmod 600
    docker compose build
    docker compose run --rm api npm run db:migrate
    docker compose up -d
    docker compose ps                    # STATUS must become "healthy"

Terminate TLS on a reverse proxy using a Cloudflare Origin CA cert and forward to port 8080.

## Verify (every deploy)

    node scripts/smoke-health.js https://greensidegaming.org --require-db --retries 10

Then manually: load the home page, sign in, read the wallet. Trigger a test error on
staging only and confirm the event arrives in Sentry.

## Go-live gate (real money)

Do not switch Stripe to live keys until: s2 and s3 verification passed; a TEST-mode top-up
credited exactly once (replay the webhook and confirm the balance does not double); and
`/health` has reported `db: "up"` in production for 24 hours.

## Rollback

- Render: Deploys -> select the previous deploy -> Rollback. Docker host: retag the previous
  image and run `docker compose up -d --no-build`.
- Database: keep migrations backward compatible for one release. To undo a migration,
  restore a Neon point-in-time branch (Neon console -> Restore) instead of hand-editing
  tables.

## Incident quick checks

- 5xx spike: Sentry issues, then host logs.
- Auth failures: confirm `AUTH0_DOMAIN` and `AUTH0_AUDIENCE`, and the server clock.
- Webhooks failing: Stripe dashboard -> endpoint -> recent deliveries; check the Cloudflare
  WAF skip rule.
- Everyone rate-limited as one IP: `AAL_TRUST_PROXY` unset, or Cloudflare not proxying.
```

- [ ] **Step 3: ASCII check on every new or rewritten text file**

```powershell
Get-ChildItem docs/deploy/*.md,render.yaml,Dockerfile,.dockerignore,docker-compose.yml,.env.production.example,scripts/docker-entrypoint.sh,scripts/smoke-health.js,orchestrator/observability.js,.github/workflows/ci.yml,infra/README.md | ForEach-Object { if ((Get-Content $_ -Raw) -match '[^\x00-\x7F]') { "NON-ASCII: $($_.FullName)" } }
```

Expected: no output.

- [ ] **Step 4: Commit**

```powershell
git add docs/deploy
git commit -m "docs(deploy): Cloudflare setup and greensidegaming.org runbook" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

## Task 11: Final verification

- [ ] **Step 1: Full test suite and secret scan**

```powershell
npm test 2>&1 | Select-Object -Last 12
node scripts/secret-scan.js --all; "exit=$LASTEXITCODE"
```

Expected: all suites pass (baseline plus deploy-config, observability, smoke-health); `exit=0`.

- [ ] **Step 2: Clean image build proof**

```powershell
docker build --no-cache -t aal-server:verify .
docker run --rm aal-server:verify sh -c "id -u && test -f server/public/index.html && echo web-ok"
```

Expected: `1000` then `web-ok`.

- [ ] **Step 3: Stale reference sweep**

```powershell
Select-String -Path docs/deploy/*.md,render.yaml,docker-compose.yml,Dockerfile -Pattern "RUNS_DIR=|WALLET_SERVER_URL|server/index.js|server/render.yaml" | Where-Object { $_.Line -notmatch 'AAL_RUNS_DIR' }
```

Expected: no output.

- [ ] **Step 4: Push** (only after the safe-push checklist: remote configured, token valid, tests green)

```powershell
git remote -v
git push -u origin feat/s4-deploy-infra
```

---

## Self-review checklist

- Spec coverage: Dockerfile web output, multi-stage, non-root, healthcheck (T3); `.dockerignore` (T3); vite devDeps (T1); compose with Neon URL (T4); render.yaml env mismatch, disk, WALLET_SERVER_URL, missing vars (T4); Cloudflare IP, TLS, caching (T10); Sentry (T5); /health contract enforced (T6, T8); CI web, Electron, validators, secret scan, docker (T7, T8); secrets docs (T9); runbook (T10).
- No placeholders: final content of every created file is given; edits to existing files name the exact lines.
- Name consistency: env `AAL_RUNS_DIR`, `AAL_STATIC_DIR`, `AAL_TRUST_PROXY`, script `smoke-health.js`, and CI job names match the contract test.
