# REQ-008 Adapter Configuration

**Status:** ACCEPTED
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-29
**Phase Gate:** Phase 03
**Source:** gap analysis vs coding-agent runtime, ADR-001, ADR-001A

## Overview

Each agent lane (Input, Build, QA) runs on a provider-specific adapter (ADR-001). This requirement defines how adapters are configured: provider selection, model selection, endpoint, and per-lane overrides.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Provider selection | Operator sets which provider backs each lane (declarative config) |
| Model selection | Per-lane model id, with a documented default |
| Endpoint config | Base URL / region per provider where applicable |
| Per-lane override | Each lane independently configurable without touching others |
| Validation | Config validated at startup; invalid config fails fast with a clear error |

## Constraints

| Constraint | Rule |
|-----------|------|
| Declarative | Config lives in a versioned file, not code |
| No secrets in config | Credentials come from the secret store (REQ-009), never the config file |
| Startup validation | Invalid or missing required config aborts the run with a clear message |

## Rationale

ADR-001 establishes the adapter layer but leaves configuration unspecified. A shippable product needs declarative, validated adapter config so an operator can swap providers/models without code changes.

## Open Decision

The exact config schema (file format, field names, defaults) needs design, tracked with the Adapter Interface contract. The requirement (declarative, per-lane, startup-validated, secret-free config) is locked.

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR-001A Input AI Provider Selection]]
- [[REQ-006 Orchestrator]]
- [[REQ-009 Credential Management]]
