# ADR-004 Phase Registry Governance

**Status:** ACCEPTED
**Ratified:** 2026-05-30 (Owner sign-off -- Joseph Childree)
**Date:** 2026-05-25
**Affected Layers:** Governance - Orchestration - CI

## Decision

AAL adopts `phase-status-skill` v1.0 as-shipped. Canonical Phase Registry at `/docs/phase-status/INDEX.md`. Owner is sole authority for all phase transitions.

## Status Lexicon

`DORMANT`, `UNBLOCKED`, `ACTIVE`, `FOCUS`, `COMPLETE`, `SUPERSEDED`. Nothing else. CI rejects any other value.

## One-FOCUS Invariant

Only one phase holds FOCUS at any time. CI workflow `validate-phase-registry.yml` fails any PR that produces >1 FOCUS row. No override exists.

## Authority Table

| Action | Who |
|--------|-----|
| Propose a phase transition | Any agent or PM |
| Ratify a phase transition | Owner only |
| Update Phase Registry table | PM, with Owner sign-off |
| Promote ADR PROPOSED to ACCEPTED | Owner only |
| Mark a phase SUPERSEDED | Owner only, requires ADR |

## Governance ADR Ratification

Some ADRs record a decision whose only outstanding acceptance items require code that does not yet exist -- code built by the very phase the ADR gates. Gating that ADR's acceptance on that code deadlocks the phase: the ADR cannot accept, so the phase cannot leave DORMANT, so the code is never written.

Resolution: an ADR is ACCEPTED when its decision is Owner-ratified (document complete, internally consistent, alternatives recorded). Acceptance does not require working code. Any wire-proof or integration-test item an ADR lists is reclassified as a P0 acceptance criterion of the phase that ADR gates, and is verified at that phase's FOCUS -> COMPLETE -- not at ADR acceptance.

This matches established practice (ADR-001 accepted 2026-05-28 with its secret-scan precondition still pending) and the ordering already required here: gating ADRs must be ACCEPTED before a phase leaves DORMANT.

## Conflict Resolution Order

When Plan, Requirements, and ADR disagree on phase status:

1. Most recently ACCEPTED ADR
2. Most recent Requirements version
3. Project Plan
4. Memory or inferred state -- never used as primary evidence

Unresolved conflict = halt and ask Owner. No agent guesses.

## Transition Records

Every transition emits a record at `/docs/phase-status/PHASE-NN-STATUS-YYYY-MM-DD.md`. Records cite the triggering ADR(s) and satisfied exit criteria. Append-only.

## CI Workflows

| Workflow | Trigger | Check |
|----------|---------|-------|
| `validate-phase-registry.yml` | PR touching registry | Lexicon + one-FOCUS |
| `validate-adr-impact-matrix.yml` | PR creating/changing ADR | Impact matrix updated in same commit |
| `validate-adr-status-transitions.yml` | ADR status change | Owner is committer (CODEOWNERS) |

## Initial Phase Registry

| Phase | Title | Status | Gates |
|-------|-------|--------|-------|
| 01 | Foundation & Governance | FOCUS | -- |
| 02 | Shared Memory Substrate | DORMANT | ADR-001, ADR-002 |
| 03 | Input AI | DORMANT | ADR-001, ADR-002, ADR-003, ADR-001A |
| 04 | Build AI | DORMANT | ADR-003, ADR-005, ADR-008 |
| 05 | QA AI | DORMANT | ADR-002, ADR-003 |
| 06 | UAT Create | DORMANT | ADR-006 |
| 07 | Integration & Ratification | DORMANT | All above |

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR Registry]]
- [[AAL Phase Registry]]
- [[ADR-001 Multi-Provider Agent Federation]]
