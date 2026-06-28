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
