# REQ-007 Execution Sandboxing

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-29
**Phase Gate:** Phase 04
**Source:** gap analysis vs coding-agent runtime, ADR-001, ADR-010

## Overview

Build AI (and QA AI when running tests) executes generated code. Without an isolation boundary, generated code runs with the orchestrator's privileges -- file system, network, environment. This requirement defines the sandbox.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Isolated execution | Generated code runs in a sandbox -- container, VM, or restricted subprocess -- not the host |
| Filesystem scope | Sandbox sees only the project workspace; no host filesystem access |
| Network policy | Default deny; explicit allowlist per project if needed |
| Resource limits | CPU, memory, wall-clock, and disk caps to prevent runaway execution |
| Teardown | Sandbox is ephemeral; destroyed and recreated per build/test run |

## Constraints

| Constraint | Rule |
|-----------|------|
| Default deny | No network, no host FS, minimal capabilities unless project declares need |
| Per-run isolation | Fresh sandbox per build/test; no state bleed between runs |
| Language-agnostic | Sandbox model works across all declared languages (ADR-008) |

## Rationale

Build and QA run untrusted generated code. A shippable agentic product sandboxes execution as a first-class safety boundary. Without this, generated code would run with full orchestrator privileges.

## Open Decision

The isolation mechanism (container vs VM vs restricted subprocess) requires an ADR-level decision before implementation. The requirement (a default-deny, per-run, language-agnostic sandbox boundary) is locked.

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-010 Demand-Driven Build Scaffolding]]
- [[ADR-008 Language Scope Discipline]]
- [[REQ-002 Build AI]]
- [[REQ-006 Orchestrator]]
