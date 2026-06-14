# REQ-013 Provider Failover and Stall Behavior

**Status:** ACCEPTED
**Ratified:** 2026-06-13 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-01
**Phase Gate:** Phase 07 (Integration)
**Source:** ADR-001 adapter backoff + ADR-001A risk: Gemini rate limits

## Overview

When a provider API is unreachable, rate-limited, or returns a retryable error, the orchestrator applies a defined wait-and-notify policy. Runs do not fail silently and do not retry indefinitely.

## Requirements

| ID | Requirement |
|----|-------------|
| R-013-01 | Each adapter implements exponential backoff on 429 and 5xx responses, starting at 2s and capped at 60s per attempt |
| R-013-02 | If a provider stall exceeds 5 minutes continuously, the orchestrator writes a Run Snapshot, emits an Owner notification (REQ-011), and stops cleanly with a non-zero exit |
| R-013-03 | Owner resumes a stall-stopped run via `--resume <run_id>`; the Run Snapshot is intact (see [[ADR-016 Run Snapshot and Resume Policy]]) |
| R-013-04 | A non-retryable provider error (401 invalid key, 403 quota permanently exhausted) writes a Run Snapshot, reports the specific HTTP status and error body to the Owner, and stops cleanly |
| R-013-05 | No adapter silently swallows a provider error and reports success to the orchestrator |
| R-013-06 | Provider assignment is fixed per ADR-001; AAL does not automatically substitute an alternate provider for a failed lane |
| R-013-07 | Each backoff attempt is logged to `logs/credential-use.jsonl` with `status: "error"` and the HTTP status code appended to the entry |

## Out of Scope

- Automatic provider substitution (fixed lanes per ADR-001)
- Network-level retries below the adapter layer (handled by provider SDKs)
- Load balancing across multiple accounts for the same provider

## Acceptance Criteria (Phase 07 P0)

1. Simulating a 429 response causes the adapter to retry with exponential backoff; the run does not fail on first attempt.
2. A simulated 10-minute provider outage causes the orchestrator to write a Run Snapshot, notify the Owner, and stop cleanly; the run does not silently hang.
3. A 401 response causes a Run Snapshot write, a human-readable error message identifying the provider and error, and a clean stop.
4. All retried attempts appear in `logs/credential-use.jsonl` with `status: "error"`.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]] -- rate limit backoff as risk mitigation (R-13)
- [[ADR-001A Input AI Provider Selection]] -- Gemini rate limit risk specifically
- [[ADR-016 Run Snapshot and Resume Policy]] -- resume after stall-triggered clean stop
- [[ADR-017 Audit Log Schema and Retention]] -- error entries in credential-use.jsonl
- [[REQ-011 Operator Interface]]
