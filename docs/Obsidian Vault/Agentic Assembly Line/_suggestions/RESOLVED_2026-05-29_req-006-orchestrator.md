---
confidence: MEDIUM
source: ADR-001 (ACCEPTED), AAL Orchestrator State Machine.md, gap vs Codex CLI agent runtime
suggested: 2026-05-29
topic: requirements/REQ-006 Orchestrator
---

# Suggestion: REQ-006 Orchestrator

Proposed new requirement document. The orchestrator is the spine of the system (ADR-001, State Machine doc) yet has no REQ-### of its own; REQ-001..005 cover the four agents plus memory but not the runtime that drives them.

**Status:** DRAFT
**Phase Gate:** Phase 02
**Source:** ADR-001, AAL Orchestrator State Machine

## Overview

The Orchestrator is a thin Node.js state machine that drives a run end to end. It performs no inference. It invokes provider-specific adapters in order, mediates handovers through the filesystem, enforces the cost cap, and owns the terminal/resume lifecycle.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Run lifecycle | Drive states INIT -> INPUT/BUILD/QA -> UAT_PACKAGED -> OWNER_UAT -> PHASE_COMPLETE per the State Machine doc |
| Adapter invocation | Call each lane adapter via the `runAgent` contract; set `AAL_AGENT_ID` before each call |
| Envelope mediation | Validate the ADR-003 handover envelope on read before invoking the next adapter |
| Status handling | Branch on adapter `status` (OK/BLOCKED/RETRYABLE/ERROR) per ADR-001 |
| Cost-cap enforcement | Sum `costEstimate` across lanes; abort to ABORTED at boundary on breach (ADR-001 Cost Cap and Abort) |
| Abort and resume | Write checkpoint on ABORTED; resume from last good envelope when Owner raises cap |
| ACL guard | Halt an agent after 3 ACL violations in one run (State Machine doc) |
| Stall notification | Notify Owner on stalls > 5 min; enforce retry budget (30 min / 6 retries) |

## Constraints

| Constraint | Rule |
|-----------|------|
| No inference | Orchestrator never calls a model directly |
| No provider logic | Provider details live in adapters, not the orchestrator |
| Deterministic transitions | Every state change is driven by adapter `status` + envelope status, not heuristics |

## Interfaces

- Inputs: handover envelopes (ADR-003), adapter return values, Owner control signals (resume, raise cap).
- Outputs: adapter invocations, `/runs/{run_id}/cost-report.json` (ADR-012), checkpoints, Owner notifications.

## Why

The orchestrator is fully specified architecturally (ACCEPTED ADR-001 + the State Machine doc) but has no requirement document, unlike every agent it drives. A complete agentic product (Codex CLI) treats its agent runtime/loop as a first-class component with explicit behavior. This REQ would consolidate the run lifecycle, cost-cap, and abort/resume behavior already decided in ADR-001 into a testable requirement. Confidence MEDIUM: synthesized from two existing sources, not yet authored as a requirement.
