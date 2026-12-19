# Agentic Assembly Line (Ourobores) -- Project Instructions

Project-specific guidance for Claude Code. Global rules live in `~/.claude/CLAUDE.md`.
Domain terms and avoid-lists are in `CONTEXT.md` (read before naming anything; avoid-lists are enforced).
Launch scope and decisions: `docs/superpowers/adrs/0002-launch-readiness-scope.md`.
Stripe Projects CLI notes live in `AGENTS.md`.

## What This Repo Is

A three-agent software delivery pipeline plus a hosted commercial layer. Specialist agents run on
separate LLM providers and exchange work through filesystem-mediated Handover envelopes. A thin
Node.js Orchestrator (state machine) coordinates invocations; it does not perform inference.

```
Input AI (Gemini) -> Build AI (Claude) -> QA AI (OpenAI) -> UAT Create (deterministic)
```

Two delivery surfaces ship on greensidegaming.org: the hosted service (Docker image, `render.yaml`,
behind the Cloudflare proxy) and the signed Electron app. `orchestrator/server.js` is the single
canonical backend. The legacy `server/` tree has been deleted (ADR 0002).

## Repository Layout

```
.audit/            Skill audit pipeline (manual-run, rate-limit-safe)
.claude/           Claude Code config, hooks, and 67 skills (.claude/skills/)
.github/workflows/ CI: handover validation, project YAML validation, disabled skill audit
adapters/          Provider chat adapters (Claude, Gemini, OpenAI, stub, UAT)
app/               Electron desktop app (main.js, preload.js, src/, electron-builder.json)
cli/               CLI entry point (start, status, resume, uat-pass, uat-fail, raise-cap)
config/            Pricing rates per provider, signal enums
docs/              Architecture specs, ADRs, plans (docs/superpowers/), archive (docs/archive/)
ds-kit/            Design system kit shared by app and web
hooks/             Vault ACL enforcement (vault-acl.js)
infra/             Compose files, LiteLLM config, key rotation and secret scripts
logs/              Runtime logs -- NOT committed
orchestrator/      State machine, agent loops, hosted layer, cost tracker, telemetry (+ test/)
runs/              Run snapshots and cost reports -- NOT committed
schemas/           handover.schema.json, project.schema.json, signals.js
scripts/           validate-handovers.js, validate-project-yaml.js, secret-scan.js, check-pins.js, mint-dev-jwt.js
skills/            Repo-shipped skill sources (54 skills) injected into pipeline agent prompts
tests/             Root-level Jest tests (telemetry, pricing, signal-extractor, run-recovery, ...)
the-question/      Claude Code plugin (Vic Sage investigator persona: BOARD.md, QUESTION.md, skills/)
vault/             Shared agent memory -- NOT committed
web/               Static hosted web client (index, signup, dashboard, callback), built by build:web
```

## Architecture

### State Machine (12 States)

```
INIT -> INPUT_RUNNING -> INPUT_COMPLETE -> BUILD_RUNNING -> BUILD_COMPLETE
     -> QA_RUNNING -> QA_COMPLETE -> UAT_RUNNING -> UAT_PACKAGED -> OWNER_UAT
     -> PHASE_COMPLETE   (terminal)
     -> ABORTED          (terminal)
```

Source: `orchestrator/states.js` (STATES enum + TRANSITIONS map).

### Agent Loops

| File | Agent | Provider | Role |
|------|-------|----------|------|
| `orchestrator/input-ai-loop.js` | Input AI | Gemini | Requirements gathering; compresses every 10 turns |
| `orchestrator/build-ai-loop.js` | Build AI | Claude | Implementation; Build Completion Signal or Blocking Signal |
| `orchestrator/qa-ai-loop.js` | QA AI | OpenAI | Skeptical review of the Staging List delta since Checkpoint |
| `orchestrator/uat-create-loop.js` | UAT Create | deterministic | Packages test scripts; no LLM inference |

### Hosted Layer

Request path for a hosted run:

