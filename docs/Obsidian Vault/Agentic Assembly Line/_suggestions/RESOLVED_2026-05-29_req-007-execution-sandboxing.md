---
confidence: MEDIUM
source: gap vs Codex CLI sandbox_mode + approval_policy; REQ-002 Build AI executes code; ADR-002 (ACL covers memory only)
suggested: 2026-05-29
topic: requirements/REQ-007 Execution Sandboxing and Approval Policy
---

# Suggestion: REQ-007 Execution Sandboxing and Approval Policy

Proposed new requirement document. Build AI executes code through subagents (REQ-002) but no requirement governs the safety boundary of that execution. ADR-002 governs vault memory writes (ACL), not arbitrary code/command execution during a build.

**Status:** DRAFT
**Phase Gate:** Phase 04
**Source:** REQ-002 Build AI, gap vs Codex CLI

## Overview

Defines the sandbox in which Build AI (and its subagents) may execute commands and write files, plus the policy for when execution requires Owner approval. Mirrors the safety model of a complete agentic coding product.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Sandbox level | Declare the filesystem/network boundary for build execution (read-only, workspace-write, full-access tiers) |
| Default boundary | Default to workspace-write: writes confined to the project workspace; network off unless declared |
| Approval policy | Define when a command/edit needs Owner approval (never / on-failure / on-request / untrusted) |
| Escalation | A build step needing a wider boundary must request escalation, not assume it |
| Audit | Every command run and file written outside the vault is logged for the Auditing SubAgent |

## Constraints

| Constraint | Rule |
|-----------|------|
| No silent full access | Full-access execution requires explicit Owner opt-in per run |
| Network default off | Outbound network during build is denied unless the project declares it |
| Scope alignment | Sandbox writes respect the language scope (ADR-008) and vault ACL (ADR-002) |

## Why

Build AI runs code, the highest-risk action in the pipeline, with no stated execution boundary or approval gate. Codex CLI makes this a core requirement: `sandbox_mode` (read-only / workspace-write / danger-full-access) and `approval_policy` (untrusted / on-failure / on-request / never). AAL has no equivalent, which is a security gap. Confidence MEDIUM: the gap is inferred from REQ-002 behavior plus the Codex reference; no AAL ADR yet addresses code-execution sandboxing.
