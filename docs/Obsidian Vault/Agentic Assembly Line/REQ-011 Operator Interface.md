# REQ-011 Operator Interface

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Phase Gate:** Phase 02
**Source:** ADR-001 (ACCEPTED), ADR-006 (ACCEPTED), AAL Orchestrator State Machine

## Overview

Defines the Owner-facing control surface for AAL: the commands and signals the Owner uses to drive and supervise a run. The Owner is the human in the loop (UAT sign-off, cost-cap, resume); this requirement specifies the interface that exposes those controls.

## Responsibilities

| Capability | Requirement |
|------------|-------------|
| Start run | Owner starts a run with a project + requirements |
| UAT sign-off | Owner sends explicit PASS/FAIL (ADR-006); green automated results never imply PASS |
| Cost-cap control | Owner raises the cap to resume from ABORTED (ADR-001 Cost Cap and Abort) |
| Resume | Owner resumes from the last good checkpoint; no full restart (State Machine) |
| Status inspection | Owner queries current run state + cost (REQ-010) |
| Notifications | Owner receives stall (> 5 min), cost-cap, and ACL-violation alerts |

## Constraints

| Constraint | Rule |
|-----------|------|
| Explicit sign-off | PASS/FAIL is an explicit Owner (or delegate) signal, never inferred (ADR-006) |
| Owner-accountable delegation | Delegate named in `project.yaml uat_delegate`; delegate signal accepted in place of Owner (ADR-006) |
| No silent state change | Every Owner control maps to one deterministic orchestrator transition |

## Interfaces

- Inputs: start-run command, PASS/FAIL signal, raise-cap signal, resume signal, status query.
- Outputs: run start, state transitions, Owner notifications (stall/cap/violation), status response.

## Acceptance

Wire proof verified at Phase 02 FOCUS -> COMPLETE (ADR-004 governance-ratification rule): each control above drives the expected orchestrator transition in a sample run; PASS/FAIL routing matches ADR-006.

## Related Notes

- [[REQ-006 Orchestrator]]
- [[REQ-010 Observability]]
- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-006 UAT Mode Policy]]
- [[AAL Orchestrator State Machine]]
