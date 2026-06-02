---
name: req-single-entry-point
description: Missing REQ for the self-contained single-entry-point distribution requirement -- no existing REQ covers packaging or startup
metadata:
  type: project
  confidence: HIGH
  source: User statement 2026-06-01 + orchestrator/index.js
  suggested: 2026-06-01
  topic: req/distribution
---

# Suggestion: REQ-012 Self-Contained Distribution and Single Entry Point

## Proposed REQ Content

**REQ-012 Self-Contained Distribution and Single Entry Point**

**Status:** PROPOSED
**Phase Gate:** Phase 07 (Integration)
**Source:** Owner design intent (2026-06-01)

### Overview

AAL ships as a single self-contained Node.js application. All components -- orchestrator, adapters, ACL hook, Sorter, cost tracker -- are included in one repo and start from one command. The three AI providers (Gemini, Claude Code, OpenAI) are external network services, not separate deployable components.

### Requirements

| ID | Requirement |
|----|-------------|
| R-012-01 | A single `npm install` in the repo root installs all runtime dependencies |
| R-012-02 | `node orchestrator/index.js` starts a complete AAL run; no other processes required |
| R-012-03 | No component of AAL requires a running server separate from the main process |
| R-012-04 | API keys for all three providers are supplied via environment variables; no hardcoded credentials |
| R-012-05 | The vault root is a local filesystem path; no external database or service required to store memory |
| R-012-06 | AAL runs on Node.js LTS (18+) on Windows, macOS, and Linux without platform-specific build steps |

### Out of Scope

- Network availability for the three AI providers (required but external)
- Optional CI/CD infrastructure for the target project being built

## Why

REQ-001 through REQ-011 cover functional requirements for each agent and subsystem. None captures the non-functional constraint that the whole system is a single self-contained application. The Owner stated this constraint on 2026-06-01. Without a REQ, acceptance criteria for Phase 07 integration cannot verify it.
