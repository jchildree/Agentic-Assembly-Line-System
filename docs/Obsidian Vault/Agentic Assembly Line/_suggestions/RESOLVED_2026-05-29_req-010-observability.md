---
confidence: MEDIUM
source: ADR-012 (cost report), AAL Orchestrator State Machine Cost Reporting, REQ-005 Auditing SubAgent; gap vs Codex CLI logging
suggested: 2026-05-29
topic: requirements/REQ-010 Observability and Cost Reporting
---

# Suggestion: REQ-010 Observability and Cost Reporting

Proposed new requirement document. Cost reporting (ADR-012) and run logs are referenced across ADRs and the State Machine doc, but no requirement consolidates run-level observability.

**Status:** DRAFT
**Phase Gate:** Phase 02
**Source:** ADR-012, AAL Orchestrator State Machine, REQ-005, gap vs Codex CLI

## Overview

Defines what the system records per run so the Owner can audit cost, progress, and failures: the unified cost report, run logs, and the audit trail. Distinct from REQ-005 (memory content) -- this is operational telemetry about the run itself.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Cost report | Per-run `/runs/{run_id}/cost-report.json` aggregating adapter `costEstimate` (ADR-012) |
| Daily rollup | `/runs/_daily-cost.json` accumulating per-run totals by date |
| Run log | Append-only log of state transitions, adapter calls, statuses, and stalls |
| Failure record | ABORTED runs record the breach reason + last good envelope (ADR-001) |
| Audit hook | Auditing SubAgent (REQ-005) can read run logs for cross-run review |

## Constraints

| Constraint | Rule |
|-----------|------|
| Deterministic timestamps | Log timestamps from a real clock, never model-generated |
| No secrets in logs | Logs and cost reports never contain credentials (REQ-009) |
| Append-only | Run logs and transition records are append-only for auditability |

## Why

Cost reporting is decided (ADR-012) and run logs are mentioned in the State Machine doc, but observability is scattered and unspecified as a requirement. A complete product (Codex CLI) ships logging/telemetry and session history as standard. This REQ would unify cost report, run log, and failure record into one testable surface. Confidence MEDIUM: assembled from ADR-012 + State Machine + REQ-005, not yet authored.