```
HTTP -> orchestrator/server.js (dispatch, health, static web)
     -> orchestrator/api-router.js (JSON routes: /wallet, /runs, /runs/:id, /wallet/topup)
     -> orchestrator/auth.js + jwt-verify.js (token -> tenantContext; never from request params)
     -> orchestrator/tenant-scope.js (every read/write scoped to the tenant)
     -> orchestrator/wallet.js + cap-guard.js (balance check, per-run cap, daily-ceiling.js)
     -> orchestrator/services.js (startRun / resumeRun / getRun / listRuns / createTopUp)
     -> orchestrator/index.js executeRun()
```

Stripe webhook entry: `POST /stripe/webhook` is handled in `orchestrator/server.js` dispatch (raw body,
signature verified) by `orchestrator/stripe-webhook-endpoint.js`, which calls `stripe-webhook.js` to
credit the tenant ledger (`ledger.js`, `tenant-ledger.js`, `tenant-store.js`). Ledger and tenant state
move to Postgres on Neon for production (ADR 0002). Low-balance alerts: `orchestrator/alerts.js`.
<!-- deploy-notes -->

### Handover Envelope Protocol (ADR-003)

YAML frontmatter + Markdown body; `source_files` holds SHA256-pinned Artifact references; routing
metadata `from_agent`, `to_agent`, `status`; JSON signals embedded in agent text trigger transitions.
Schema: `schemas/handover.schema.json`.

### Vault Memory (Two-Level)

```
/vault/memory/           Global cross-project memory
/vault/docs/             Global docs
/vault/{project-slug}/   Per-project memory (input, build, qa, uat sub-zones)
```

ACL enforced by `hooks/vault-acl.js` from `vault/.vault-acl.json` (schema 1.1). Violations go to
`logs/acl-violations.log`.

### Staging List and QA Checkpoints

Staging List: `/vault/{project-slug}/memory/qa/pending-review.md`. QA AI reads only the delta since its
last `[CHECKPOINT] run=... at=...` marker (see `orchestrator/qa-staging-cursor.js`). Run Snapshot
(`runs/{run_id}/snapshot.json`) is distinct and used for orchestrator crash recovery.

### Cost Tracking

List prices in USD per million tokens (source of truth: `config/pricing.js`, verified 2026-12-17). Stored internally as integer micro-USD per MTok.

| Provider | Model | Input | Output |
|----------|-------|-------|--------|
| Claude | claude-haiku-4-5-20251001 | 1 | 5 |
| Claude | claude-sonnet-4-6 | 3 | 15 |
| Claude | claude-opus-4-8 (also Claude _default) | 5 | 25 |
| Gemini | gemini-3.1-flash-lite | 0.25 | 1.50 |
| Gemini | gemini-2.5-flash (deprecated, routes to gemini-3.5-flash-lite) | 0.30 | 2.50 |
| Gemini | gemini-3.8-flash, 2027 rate (also deprecated gemini-2.5-pro) | 1.50 | 7.50 |
| Gemini | _default (gemini-4-carbon, highest listed) | 4 | 20 |
| OpenAI | gpt-6-luna (QA Low/Normal) | 0.10 | 0.50 |
| OpenAI | gpt-6.1-terra (QA High) | 1 | 5 |
| OpenAI | gpt-4o-mini, gpt-4o (shut down 2027-01-14, historical rows only) | 0.15 / 2.50 | 0.60 / 10 |
| OpenAI | gpt-5.6-sol (also OpenAI _default, QA Thinking mode) | 5 | 30 |
| stub | (test fixture) | 10 | 0 |
| local | (no cost) | 0 | 0 |

Claude cache write: 1.25x input (5-minute TTL); cache hit: 0.1x input. Not applied: Batch 50% discount, `inference_geo` 1.1x. Unknown models fall back to the provider `_default` row (highest current rate), so cost is over-estimated, never zero.

Cap enforcement in `orchestrator/cost-tracker.js`; breach advances state to ABORTED.

### Lazy Scaffolding

Build AI creates files, folders, schemas, and DB structures only when needed (ADR-010).

