---
confidence: MEDIUM
source: ADR-001 ("Model version: adapter config only"), ADR-001A; gap vs Codex CLI config profiles + model_providers
suggested: 2026-05-29
topic: requirements/REQ-008 Adapter Configuration and Provider Management
---

# Suggestion: REQ-008 Adapter Configuration and Provider Management

Proposed new requirement document. ADR-001 defers model versions to "adapter config only" and ADR-001A leaves model version to adapter config, but no requirement defines how adapters are configured, where config lives, or how providers are selected.

**Status:** DRAFT
**Phase Gate:** Phase 02
**Source:** ADR-001, ADR-001A, gap vs Codex CLI

## Overview

Defines the configuration surface for the three lane adapters: model selection, provider endpoints, per-lane overrides, and a profile mechanism so a run can be pinned to a known-good provider/model set.

## Responsibilities

| Responsibility | Description |
|---------------|-------------|
| Config location | Single declarative config file (e.g. project.yaml or aal.config) read by the orchestrator at run start |
| Model selection | Each lane names a model version; not hard-coded in the ADR (ADR-001A) |
| Provider table | Provider endpoint + SDK settings per lane (Input/Build/QA) |
| Profiles | Named config sets (e.g. cheap, default, high) selectable per run |
| Per-lane override | Override model/provider for one lane without editing others |
| Validation | Orchestrator validates config (known providers, required keys present) before INIT |

## Constraints

| Constraint | Rule |
|-----------|------|
| No secrets in config | Credentials are env-only (see REQ-009); config holds references, not keys |
| Pinned versions | SDK/model versions pinned for reproducibility (ADR-001 drift risk) |
| Provider locks | Build = Claude Code SDK, QA = OpenAI API are locked (ADR-001); config selects versions, not lane providers |

## Why

ADR-001 and ADR-001A both push model version into "adapter config" but nothing specifies that config. A complete product (Codex CLI) centralizes this in `config.toml` with `model`, `model_providers`, and selectable profiles. AAL needs the equivalent so runs are reproducible and provider versions are explicit. Confidence MEDIUM: implied by two ADRs, not yet specified as a requirement.
