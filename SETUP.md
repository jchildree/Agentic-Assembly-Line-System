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
