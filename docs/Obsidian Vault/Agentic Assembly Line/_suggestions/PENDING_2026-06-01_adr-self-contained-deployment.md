---
name: adr-self-contained-deployment
description: ADR for the constraint that AAL deploys as a single Node.js process -- no separate agent servers or microservices
metadata:
  type: project
  confidence: HIGH
  source: User statement 2026-06-01 + orchestrator/index.js structure
  suggested: 2026-06-01
  topic: adr/deployment
---

# Suggestion: ADR-014 Self-Contained Single-Process Deployment

## Proposed ADR Content

**ADR-014 Self-Contained Single-Process Deployment Constraint**

**Status:** PROPOSED
**Affected Layers:** Orchestration - Adapters - Distribution

### Decision

AAL is a single Node.js process. The orchestrator, all adapters (Gemini, Claude Code, OpenAI), the ACL hook, the Sorter, and the cost tracker all run in one process invoked by `node orchestrator/index.js`. There are no separate adapter servers, no microservices, no container orchestration, and no inter-process API calls between AAL components.

The three AI providers (Gemini, Claude Code, OpenAI) are accessed over HTTPS as external services. That is the only network boundary. The application itself is self-contained.

### Why This Needs an ADR

- ADR-001 through ADR-013 define what each agent does, but none declares the deployment unit.
- Without this constraint, a future contributor could reasonably split adapters into separate services -- breaking the self-contained guarantee.
- "Self-contained" affects packaging, dependency management, startup sequence, and distribution.

### Consequences

| Positive | Negative |
|----------|----------|
| Single `npm install` deploys the entire system | Cannot scale adapters independently (not a current need) |
| No inter-process network calls between AAL components | All adapters share the same Node.js event loop |
| Single process = single credential scope; no cross-service auth | |
| Distribution is one repo, one `node` invocation | |

### Entry Point Contract

`node orchestrator/index.js [--project-slug <slug>] [--handover <path>]`

No other startup commands are required after `npm install`.

## Why

User stated on 2026-06-01: "remember that this should be a self contained application even though it uses 3 separate Agent AIs." The orchestrator/index.js structure confirms the single-process model, but no ADR encodes this as a constraint future contributors must honor.
