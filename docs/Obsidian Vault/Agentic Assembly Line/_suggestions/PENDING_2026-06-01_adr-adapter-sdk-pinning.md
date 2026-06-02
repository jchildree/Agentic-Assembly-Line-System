---
name: adr-adapter-sdk-pinning
description: ADR formalizing how adapter SDK versions are pinned and what gates an upgrade -- ADR-001 mentions pinning as a risk mitigation only
metadata:
  type: project
  confidence: MEDIUM
  source: ADR-001 Mitigations section + risk R-14 in HTML proposal
  suggested: 2026-06-01
  topic: adr/dependencies
---

# Suggestion: ADR-014 Adapter SDK Version Pinning Contract

## Proposed ADR Content

**ADR-014 Adapter SDK Version Pinning Contract**

**Status:** PROPOSED
**Affected Layers:** Adapters - CI
**Parent ADR:** ADR-001

### Decision

Each adapter pins its provider SDK to an exact version in `package.json`. No floating ranges (`^`, `~`) for provider SDKs.

**Pinned packages (current):**

| Adapter | Package | Pin strategy |
|---------|---------|-------------|
| Gemini | `@google/generative-ai` | Exact version in `dependencies` |
| Claude Code | `@anthropic-ai/sdk` | Exact version in `dependencies` |
| OpenAI | `openai` | Exact version in `dependencies` |

**Upgrade gate:**

An SDK version bump requires all three of the following before merge:

1. The adapter's integration test suite passes against the new version.
2. A handover round-trip test (Input AI -> Build AI envelope) passes end-to-end.
3. The new version is recorded in a `CHANGELOG` entry with the date and the reason.

**Breaking change handling:**

If a provider deprecates an API endpoint used by an adapter, the adapter is updated before the old SDK version reaches end-of-life. The upgrade follows the same gate above.

### Why

ADR-001 lists "pinned SDK versions per adapter" as a risk mitigation for R-14 (Provider API breaking changes) but does not define the pinning strategy or upgrade process. Without this, contributors may use floating ranges or skip integration tests on bumps.

## Why

ADR-001 risk R-14 mentions pinning but leaves the contract undefined. Three separate SDK dependencies (Gemini, Anthropic, OpenAI) each have independent release cycles. An informal "keep it pinned" note is not sufficient when Phase 05 (QA AI) adds a third live SDK dependency.
