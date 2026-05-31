# REQ-010 Observability

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Phase Gate:** Phase 02
**Source:** ADR-001 (ACCEPTED), ADR-002 (ACCEPTED), ADR-012 (ACCEPTED), AAL Orchestrator State Machine

## Overview

Defines the minimum observability surface for an AAL run: structured logs, cost reports, and run-state visibility the Owner relies on to supervise and intervene. The orchestrator and adapters already emit logs and cost data (ADR-001, ADR-002, ADR-012); this requirement consolidates what must be observable into one testable contract.

## Responsibilities

| Concern | Requirement |
|---------|-------------|
| Run state | Orchestrator exposes current state + phase per run |
| Per-agent metrics | Each adapter invocation logs timing, tokens, cost |
| Cost tracking | Per-run `/runs/{run_id}/cost-report.json` + daily rollup `/runs/_daily-cost.json` (ADR-012) |
| ACL violations | Logged to `/logs/acl-violations.log` (ADR-002) |
| Retry counts | Retry/backoff events logged per adapter |
| Audit trail | All vault writes logged to `/logs/vault-writes.jsonl` (agent, path, timestamp, SHA-256) (ADR-002) |

## Constraints

| Constraint | Rule |
|-----------|------|
| Structured output | Logs and reports are machine-parseable (JSON or JSONL), not free prose |
| No secrets in logs | Credentials never written to logs or reports (ADR-009/R-15) |
| Owner-readable | Run state and cost surfaced to the Owner without reading raw log files |

## Interfaces

- Inputs: adapter return values (`status`, `costEstimate`), orchestrator state transitions, ACL hook events.
- Outputs: `/runs/{run_id}/cost-report.json`, `/runs/_daily-cost.json`, `/logs/acl-violations.log`, `/logs/vault-writes.jsonl`, run-state query response.

## Acceptance

Wire proof verified at Phase 02 FOCUS -> COMPLETE (ADR-004 governance-ratification rule): a sample run emits each artifact above; run state and cumulative cost are queryable mid-run.

## Related Notes

- [[REQ-006 Orchestrator]]
- [[REQ-011 Operator Interface]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-002 Vault ACL Architecture]]
- [[ADR-012 Unified Cross-Provider Cost Report]]
- [[AAL Orchestrator State Machine]]
