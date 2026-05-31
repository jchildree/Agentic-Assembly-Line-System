---
confidence: MEDIUM
source: ADR-001 (credential leak risk + Mitigations Pending secret-scan precondition), .audit/hooks/pre-commit; gap vs Codex CLI auth
suggested: 2026-05-29
topic: requirements/REQ-009 Credential and Secret Management
---

# Suggestion: REQ-009 Credential and Secret Management

Proposed new requirement document. ADR-001 introduces three provider credentials and names a secret-scan hook as an operational precondition, but no requirement specifies how credentials are stored, scanned for, or rotated.

**Status:** DRAFT
**Phase Gate:** Phase 02
**Source:** ADR-001, .audit/hooks/pre-commit, gap vs Codex CLI

## Overview

Defines how provider credentials enter and live in the system: environment-only storage, the secret-scan gate that blocks accidental commits, and rotation. Covers the three locked/selected providers (Build = Anthropic, QA = OpenAI, Input = Gemini per ADR-001A).

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Env-only storage | Credentials read from environment only; never written to vault, repo, or config files (ADR-001) |
| Secret-scan gate | Pre-commit hook blocks commits containing provider key patterns (gitleaks or built-in fallback) |
| Precondition | No provider key may enter the repo before the secret-scan hook is installed (ADR-001 Mitigations Pending) |
| Rotation | Keys rotatable without code change; adapters re-read from env at run start |
| Least exposure | Each adapter sees only its own provider credential, not the others |

## Constraints

| Constraint | Rule |
|-----------|------|
| No keys in config | REQ-008 config references providers; keys stay in env |
| No keys in handover | Envelopes and artifacts never carry credentials |
| Override is logged | `git commit --no-verify` bypass of the scan is the operator's explicit choice |

## Interfaces

- Inputs: environment variables per provider; the installed pre-commit hook.
- Outputs: blocked commit on detection; redacted findings to the operator.

## Why

ADR-001 lists credential leak as a risk and makes the secret-scan hook a precondition for operational use, but the controls live only as ADR prose plus a hook script. A complete product (Codex CLI) treats auth/credential handling (API key vs sign-in, storage) as an explicit capability. This REQ would consolidate env-only storage, the scan gate, and rotation into a testable requirement. Confidence MEDIUM: grounded in ADR-001 + the committed hook, not yet a stated requirement.
