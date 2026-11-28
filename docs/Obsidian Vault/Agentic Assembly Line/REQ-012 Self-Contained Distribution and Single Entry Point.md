# REQ-012 Self-Contained Distribution and Single Entry Point

**Status:** ACCEPTED
**Ratified:** 2026-06-13 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-01
**Phase Gate:** Phase 07 (Integration)
**Source:** Owner design intent (2026-06-01); see [[ADR-014 Self-Contained Single-Process Deployment]]

## Overview

AAL ships as a single self-contained Node.js application. All components run in one process started by one command. The three AI providers (Gemini, Claude Code, OpenAI) are external network services, not deployable components of AAL.

## Requirements

| ID | Requirement |
|----|-------------|
| R-012-01 | `npm install` at the repo root installs all runtime dependencies with no additional setup |
| R-012-02 | `node orchestrator/index.js` starts a complete AAL run; no other processes are required |
| R-012-03 | No AAL component requires a separate running server or daemon |
| R-012-04 | API keys for all three providers are supplied via environment variables; no hardcoded credentials and no external credential service |
| R-012-05 | The vault root is a local filesystem path; no external database or service is required to store memory |
| R-012-06 | AAL runs on Node.js LTS (18+) on Windows, macOS, and Linux without platform-specific build steps |
| R-012-07 | `npm test` runs the unit test suite with all adapter network calls mocked; no API key required; suite must pass in a network-isolated environment |
| R-012-08 | `npm run test:wire` runs live-API wire-proof tests against real provider endpoints; requires API keys; not part of the default CI suite |

## Out of Scope

- Network availability for the three AI providers (required but external)
- Optional CI/CD infrastructure for the target project being built by AAL
- IDE or editor tooling

## Acceptance Criteria (Phase 07 P0)

1. A clean clone (`git clone` + `npm install`) produces a working AAL installation on Windows 11 and Ubuntu LTS.
2. `node orchestrator/index.js --project-slug demo` completes a full run (including all agent boundaries) with no manual server start.
3. `npm test` passes in an environment with no `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY` set.

---

## Related Notes

- [[ADR-014 Self-Contained Single-Process Deployment]] -- architectural decision that defines this constraint
- [[REQ-006 Orchestrator]]
- [[REQ-008 Adapter Configuration]]
- [[REQ-009 Credential Management]]


[[REQ-007 Execution Sandboxing]]