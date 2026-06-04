---
name: req-provider-failover
description: Missing REQ for graceful provider failover behavior -- what the orchestrator does when a provider is unreachable or rate-limited
metadata:
  type: project
  confidence: MEDIUM
  source: ADR-001A risk table (Gemini rate limits) + ADR-001 cost cap section
  suggested: 2026-06-01
  topic: req/resilience
---

# Suggestion: REQ-013 Provider Failover and Stall Behavior

## Proposed REQ Content

**REQ-013 Provider Failover and Stall Behavior**

**Status:** PROPOSED
**Phase Gate:** Phase 07 (Integration)
**Source:** ADR-001 Adapter backoff + ADR-001A risk: Gemini rate limits

### Overview

When a provider API is unreachable, rate-limited, or returns a retryable error, the orchestrator applies a defined wait-and-notify policy rather than failing silently or retrying indefinitely.

### Requirements

| ID | Requirement |
|----|-------------|
| R-013-01 | Each adapter implements exponential backoff on 429 and 5xx responses, starting at 2s, capped at 60s |
| R-013-02 | If a provider stall exceeds 5 minutes, the orchestrator emits an Owner notification (REQ-011) and pauses the run |
| R-013-03 | Owner can resume a paused run after a stall; the orchestrator injects the last checkpoint (if ADR-014 run-resume is accepted) |
| R-013-04 | A non-retryable provider error (401 invalid key, 403 quota exhausted permanently) immediately pauses the run and reports the specific error to the Owner |
| R-013-05 | No AAL component silently swallows a provider error and reports success |
| R-013-06 | Provider failover does NOT switch to an alternate provider for the same lane; provider assignment is fixed per ADR-001 |

### Out of Scope

- Automatic provider substitution (fixed lanes, no fallback provider per ADR-001)
- Network-level retries below the adapter (handled by provider SDKs)

## Why

ADR-001 and ADR-001A each mention exponential backoff and stall alerts as risk mitigations, but no REQ formally specifies the required behavior. Phase 05 and 06 add two more live provider connections. Without a REQ, stall behavior is implementation-defined per adapter and cannot be verified at Phase 07 integration.
