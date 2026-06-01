---
confidence: MEDIUM
source: ADR-006 (PASS/FAIL via CLI or Orchestrator UI), ADR-001 (resume from ABORTED); gap vs Codex CLI/exec interface
suggested: 2026-05-29
topic: requirements/REQ-011 Operator Interface and Run Control
---

# Suggestion: REQ-011 Operator Interface and Run Control

Proposed new requirement document. The Owner controls runs (PASS/FAIL signals, resume, cost cap) across several ADRs, but no requirement defines the operator surface that exposes those controls.

**Status:** DRAFT
**Phase Gate:** Phase 06
**Source:** ADR-006, ADR-001, gap vs Codex CLI

## Overview

Defines the Owner-facing control surface for a run: start, observe, signal UAT result, resume an aborted run, and adjust the cost cap. ADR-006 already states PASS/FAIL arrive "via CLI or Orchestrator UI"; this REQ specifies that surface.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Start run | Begin a run from INIT with a selected config profile (REQ-008) |
| PASS / FAIL signal | Explicit Owner action advancing UAT; FAIL carries structured fields (ADR-006) |
| Resume | Resume an ABORTED run from its checkpoint; raise the cost cap (ADR-001) |
| Status view | Show current state, cumulative cost, and pending signals |
| Non-interactive mode | A scriptable mode for unattended/CI-style runs |

## Constraints

| Constraint | Rule |
|-----------|------|
| Explicit signals | PASS/FAIL are deliberate Owner actions, never inferred from test output (ADR-006) |
| Owner-only control | Run control actions are Owner-authenticated; agents cannot self-advance UAT |
| Resume safety | Resume re-enters at the last good envelope; never a blind restart (ADR-001) |

## Why

Run control is referenced in ADR-006 (PASS/FAIL via CLI or UI) and ADR-001 (Owner resume / raise cap) but never specified as an interface requirement. A complete product (Codex CLI) provides both an interactive surface and a non-interactive `exec` mode for automation. This REQ would define start/observe/signal/resume in one place. Confidence MEDIUM: derived from ADR-006 + ADR-001, not yet a stated requirement.
