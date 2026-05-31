# Handoff Readiness Design -- Agentic Assembly Line

**Status:** DRAFT (for Owner review)
**Date:** 2026-05-30
**Owner:** Joseph Childree
**Bar:** Senior developer driving a coding agent (Codex / Claude Code). "Codex-grade."
**Scope chosen:** Full shippable doc set.

## 1. Purpose

Define the documentation and artifact package required to hand the Agentic Assembly Line (AAL) to a coworker who will build it to shippable v1.0. The package must let a senior developer, augmented by a coding agent, build without re-deriving core contracts and without consulting the original author.

This is a spec for the handoff package, not the implementation plan. It enumerates the artifacts to create or finalize, their content, their acceptance criteria, and the rules for resolving conflicts between existing documents. Sequencing is produced by writing-plans.

## 2. Completeness Bar

A coding agent builds reliably from:

- Normative contracts as real files (schemas, interfaces) -- not prose.
- A repo skeleton, dependency manifest, and a run command.
- Per-component requirements and acceptance tests.
- Decision rationale (AAL already has this in 14 ADRs).

AAL's current gap profile: strong on why and on what-each-component-does, weak on executable contracts and build/run scaffolding. This spec closes the second half.

## 3. Current State

Solid and reused as-is: 14 ADRs (001, 001A, 002-013), REQ-001..005, AAL Orchestrator State Machine, AAL Vault Folder Layout, Project Proposal Plan v1.1, Risk Register, CONTEXT.md glossary, Excalidraw workflow set (01-04), wiki graph, Phase Registry + Impact Matrix.

Gaps are addressed by the bundles in Section 5.

## 4. Authoritative-Source Rule

Conflicts exist between the Plan and the ratified ADRs. The handoff package must declare a single precedence order and reconcile all docs to it before handoff. Precedence (highest first):

1. Most recently ACCEPTED ADR.
2. Ratified REQ documents.
3. Project Proposal Plan v1.1.
4. Wiki / Excalidraw / memory (illustrative, never authoritative).

Known conflicts to resolve under this rule:

- Vault layout: Plan v1.1 (sections 5 and 9) uses `/shared/`, `/qa-only/`, `/qa-reports/`, `/handover/`. ADR-002 and AAL Vault Folder Layout use `/vault/{project-slug}/memory/{input,build,qa}/` plus global `/vault/memory/...`. ADR-002 wins. The Plan must be corrected or annotated as superseded on this point.
- ADR location: Plan cites `/docs/adr/INDEX.md`. ADR-013 retired that path; ADRs are vault-canonical with `ADR Registry.md` as index. ADR-013 wins.

Reconciliation output: every superseded statement is corrected in place or marked with a pointer to the winning source. No silent divergence remains.

## 5. Deliverable Bundles

### A. Executable Contracts

Promote contracts from ADR prose to committed, machine-consumable files.

| Artifact | Path | Content | Source of truth | Acceptance |
|----------|------|---------|-----------------|------------|
| Handover schema | `/schemas/handover.schema.json` | Full JSON Schema draft-07 for the ADR-003 envelope (the ADR holds only an excerpt) | ADR-003 | Validates the ADR-003 example envelope with ajv; rejects a malformed envelope |
| ACL map | `/vault/.vault-acl.json` | The permission map embedded in ADR-002 | ADR-002 | `vault-acl.js` loads it; a legal write passes, an illegal write is denied |
| Adapter Interface contract | `/docs/contracts/adapter-interface.md` | Consolidated normative contract: `runAgent({handoverFilePath, runId, agentId, vaultRoot})` return shape, `status` enum (OK/BLOCKED/RETRYABLE/ERROR), `costEstimate` shape `{provider, usd, tokens_in, tokens_out, raw}`, env contract (`AAL_AGENT_ID`, `AAL_VAULT_ROOT`), retry budget (30 min / 6 retries) | Orchestrator State Machine + ADR-001 + ADR-012 | A new adapter can be written from this doc alone, no ADR reading required |

### B. Requirement Ratification

Bring the requirement set to complete and authoritative.

- Ratify REQ-006 Orchestrator, REQ-007 Execution Sandboxing, REQ-008 Adapter Configuration, REQ-009 Credential Management, REQ-010 Observability, REQ-011 Operator Interface from `_suggestions` (PENDING) into the vault.
- Finalize REQ-001..005 status from DRAFT to ratified.
- Acceptance: every system component (4 agents + orchestrator + memory + the 5 cross-cutting concerns) has one ratified REQ. No component is speced only inside an ADR.

