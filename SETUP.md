# AAL Setup Guide

Install, credential, and first-run guide for the Agentic Assembly Line.

## Requirements

- Node.js >= 20
- The `claude` CLI installed and logged in (`claude --version` to verify)

## Install

```sh
npm install
```

## Credentials

Set these environment variables before starting a run. Do NOT commit them -- `.env` is gitignored.

```sh
# Input AI (Gemini)
export GEMINI_API_KEY=<your Gemini API key>

# QA AI (OpenAI)
export OPENAI_API_KEY=<your OpenAI API key>

# Build AI (Claude) -- NOT an env var.
# Build AI authenticates via the local claude CLI login.
# Run: claude --version   (confirm CLI is installed and authenticated)
# If not authenticated: claude auth login
```

For Windows PowerShell, substitute `export` with `$env:VAR = "value"`.

## Run Tests

```sh
npm test
```

All core test suites and wire proofs run. Wire proofs require live API keys and are skipped when keys are absent.

## Start a Run

```sh
node cli/index.js start
```

The orchestrator prompts for project details via Input AI (Gemini), then hands off to Build AI (Claude) and QA AI (OpenAI) in sequence.

## CLI Commands

| Command | Effect |
|---------|--------|
| `node cli/index.js start` | Start a new run |
| `node cli/index.js status` | Show current run state and cost |
| `node cli/index.js resume` | Resume from last Run Snapshot |
| `node cli/index.js uat-pass` | Send UAT PASS signal (Owner action) |
| `node cli/index.js uat-fail` | Send UAT FAIL signal with failure fields |
| `node cli/index.js raise-cap` | Raise cost cap for current run |

## Validate Schemas

```sh
npm run validate:handover   # validates PHASE-*.md handover envelopes
npm run validate:acl        # validates vault ACL hook
```

## Golden Fixture Run

A committed end-to-end fixture is at `runs/_golden/hello-world/`. All handover envelopes validate against `schemas/handover.schema.json`. Use it as a regression baseline when changing the Handover protocol.

## Local Gateway Proof (optional)

The `infra/` directory contains a Docker Compose stack that runs a LiteLLM proxy locally. This is required to exercise `adapters/test/gateway.integration.test.js` (the C10-01 wire proof) without a deployed gateway.

### Requirements

- Docker and Docker Compose installed

### Start the stack

```sh
cd infra
LITELLM_MASTER_KEY=sk-admin OPENAI_API_KEY=<your key> docker-compose up
```

LiteLLM starts on `http://localhost:4000`.

### Run the gateway wire proof

```sh
LITELLM_URL=http://localhost:4000 LITELLM_ADMIN_KEY=sk-admin npx jest adapters/test/gateway.integration.test.js
```

The test mints a virtual key, routes a chat completion through it, and asserts the real provider key never appears in any response (C10-01).

## Electron App (optional)

```sh
npm run app:dev   # Vite dev server for the React frontend
npm run server    # Backend API server (requires tenant/auth config for full flow)
```

The Electron app surfaces a Wallet/Run dashboard. For the local subscription test flow see `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md`.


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

## Electron Packaging -- Icons

Place `icon.ico` (256x256, Windows) and `icon.icns` (macOS) in `app/build/`
before running `dist:win` or `dist:mac`. Placeholder `.gitkeep` committed;
actual icons are not committed (binary assets).

[[README]]

[[CONTEXT]]