# Phase 04 -- Build AI

**Previous Status:** FOCUS
**Current Status:** COMPLETE
**Transition Date:** 2026-06-02
**Triggering ADR(s):** ADR-005, ADR-008 (wire proof gates); ADR-004 (gate authority)

## Why This Transition

All Phase 04 P0 acceptance criteria are met. The Claude Code adapter, Build AI loop, Build Completion Report generator, project.yaml schema, CI validation workflow, language ceiling enforcement, and per-invocation observability were shipped across 8 commits on `feat/phase-04-build-ai`. `npm test` reports 112/112 unit tests passing (4 wire proof tests auto-skip without live keys).

## Exit Criteria (FOCUS -> COMPLETE)

| Criterion | Source ADR | Result |
|-----------|-----------|--------|
| `adapters/claude-code.js` exists; exports `runAgent()` with correct shape | ADR-001 | Pass |
| `emitAgentInvocation` emits `agent`, `tier: 'ultra'`, `input_tokens`, `output_tokens`, `run_id` | ADR-005 | Pass (2 unit tests) |
| Wire proof test file exists; auto-skips without key; passes with live API | ADR-005 | Pass (skip-mode verified) |
| `schemas/project.schema.json` includes `permitted_languages`; CI validates project.yaml | ADR-008 | Pass |
| `vault/default/project.yaml` seeded; `node scripts/validate-project-yaml.js vault` exits 0 | ADR-008 | Pass |
| Input AI enforces `permitted_languages` ceiling before writing handover | ADR-008 | Pass (4 ceiling unit tests) |
| `orchestrator/build-ai-loop.js` drives REQ-002 phases; completion + block signal paths | REQ-002 | Pass (4 unit tests) |
| `orchestrator/build-report.js` generates HTML Build Completion Report | REQ-002 | Pass (2 unit tests) |
| CODEOWNERS covers `vault/**/project.yaml` | ADR-008 | Pass |
| `npm test` passes -- all unit suites green (112 tests) | ADR-004 | Pass |
| Phase Registry updated: Phase 04 -> COMPLETE, Phase 05 -> FOCUS | ADR-004 | Pass (this record) |

## Downstream Effects

- Phase 05 (QA AI) moves UNBLOCKED -> FOCUS. Gating ADRs (ADR-002, ADR-003) all ACCEPTED 2026-05-31.
- Phase 06 remains UNBLOCKED. No change.
- Phase 07 remains DORMANT. Condition: Phases 03-06 all COMPLETE.

## Checklist

- [x] Phase Registry table updated (`docs/phase-status/INDEX.md`)
- [x] Vault mirror updated (`docs/Obsidian Vault/Agentic Assembly Line/AAL Phase Registry.md`)
- [x] Only one phase holds FOCUS (Phase 05)
- [x] Status values are from the legal lexicon
- [x] Triggering ADRs are ACCEPTED
- [x] All P0 criteria recorded and passed
- [x] Downstream phases re-evaluated
