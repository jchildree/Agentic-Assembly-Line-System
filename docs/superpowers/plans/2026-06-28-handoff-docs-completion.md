# Handoff Documentation Completion Plan

**Status: COMPLETE** -- all 6 tasks shipped 2026-06-28.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the 6 prose-documentation items explicitly deferred by Owner in May 2026 from the handoff-readiness plan. All 6 are documentation-only -- no code changes.

**Architecture:** Two existing-doc edits (Tasks 1-2) plus four new markdown files (Tasks 3-6). No new dependencies. Tasks 1-2 are independent of each other. Tasks 3-5 are independent. Task 6 (HANDOFF.md) should follow Tasks 3-4, which it cross-references.

**Context for the engineer:** The original handoff-readiness plan (`docs/superpowers/plans/2026-05-31-handoff-readiness.md`) was written in May 2026 when the codebase was being scaffolded. By June 2026, phases 02-04, 09, and 10 are all complete. Tasks 3-6 must reflect the CURRENT evolved state of the codebase, not the early-stage specs in the original plan.

**Tech Stack:** Markdown only. No new dependencies. Verification uses `grep`/`rg` and `bash` path-existence checks.

---

## File Structure

| File | Responsibility | Change |
|------|----------------|--------|
| `docs/Project_Proposal_Plan_AAL_v1.1.md` | Project Proposal Plan | Modify: fix 12 stale vault-layout tokens |
| `docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md` | Master risk register | Modify: transcribe R-01..R-11, add Likelihood/Impact to all rows |
| `docs/contracts/adapter-interface.md` | Normative adapter contract | Create |
| `SETUP.md` | Install and run guide | Create |
| `docs/test-strategy.md` | Platform test strategy | Create |
| `HANDOFF.md` | Primary entrypoint doc for any new engineer or agent | Create |

---

## Task 1: Reconcile Plan v1.1 vault layout

**Files:**
- Modify: `docs/Project_Proposal_Plan_AAL_v1.1.md` (lines 24, 85, 89, 155-158, 187, 203, 269-272, 348)

- [ ] **Step 1: Verify stale tokens**

Run: `rg -n "qa-only|qa-reports|/shared/|/docs/adr/" "docs/Project_Proposal_Plan_AAL_v1.1.md"`
Expected: 12 matches across the lines listed above.

- [ ] **Step 2: Fix line 24 -- executive summary vault reference**

Find:
```text
**Single vault, ACL-enforced** -- QA's private memory lives in `/qa-only/`, programmatically isolated.
```
Replace with:
```text
**Single vault, ACL-enforced** -- QA's private memory lives in `{slug}/memory/qa/`, programmatically isolated via the ADR-002 ACL hook.
```

- [ ] **Step 3: Fix line 85 -- four-zone model reference**

Find:
```text
- LLM Wiki schema and Obsidian vault layout (four zones: `/shared/`, `/qa-only/`, `/qa-reports/`, `/handover/`).
```
Replace with:
```text
- LLM Wiki schema and Obsidian vault layout (ADR-002 zones: `memory/{input,build,qa}/` global + `{slug}/memory/{input,build,qa}/` per-project).
```

- [ ] **Step 4: Fix line 89 -- ADR path reference**

Find:
```text
- Phase Registry and ADR Registry under `/docs/phase-status/` and `/docs/adr/`.
```
Replace with:
```text
- Phase Registry and ADR Registry in `docs/Obsidian Vault/Agentic Assembly Line/` (ADR-013 vault-canonical).
```

- [ ] **Step 5: Fix lines 155-158 -- ASCII vault diagram**

Add a superseded note above the ASCII diagram block:
```text
> Layout corrected 2026-06-28 to ADR-002 zones (was the pre-ratification four-zone model). ADR-002 wins per the authoritative-source rule.
```

Then replace the four-zone lines inside the diagram:
```text
              |  | /shared/    Input+Build write  |  |
              |  | /qa-only/   QA only (private)  |  |
              |  | /qa-reports/ QA write, others R|  |
```
With:
```text
              |  | memory/input/   Input+Build write  |  |
              |  | memory/build/   Build write         |  |
              |  | memory/qa/      QA only (private)   |  |
```

- [ ] **Step 6: Fix line 187 -- deliverables /docs/adr/ reference**

