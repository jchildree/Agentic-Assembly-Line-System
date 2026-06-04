# ADR-014 Self-Contained Single-Process Deployment

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-014
**Status:** ACCEPTED
**Ratified:** 2026-06-01 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-01
**Authors:** Joseph Childree
**Affected Layers:** Orchestration - Adapters - Distribution

---

## Context

ADR-001 through ADR-013 define what each agent does but none declares the deployment unit. AAL uses three external AI providers (Gemini, Claude Code, OpenAI), which a contributor could reasonably interpret as three separately deployable services. Without an explicit constraint, future changes could introduce adapter servers, inter-process calls, or container orchestration -- each breaking the self-contained guarantee.

The orchestrator in `orchestrator/index.js` already implements a single-process model. This ADR encodes it as a binding architectural constraint.

---

## Decision

AAL is a single Node.js process. The orchestrator, all adapters, the ACL hook, the Sorter, and the cost tracker run in one process invoked by `node orchestrator/index.js`. There are no separate adapter servers, no microservices, no container orchestration, and no inter-process API calls between AAL components.

The three AI providers are external network services accessed over HTTPS. That is the only network boundary in the system.

### Entry Point Contract

```
node orchestrator/index.js [--project-slug <slug>] [--handover <path>] [--resume <run_id>]
```

`npm install` at the repo root installs all runtime dependencies. No other startup commands are required.

### What "Self-Contained" Means

| In scope | Out of scope |
|----------|-------------|
| Orchestrator process | Gemini API (external) |
| All three adapters | Claude Code API (external) |
| ACL hook | OpenAI API (external) |
| Sorter | Target project's runtime environment |
| Cost tracker | |
| Checkpoint module | |
| Vault (local filesystem) | |

### What This Prohibits

- Adapter server processes that the orchestrator calls over HTTP
- Message queues between AAL components
- Separate credential-management services
- Any AAL component that requires a `docker-compose up` or equivalent

---

## Consequences

| Positive | Negative |
|----------|----------|
| Single `npm install` deploys the full system | Cannot scale individual adapters independently |
| No inter-process auth between AAL components | All adapters share one Node.js event loop and memory space |
| Single process = single credential scope | Long Build AI sessions hold process memory for their full duration |
| Distribution is one repo, one `node` invocation | |

---

## Acceptance Criteria (Phase 07 P0)

1. `npm install && node orchestrator/index.js --project-slug demo` starts a complete run with no additional process required.
2. No `package.json` script requires a separate server process to be running first.
3. Integration test suite passes in a clean environment with only `npm install` as setup.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]] -- defines adapter interface; adapters run in-process
- [[REQ-012 Self-Contained Distribution and Single Entry Point]] -- functional requirements derived from this constraint
- [[ADR Registry]]