### C. Repo Scaffold and Setup

Give the builder a skeleton to fill and a command to run.

- Repo skeleton doc + directories: `orchestrator/`, `adapters/`, `schemas/`, `hooks/`, `runs/`, `logs/`, matching the paths the ADRs reference. Lazy Scaffolding (ADR-010) governs file creation inside these; the top-level skeleton is fixed.
- `package.json` for the orchestrator application with pinned dependencies (ajv, minimatch, provider SDKs per ADR-001) and a documented Node version. Distinct from the existing `.claude/hooks/package.json`.
- `SETUP.md`: install steps, the three provider credential sets via environment variables (never in vault, per ADR-009/R-15), and how to run one sample project end to end.
- Acceptance: a fresh clone plus SETUP.md gets a developer to a runnable orchestrator process.

### D. CI and Test Strategy

Make the verification gates real.

- GitHub Actions workflows referenced across the ADRs but currently absent: `validate-handover.yml`, `validate-vault-acl.yml`, `validate-phase-registry.yml`, `validate-adr-impact-matrix.yml`, `validate-adr-status-transitions.yml`.
- Platform test strategy doc: unit and integration coverage for orchestrator state machine, adapters (against the interface contract), and hooks. Distinct from QA/UAT policy (ADR-006, ADR-011), which governs product output, not platform code.
- One golden end-to-end sample run: a fixture project carried Input -> Build -> QA -> UAT with committed expected handover envelopes and reports, usable as a regression baseline.
- Acceptance: the five workflows run in CI; the golden sample passes locally and in CI.

### E. Source Reconciliation

Apply Section 4 to the existing corpus.

- Correct the Plan v1.1 vault-layout and ADR-path conflicts.
- Complete the Risk Register: transcribe R-01..R-11, classify all rows by likelihood/impact (currently deferred).
- Acceptance: no document contradicts a ratified ADR; the Risk Register is whole and classified.

### F. HANDOFF.md Entrypoint

The one document the coworker opens first.

- Content: the elevator description, the tech stack (pinned), the build order (the phase ladder), a contract map (where each schema/interface lives), the run command, the authoritative-source list (Section 4), and the open-questions list (Section 8).
- Acceptance: a developer who reads only HANDOFF.md knows what to build, in what order, where the contracts are, and what is still undecided.

## 6. Definition of Handoff-Ready

All true:

- Every contract in Bundle A exists as a committed file and is validated by a test.
- Every component has a ratified REQ (Bundle B).
- A fresh clone reaches a runnable orchestrator via SETUP.md (Bundle C).
- The five CI workflows run and the golden sample passes (Bundle D).
- No document contradicts a ratified ADR (Bundle E).
- HANDOFF.md exists and indexes the package (Bundle F).
- All Section 8 open questions are resolved or explicitly deferred with an owner and a date.

## 7. Out of Scope

- Writing the orchestrator, adapter, or hook implementation code (that is the build the coworker performs).
- MCP-based federation (Plan defers to v2.0).
- Production deployment automation beyond CI validation.
- Resolving the ADR-002/003 ratification deadlock (tracked separately on branch `gov/adr-002-003-ratify-deadlock`); this spec assumes those ADRs are ACCEPTED.

## 8. Open Questions to Resolve Before Handoff

1. UAT default mode: confirm manual-default with automation opt-in (drives ADR-006, currently still a working assumption in Plan section 13).
2. Per-run cost cap in USD before orchestrator abort (Plan section 13 working assumption: 5.00).
3. Orchestrator behavior gaps named in REQ-006: retry policy specifics, cost-cap evaluation mid-agent vs at-boundary, crash recovery, concurrency model.
4. Input AI provider selection (ADR-001A, still PROPOSED) -- blocks REQ-001 finalization.

## 9. Sequencing Note

For writing-plans. Suggested order: E (reconcile, removes the worst hazard) and A (contracts) first, since B, C, D all depend on stable contracts and a single source of truth. B and C next. D after C (tests need the skeleton). F last (it indexes everything else). Bundle A item ordering: schema and ACL files before the adapter-interface doc.
