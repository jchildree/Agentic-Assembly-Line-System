# REQ-009 Credential Management

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-29
**Phase Gate:** Phase 02
**Source:** gap analysis vs coding-agent runtime, ADR-002, Risk Register R-15

## Overview

AAL talks to multiple paid providers. Each needs an API credential. This requirement defines how credentials are stored, injected into adapters, and rotated -- without ever landing in the vault or git.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Secret storage | Credentials in env vars or a secret manager -- never in vault, config, or git |
| Injection | Orchestrator injects the right credential into each adapter at invocation |
| Rotation | Credentials rotatable without code change |
| Scope | Each credential scoped to its provider; least privilege |
| Audit | Credential use logged (which lane, when) -- never the secret value |

## Constraints

| Constraint | Rule |
|-----------|------|
| Never in vault | Credentials never written to the vault or any git-tracked file (R-15) |
| Env or manager | Supplied via environment or a dedicated secret manager only |
| Pre-commit scan | Secret scanner blocks any committed key (R-15 mitigation) |

## Rationale

Risk Register R-15 (credential leakage) is Critical and structural -- three providers, three key sets. A shippable product needs explicit credential handling.

## Open Decision

The mechanism (plain environment variables vs a dedicated secret manager such as Vault or SOPS) needs an operator decision. The requirement (no secrets in vault/git, env-or-manager supply, rotatable, scoped, audited) is locked.

## Related Notes

- [[ADR-002 Vault ACL Architecture]]
- [[REQ-006 Orchestrator]]
- [[REQ-008 Adapter Configuration]]
- [[Risk Register]]