## Development Workflow

Platform is Windows 11 with PowerShell 7+ (Git Bash also available). Hook and path wording elsewhere in
older docs that says Linux is stale.

```bash
npm test                         # full Jest suite: orchestrator/test/ (49 files), tests/ (8 files)
npm run test:wire                # wire-proof tests only (hit real provider SDKs; need keys)
npx jest orchestrator/test/wallet.test.js            # one test file
npx jest orchestrator/test/wallet.test.js -t "name"  # one test by name
npm run check:pins               # verify pinned dependency versions (scripts/check-pins.js)
npm run validate:handover        # handover envelope validation
npm run validate:acl             # vault ACL hook validation
npm run server                   # start orchestrator/server.js (hosted backend)
npm run mint:jwt                 # mint a dev JWT for local API calls
npm run build:web                # vite build of web/ (vite.web.config.js)
npm run app                      # launch the Electron app
npm run app:dev                  # Electron app in dev mode
node cli/index.js start|status|resume|uat-pass|uat-fail|raise-cap
node scripts/validate-project-yaml.js
node scripts/secret-scan.js
```

### Add a New Agent Loop

1. Add loop file to `orchestrator/`. 2. Add or reuse an adapter in `adapters/`. 3. Register states and
transitions in `orchestrator/states.js`. 4. Wire dispatch in `orchestrator/index.js`. 5. Add pricing in
`config/pricing.js` if new provider. 6. Write tests in `orchestrator/test/`.

## Key Conventions

### Encoding (HARD RULE)

ASCII only in code, docs, and config. The global `~/.claude/settings.json` guard blocks writes
containing em-dash, en-dash, or smart quotes (use `--`, `-`, straight quotes). If a clean-ASCII edit
still fails, inspect the guard in `~/.claude/settings.json` instead of retrying.

### Domain Terminology

Use / Do NOT use: Input AI (not requirements agent) | Build AI (not coder) | QA AI (not reviewer) |
UAT Create (not test runner) | Sorter (not router) | Vault (not database) | Staging List (not review
queue) | Checkpoint (not cursor) | Handover (not message/payload) | Artifact (not attachment) |
Phase (not sprint) | Lazy Scaffolding. Full list in `CONTEXT.md`.

### Branches

Never commit on `main` or `master`; create a feature branch first. Enforcement is convention only
(optional hook: `.claude/skills/git-guardrails-claude-code/scripts/block-dangerous-git.sh` as a
PreToolUse Bash hook).

### Comments

Write no comments unless the WHY is non-obvious.

## Hooks

Project hooks in `.claude/settings.json` (SessionStart caveman/wiki/skill loaders, UserPromptSubmit
caveman tracker, PostToolUse `check-encoding.js` advisory). The only blocking hook is the global
PreToolUse encoding guard in `~/.claude/settings.json`. Edits to settings.json are hard-blocked by the
auto-mode classifier; ask the user to make them.

## Skill Audit Pipeline

Manual-run, in `.audit/` (docs: `.audit/README.md`): `node .audit/run.js --dry-run --limit 5` previews,
`node .audit/run.js --limit 10` runs live, `node .audit/determinism-check.js` checks scripts,
`bash .audit/install-hook.sh` installs the pre-push gate. CI scaffold
`.github/workflows/skill-audit.yml.disabled` is inert until renamed and given `ANTHROPIC_API_KEY`.

## CI

`validate-handover.yml` (PRs touching `vault/**/PHASE-*.md` or schemas) and
`validate-project-yaml.yml` (PRs touching `vault/**/project.yaml`).

## Key Source Files

`orchestrator/index.js` executeRun | `states.js` | `handover-producer.js` | `qa-staging-cursor.js` |
`snapshot.js` | `cost-tracker.js` | `telemetry.js` | `signal-extractor.js` | `adapters/base-adapter.js`
runWithRetry | `adapters/chat-factory.js` | `hooks/vault-acl.js` | `schemas/signals.js` |
`config/pricing.js` | `cli/index.js`.