Find:
```text
Deliverables: AAL repo skeleton, vault skeleton, `/docs/adr/INDEX.md`, `/docs/phase-status/INDEX.md`
```
Replace with:
```text
Deliverables: AAL repo skeleton, vault skeleton, `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md`, `docs/Obsidian Vault/Agentic Assembly Line/Phase Registry.md`
```

- [ ] **Step 7: Fix line 203 -- QA deliverable /qa-only/ reference**

Find:
```text
Deliverables: QA AI adapter (OpenAI), private memory wired to `/qa-only/`, UAT Report sub-flow
```
Replace with:
```text
Deliverables: QA AI adapter (OpenAI), private memory wired to `{slug}/memory/qa/` (ACL-enforced), UAT Report sub-flow
```

- [ ] **Step 8: Fix lines 269-272 -- ACL write-scope table section 9.1**

Replace the entire section 9.1 block (including its header and table) with:

```markdown
### 9.1 Agent Write Scopes

> Layout corrected 2026-06-28 to ADR-002 zones (was the pre-ratification four-zone model). ADR-002 wins per the authoritative-source rule.

| Agent | Write Scope | Read Scope |
|-------|-------------|------------|
| Input AI | `memory/input/**` + `{slug}/memory/input/**` + `{slug}/handover/PHASE-*-INPUT-TO-*.md` | `memory/**` + `{slug}/memory/input/**` + `{slug}/docs/**` + `{slug}/handover/**` |
| Build AI | `memory/build/**` + `{slug}/memory/build/**` + `{slug}/handover/PHASE-*-BUILD-TO-*.md` | `memory/**` + `{slug}/memory/input/**` + `{slug}/memory/build/**` + `{slug}/docs/**` + `{slug}/handover/**` |
| QA AI | `memory/qa/**` + `{slug}/memory/qa/**` + `{slug}/docs/**` + `{slug}/handover/PHASE-*-QA-TO-*.md` | `memory/**` + `{slug}/memory/**` + `{slug}/docs/**` + `{slug}/handover/**` |
| Orchestrator | `{slug}/handover/**` + `_metadata.yml` | `**` |
```

- [ ] **Step 9: Fix line 348 -- /docs/adr/INDEX.md reference**

Find:
```text
- [x] ADR backlog (ADR-001..004 PROPOSED; 005..008 DRAFT) committed at `/docs/adr/INDEX.md`.
```
Replace with:
```text
- [x] ADR backlog (ADR-001..004 PROPOSED; 005..008 DRAFT) committed at `docs/Obsidian Vault/Agentic Assembly Line/ADR Registry.md` (ADR-013 vault-canonical).
```

- [ ] **Step 10: Verify no stale tokens remain**

Run: `rg -n "qa-only|qa-reports|/shared/|/docs/adr/" "docs/Project_Proposal_Plan_AAL_v1.1.md"`
Expected: zero matches outside the superseded-pointer notes added in Steps 5 and 8.

- [ ] **Step 11: Commit**

```bash
git add "docs/Project_Proposal_Plan_AAL_v1.1.md"
git commit -m "docs: reconcile Plan v1.1 vault layout + ADR path to ratified ADR-002/013"
```

---

## Task 2: Complete Risk Register

**Files:**
- Modify: `docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md`
- Source: `docs/Project_Proposal_Plan_AAL_v1.1.md` section 10 (lines 280-296) -- risks 1-16 with Likelihood/Impact columns already filled in

- [ ] **Step 1: Read source risks**

Run: `sed -n '278,300p' "docs/Project_Proposal_Plan_AAL_v1.1.md"`
Expected: the risk table with 16 rows. Risks 1-11 are the source for transcription into the vault Risk Register; risks 12-16 already exist there but need Likelihood/Impact columns added.

- [ ] **Step 2: Replace the Risk Register file contents**

Replace the entire content of `docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md` with:

```markdown
# Risk Register

Master risk register for the Agentic Assembly Line. Source of record: `docs/Project_Proposal_Plan_AAL_v1.1.md`. ADR ratification PRs may add rows -- ADR authors are responsible for updating this register.

All rows classified 2026-06-28.

## All Risks

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R-01 | Cross-AI memory poisoning (Build writes mislead QA) | Medium | High | Write-scope discipline + ACL hook; CI scope check |
| R-02 | Infinite question loops in Input AI | Medium | Medium | Question budget per phase; timeboxed escalation |
| R-03 | Caveman compression loses information silently | Low | High | Caveman level per agent (ADR-005); originals retained in vault |
| R-04 | Phase FOCUS collision | Low | High | phase-status-skill one-FOCUS invariant; CI halt on conflict |
| R-05 | Skill drift between Claude-ITect-Skill and AAL | Medium | Medium | Version-pinned dependency (ADR-001, ADR-004) |
| R-06 | Web search hallucinations enter requirements | Medium | High | ADR-007 source citation + confidence flags |
| R-07 | Vault corruption kills all three AIs | Low | Critical | Git-tracked vault; daily snapshot tag; vault-lint pre-commit |
| R-08 | QA AI becomes lenient because it shares context | Medium | High | QA on different provider (ADR-001); private memory enforced by ACL |
| R-09 | UAT regressions across phases | Medium | Medium | UAT script versioning; regression suite re-runs prior-phase UAT on PR |
| R-10 | Owner unavailable when phase needs ratification | Medium | Low | Async approval workflow -- proposals sit in `docs/_pending/`, no timeout |
| R-11 | Doctor Who reference fatigue | Low | Cosmetic | Hard cap: one reference per output document |
| R-12 | Multi-vendor cost overrun | Medium | High | Per-run cost cap; orchestrator aborts at cap |
| R-13 | Rate-limit cascade (one provider slow blocks pipeline) | Medium | Medium | Exponential backoff per adapter; stalls over 5 min trigger Owner notification |
| R-14 | Provider API drift between releases | Medium | High | Pinned SDK versions per adapter; integration tests on minor-version bumps |
| R-15 | Cross-provider authentication leaks | Low | Critical | Credentials in environment only; pre-commit hook scans for committed keys |
| R-16 | ACL map misconfigured, all agents locked out | Low | High | ACL changes PR-reviewed by Owner; CI dry-runs hook on every change |

R-08 was strengthened -- provider diversity is now structural, not just folder-deep.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[AAL Project Overview]]
```

- [ ] **Step 3: Verify deferred content is removed**

Run: `rg -n "Not yet transcribed|Not yet formally classified|deferred" "docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md"`
Expected: no matches.

- [ ] **Step 4: Commit**

```bash
git add "docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md"
git commit -m "docs: complete Risk Register -- transcribe R-01..R-11, classify all rows"
```

---

## Task 3: Create adapter-interface.md

**Files:**
- Create: `docs/contracts/adapter-interface.md`
- Read first: `adapters/base-adapter.js` (runWithRetry signature), `adapters/chat-factory.js` (createRetryChatInterface signature)

- [ ] **Step 1: Create the contracts directory if missing**

Run: `test -d docs/contracts && echo "exists" || mkdir docs/contracts`

- [ ] **Step 2: Write the contract doc**

Create `docs/contracts/adapter-interface.md`:

```markdown
# Adapter Interface Contract

Normative contract for AAL provider adapters. A new adapter is writable from this doc alone.

Source ADRs: ADR-001 (status enum), ADR-005 (token logging), ADR-009 (credentials), ADR-012 (costEstimate shape).

---

## Agent Loop Pattern

Each provider uses two layers:

1. **Provider adapter** (`adapters/*.js`) -- thin SDK wrapper. Maintains conversation history, sends one message, extracts text and token counts, stall-detects via timeout. Returns a `createRetryChatInterface` handle.
2. **Agent loop** (`orchestrator/*-ai-loop.js`) -- owns the multi-turn conversation, signal extraction, handover reads/writes, and cost accumulation. Calls the adapter handle's `sendMessage`.

The orchestrator (`orchestrator/index.js`) calls the agent loop directly; it never calls the provider adapter.

---

## Chat Interface (`adapters/chat-factory.js`)

```js
const chat = createRetryChatInterface(callFn, {
  stall,           // ms before a stall error (default 300000 = 5 min)
  extractText,     // (response) => string
  extractUsage,    // (response) => { input_tokens, output_tokens }
  systemMessage,   // { role: 'user'|'system', content: string } | null
  onCompress,      // () => void -- called when history is compressed
  logRetry,        // (attempt, statusCode) => void | null
  retryOptions,    // passed to runWithRetry (see below)
  exhaustedMessage // string returned as last message when retries exhausted
});

const { text, usage } = await chat.sendMessage(userContent);
// text: string
// usage: { input_tokens: number, output_tokens: number }
```

---

## Retry Wrapper (`adapters/base-adapter.js`)

```js
const result = await runWithRetry(fn, {
  maxRetries:    6,         // default
  baseBackoffMs: 2000,      // default; doubles on each retry (exponential)
  maxBackoffMs:  60000,     // default; caps backoff
  budgetMs:      1800000    // default: 30 min wall-clock budget
});
// fn: async (attempt: number) => { status, reportFilePath, costEstimate }
// Returns the fn result, or { status: 'ERROR', reportFilePath: null, costEstimate: null }
// on budget/retry exhaustion.
```

A function passed to `runWithRetry` signals retryability via `status: 'RETRYABLE'`. Any other status short-circuits and returns immediately.

---

## Status Enum

| Value | Meaning |
|-------|---------|
| `OK` | Agent completed successfully; handover written |
| `BLOCKED` | Agent cannot proceed; issue handover written to Input AI |
| `RETURNED` | Agent returning issue to a prior stage (Build -> Input AI) |
| `RETRYABLE` | Transient error; retry wrapper will back off and retry |
| `ERROR` | Non-retryable failure; orchestrator handles |

---

## costEstimate Shape (ADR-012)

```js
{
  provider: 'claude' | 'gemini' | 'openai' | 'stub' | 'local',
  usd: number,        // total cost for this invocation
  tokens_in: number,
  tokens_out: number,
  raw: object         // provider-specific response metadata (may be null)
}
```

---

## Environment Contract

The orchestrator sets these env vars before invoking an agent loop; adapters must not override them.

| Var | Set by | Purpose |
|-----|--------|---------|
| `AAL_VAULT_ROOT` | orchestrator | Absolute path to vault root |
| `GEMINI_API_KEY` | operator env | Gemini credentials (Input AI) |
| `OPENAI_API_KEY` | operator env | OpenAI credentials (QA AI) |
| (none for Build AI) | -- | Build AI authenticates via the local `claude` CLI login, not an env var |

Credentials must come from env or secret manager only -- never from vault (ADR-009, R-15).

---

## Retry Budget

- 6 retries max, 30-minute wall-clock budget.
- Stalls over 5 min (300 s) trigger a stall error (`err.code === 'STALL'`).
- Stall errors are RETRYABLE. Auth errors (401/403 or CLI auth phrases) are NOT retryable and pause the run for relogin.

---

## Minimal No-Op Adapter Example

```js
// adapters/stub.js -- satisfies the adapter contract with deterministic responses
const { createRetryChatInterface } = require('./chat-factory');

function createStubChat(responses) {
  let i = 0;
  return createRetryChatInterface(
    async () => ({
      choices: [{ message: { content: responses[i++] || 'done' } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 }
    }),
    {
      extractText: r => r.choices[0].message.content,
      extractUsage: r => ({ input_tokens: r.usage.prompt_tokens, output_tokens: r.usage.completion_tokens })
    }
  );
}

module.exports = { createStubChat };
```
```

- [ ] **Step 3: Verify cross-references resolve**

Run: `rg -n "createRetryChatInterface|runWithRetry|RETRYABLE|costEstimate" docs/contracts/adapter-interface.md`
Expected: all four terms present.

- [ ] **Step 4: Commit**

```bash
git add docs/contracts/adapter-interface.md
git commit -m "docs: add consolidated adapter-interface contract (Bundle A)"
```

---

## Task 4: Create SETUP.md

**Files:**
- Create: `SETUP.md` at repo root
- Read first: `package.json` (scripts section), `cli/index.js` (command list)

Note: skeleton dirs (`orchestrator/`, `adapters/`, etc.) and `package.json` already exist. This task creates only the SETUP.md doc.

- [ ] **Step 1: Write SETUP.md**

Create `SETUP.md` at repo root:

```markdown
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

## Electron App (optional)

```sh
npm run app:dev   # Vite dev server for the React frontend
npm run server    # Backend API server (requires tenant/auth config for full flow)
```

The Electron app surfaces a Wallet/Run dashboard. For the local subscription test flow see `docs/superpowers/plans/2026-06-18-phase-10-commercial-platform.md`.
```

- [ ] **Step 2: Verify key paths referenced exist**

```sh
for p in package.json cli/index.js schemas/handover.schema.json runs/_golden/hello-world; do
  test -e "$p" && echo "ok $p" || echo "MISSING $p"
done
```
Expected: `ok` for all four.

- [ ] **Step 3: Commit**

```bash
git add SETUP.md
git commit -m "docs: add SETUP.md install and first-run guide (Bundle C)"
```

---

## Task 5: Create docs/test-strategy.md

**Files:**
- Create: `docs/test-strategy.md`
- Read first: run `ls orchestrator/test/*.test.js adapters/test/*.test.js schemas/test/*.test.js 2>/dev/null` to get current file list

- [ ] **Step 1: Confirm current test file list**

Run: `ls orchestrator/test/*.test.js adapters/test/*.test.js schemas/test/*.test.js 2>/dev/null`
Record the output -- use the actual file list in the doc, not the list below, if it differs.

- [ ] **Step 2: Write docs/test-strategy.md**

Create `docs/test-strategy.md`:

```markdown
# AAL Platform Test Strategy

This document governs testing of AAL platform code -- the orchestrator, adapters, hooks, and schemas. It does not govern product output quality (that is ADR-006 UAT policy and ADR-011 QA AI acceptance criteria).

## Test Layers

### Layer 1: Unit Tests

Pure-function and module-level tests. All I/O is mocked. Run with `npm test`.

Located in:
- `orchestrator/test/*.test.js` -- state machine, agent loops, cost tracker, handover producer, staging list, build/QA reports, snapshot, sorter, credentials, signal extractor, cap guard, wallet, billing, auth, trial controls
- `adapters/test/*.test.js` -- claude-code, gemini, qa-ai, stub, openai-image, gateway adapters
- `schemas/test/*.test.js` -- handover schema ajv validation

### Layer 2: Integration Tests

End-to-end run-loop tests using the stub adapter. Verify state transitions from INIT through PHASE_COMPLETE, cap-breach pause/resume, Build-error-loops-back, auth-pause flows, and tenant-aware runs.

File: `orchestrator/test/integration.test.js`

### Layer 3: Wire Proofs

Live API round-trips that prove each provider adapter can reach its provider. Tests are skipped when API keys are absent (guarded by env var presence).

Files:
- `orchestrator/test/claude-code-wire-proof.test.js` -- Anthropic SDK (Build AI)
- `orchestrator/test/gemini-wire-proof.test.js` -- Google Generative AI (Input AI)

Wire proofs assert: `tokens_in > 0`, `tokens_out > 0`, correct `costEstimate` shape.

### Layer 4: Schema Fixture Validation

The golden end-to-end fixture at `runs/_golden/hello-world/` is validated against `schemas/handover.schema.json` on every integration test run.

## Coverage by Module

| Module | Test File | Coverage Goal |
|--------|-----------|---------------|
| State machine | `states.test.js` | All transitions including build-never-aborts and auth-pause |
| Input AI loop | `input-ai-loop.test.js` | Multi-turn conversation, question budget, handover write |
| Build AI loop | `build-ai-loop.test.js` | Signal extraction, handover read/write, stall detection |
| QA AI loop | `qa-ai-loop.test.js` | Delta read, checkpoint write, approved/blocked signal |
| UAT Create | `uat-create-loop.test.js` | UAT package generation |
| Handover producer | `handover-producer.test.js` | Schema validation, SHA-pinning, YAML serialization |
| Staging list | `staging-list.test.js` | Delta read, checkpoint marker, append |
| Run snapshot | `snapshot.test.js` | Write/read round-trip, crash recovery |
| Cost tracker | `cost-tracker.test.js` | Per-lane accumulation, cap enforcement |
| Telemetry | `telemetry.test.js` | JSONL event log emission |
| Build report | `build-report.test.js` | HTML artifact generation |
| QA report | `qa-report.test.js` | HTML artifact generation |
| Sorter | `sorter.test.js` | Memory routing decisions |
| Credentials | `credentials.test.js` | Auth credential management |

## Running Specific Suites

```sh
npm test                                            # all suites
npx jest orchestrator/test/states.test.js           # state machine only
npx jest --testPathPattern=wire-proof               # wire proofs only (requires API keys)
npx jest orchestrator/test/integration.test.js      # integration only
```

## Golden Baseline

`runs/_golden/hello-world/` is a committed Input->Build->QA->UAT envelope chain. All envelopes validate against `schemas/handover.schema.json`. If the schema changes and this validation fails, update the golden envelopes -- it is a breaking change.

## Out of Scope

- Product output correctness (ADR-006, ADR-011 UAT)
- The running LiteLLM gateway or GCP Secret Manager (app-composition, tested at deploy)
- OAuth/keychain flows (external; the in-repo seams are unit-tested with mocks)
- The Electron app renderer (manual-verify via `npm run app:dev`)
```

- [ ] **Step 3: Verify cross-references**

Run: `rg -n "golden|wire-proof|integration.test" docs/test-strategy.md`
Expected: all three terms present.

- [ ] **Step 4: Commit**

```bash
git add docs/test-strategy.md
git commit -m "docs: add platform test strategy (Bundle D)"
```

---

## Task 6: Create HANDOFF.md

**Files:**
- Create: `HANDOFF.md` at repo root
- Prereq: Tasks 3 and 4 complete (HANDOFF.md cross-references both)

- [ ] **Step 1: Verify prereq files exist**

```sh
for p in SETUP.md docs/contracts/adapter-interface.md docs/test-strategy.md schemas/handover.schema.json vault/.vault-acl.json hooks/vault-acl.js; do
  test -f "$p" && echo "ok $p" || echo "MISSING $p"
done
```
Expected: `ok` for all six. Complete the relevant task first if any are MISSING.

- [ ] **Step 2: Write HANDOFF.md**

Create `HANDOFF.md` at repo root:

```markdown
# Agentic Assembly Line -- Handoff Document

The one doc to open first. Everything else is reachable from here.

## What This Is

A three-agent software delivery pipeline. Specialist AI agents run on separate LLM providers and exchange work through filesystem-mediated Handover envelopes. No in-process state crosses provider boundaries. A thin Node.js orchestrator (state machine) coordinates invocations; it does not run inference.

Pipeline order:

```text
Input AI (Gemini) -> Build AI (Claude CLI) -> QA AI (OpenAI) -> UAT Create (deterministic)
```

## Tech Stack (pinned)

See `package.json` for exact versions.

| Component | Technology |
|-----------|-----------|
| Orchestrator | Node.js >= 20 (CommonJS) |
| Input AI | Google Generative AI (`@google/generative-ai`) |
| Build AI | Anthropic Claude via local `claude` CLI |
| QA AI | OpenAI (`openai`) |
| Handover validation | `ajv` + `ajv-formats` (JSON Schema draft-07) |
| Envelope parsing | `gray-matter` (YAML frontmatter + Markdown body) |
| ACL enforcement | `minimatch` glob patterns |
| Tests | Jest 29 |
| App (optional) | Electron 31 + Vite + React 18 |

## Phase Status (as of June 2026)

| Phase | Description | Status |
|-------|-------------|--------|
| 01 | Scaffolding + ADR ratification | COMPLETE |
| 02 | Shared Memory Substrate (state machine, vault ACL, cost tracker, CLI) | COMPLETE |
| 03 | Input AI (Gemini adapter, requirements loop, handover producer) | COMPLETE |
| 04 | Build AI (Claude adapter, implementation loop, handover to QA) | COMPLETE |
| 05-08 | QA AI, UAT Create, integration, orchestrator hardening | COMPLETE |
| 09 | Cost Ledger + Electron dashboard | COMPLETE |
| 10 | Commercial Platform (tenant isolation, wallet, Stripe, gateway) | COMPLETE (in-repo seams; infra external) |

## Contract Map

| Contract | File |
|----------|------|
| Handover envelope schema | `schemas/handover.schema.json` |
| Vault ACL permission map | `vault/.vault-acl.json` |
| ACL enforcement hook | `hooks/vault-acl.js` |
| Adapter interface contract | `docs/contracts/adapter-interface.md` |
| Platform test strategy | `docs/test-strategy.md` |
| Install and run guide | `SETUP.md` |
| Domain vocabulary and avoid-lists | `CONTEXT.md` |

## Start Here (new engineer)

1. Read `CONTEXT.md` -- canonical vocabulary. The avoid-lists are enforced.
2. Read `CLAUDE.md` -- repo layout, architecture, conventions, active hooks.
3. Follow `SETUP.md` -- install, credentials, `npm test`, start a run.
4. Read `docs/contracts/adapter-interface.md` -- adapter pattern before touching any adapter.

## Architecture (12 States)

```text
INIT -> INPUT_RUNNING -> INPUT_COMPLETE -> BUILD_RUNNING -> BUILD_COMPLETE
     -> QA_RUNNING -> QA_COMPLETE -> UAT_RUNNING -> UAT_PACKAGED -> OWNER_UAT
     -> PHASE_COMPLETE   (terminal)
     -> ABORTED          (terminal)
```

Build errors never abort -- they produce a RETURNED handover to Input AI and loop back to INPUT_RUNNING. Auth errors pause the run resumably.

## Key Source Files

| File | Purpose |
|------|---------|
| `orchestrator/index.js` | `executeRun()` -- main state machine loop |
| `orchestrator/states.js` | STATES enum, TRANSITIONS map |
| `orchestrator/handover-producer.js` | Reads/validates Handover, SHA-pins artifacts |
| `orchestrator/cost-tracker.js` | Per-lane cost accumulation, cap enforcement |
| `orchestrator/auth-error.js` | Genuine auth failure detection |
| `adapters/base-adapter.js` | `runWithRetry()` with exponential backoff |
| `adapters/chat-factory.js` | `createRetryChatInterface()` -- history and compression |
| `adapters/claude-code.js` | Build AI: Anthropic SDK chat + system prompt |
| `adapters/gemini.js` | Input AI: Google Generative AI chat + system prompt |
| `adapters/qa-ai.js` | QA AI: OpenAI chat + system prompt (skeptical review) |
| `hooks/vault-acl.js` | `checkWritePermitted()` -- vault ACL enforcement |
| `cli/index.js` | Operator CLI entry point |

## Commercial Platform Layer (Phase 10)

Tenant-aware commercial backend built on top of the core pipeline. All in-repo seams are unit-tested with mocks; external wiring (LiteLLM host, GCP Secret Manager, OAuth) happens at app composition.

| Module | Responsibility |
|--------|----------------|
| `orchestrator/tenant-scope.js` | Fail-closed tenant context + scoped vault paths |
| `orchestrator/wallet.js` | Idempotent credit/debit, balance query |
| `orchestrator/tenant-ledger.js` | Tenant-scoped append-only ledger |
| `orchestrator/stripe-webhook.js` | Verified Stripe webhook -> wallet credit |
| `adapters/stripe.js` | Stripe client seam (subscriptions, top-up, auth-hold) |
| `adapters/gateway.js` | LiteLLM virtual-key minting, log scrubbing |
| `orchestrator/daily-ceiling.js` | Per-tenant daily spend ceiling |
| `orchestrator/auth.js` | JWT token authentication seam |

## Open Items

These were open in May 2026 and are now resolved:

| # | Question | Resolution |
|---|----------|-----------|
| 1 | Manual UAT vs automated | ADR-006 ACCEPTED: manual default, opt-in automation |
| 2 | Per-run USD cost cap | Implemented: `orchestrator/cost-tracker.js` + `cli raise-cap` |
| 3 | Orchestrator concurrency/retry/crash-recovery | Implemented: `run-recovery.js`, `snapshot.js`, exponential backoff in `base-adapter.js` |
| 4 | Input AI provider | ADR-001A ACCEPTED: Gemini |

Currently open (business/infra, not blocking in-repo engineering):

- Concrete subscription tier pricing (apply infra-floor formula to real infra cost).
- Margin multiplier per provider.
- Self-hosted LiteLLM instance + GCP Secret Manager wiring.
- OAuth social/magic-link production auth flow.
```

- [ ] **Step 3: Verify cross-references in HANDOFF.md**

Run:
```sh
rg -n "SETUP.md|adapter-interface|CONTEXT.md|CLAUDE.md|test-strategy" HANDOFF.md
```
Expected: all five referenced docs present in the output.

- [ ] **Step 4: Commit**

```bash
git add HANDOFF.md
git commit -m "docs: add HANDOFF.md primary entrypoint (Bundle F)"
```

---

## Definition of Done

- [ ] Task 1: `rg "qa-only|qa-reports|/shared/|/docs/adr/" "docs/Project_Proposal_Plan_AAL_v1.1.md"` returns zero matches outside superseded-pointer notes.
- [ ] Task 2: `rg "Not yet transcribed|Not yet formally classified|deferred" "docs/Obsidian Vault/Agentic Assembly Line/Risk Register.md"` returns zero matches.
- [ ] Task 3: `docs/contracts/adapter-interface.md` exists with `createRetryChatInterface`, `runWithRetry`, `RETRYABLE`, and `costEstimate` all present.
- [ ] Task 4: `SETUP.md` exists with credential, CLI command, and golden-run sections.
- [ ] Task 5: `docs/test-strategy.md` exists covering all four test layers.
- [ ] Task 6: `HANDOFF.md` exists at repo root; all six contract-map files resolve.
