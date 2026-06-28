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
