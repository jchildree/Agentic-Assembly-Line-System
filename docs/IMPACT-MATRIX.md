# ADR to Phase Impact Matrix -- Agentic Assembly Line

**Project:** Agentic Assembly Line (AAL)
**Maintainer:** Joseph Childree
**Last Updated:** 2026-05-31

Every ADR ratification PR is incomplete until this matrix is updated. CI enforces this rule. Status values match the ADR vocabulary: PROPOSED, ACCEPTED, DEPRECATED.

---

## Matrix

| ADR | Title | Status | Phases Touched | Effect |
|-----|-------|--------|----------------|--------|
| ADR-001 | Multi-Provider Agent Federation | ACCEPTED (2026-05-28) | 02, 03, 04, 05 | Phase 02 UNBLOCKED in combo with ADR-002; secret-scan precondition pending |
| ADR-001A | Input AI Provider Selection | ACCEPTED (2026-05-31) | 03 | Phase 03 final gate (provider config locked) |
| ADR-002 | Vault ACL Architecture | ACCEPTED (2026-05-31) | 02, 03, 05 | Phase 02 UNBLOCKED in combo with ADR-001 |
| ADR-003 | Handover Protocol | ACCEPTED (2026-05-31) | 03, 04, 05 | Phase 03 primary gate (with 001 + 002) |
| ADR-004 | Phase Registry Governance | ACCEPTED (2026-05-30) | All | Governance framework for every phase |
| ADR-005 | Caveman Compression Policy per Agent | ACCEPTED (2026-05-31) | 04 | Phase 04 secondary gate |
| ADR-006 | UAT Mode Policy | ACCEPTED (2026-05-31) | 06 | Phase 06 gate |
| ADR-007 | Web Search Policy | ACCEPTED (2026-05-31) | 03 | Phase 03 secondary gate |
| ADR-008 | Language Scope Discipline | ACCEPTED (2026-05-31) | 04 | Phase 04 secondary gate |
| ADR-009 | Sorter Memory Routing | ACCEPTED (2026-05-30) | 02, 05 | Memory routing layer; not a standalone phase gate |
| ADR-010 | Demand-Driven Build Scaffolding | ACCEPTED (2026-05-30) | 04 | Build AI behavioral policy; not a standalone gate |
| ADR-011 | QA Event-Driven Monitoring | ACCEPTED (2026-05-30) | 05 | QA invocation model; not a standalone gate |
| ADR-012 | Unified Cross-Provider Cost Report | ACCEPTED (2026-05-31) | 02-07 | Cost contract; cross-cutting, no single gate |
| ADR-013 | ADR Canonical Location and Index | ACCEPTED (2026-05-30) | Governance | Docs governance; no phase gate |

---

## Rules

- Rows sorted by ADR ID, ascending.
- When an ADR is created, add a row in the same PR.
- When an ADR transitions PROPOSED to ACCEPTED, update the Status column and apply the listed Effect to the Phase Registry in the same PR.
- When an ADR is DEPRECATED or SUPERSEDED, the Effect reverses if and only if no other ADR provides the same gate.

---

## Current Pending Effects

All 14 ADRs ACCEPTED as of 2026-05-31. The proof-of-wire deadlock is resolved: ADRs accept on decision; each listed wire proof is reclassified to a P0 acceptance criterion of its gating phase (ADR-004 Governance ADR Ratification clause).

Phase transitions now enabled:

- Phase 01 -> COMPLETE: gating ADRs all ACCEPTED.
- Phase 02 -> UNBLOCKED -> FOCUS: ADR-001 + ADR-002 ACCEPTED.
- Phases 03-06: gating ADRs ACCEPTED; each holds its wire proof as a phase P0 item, verified at that phase FOCUS -> COMPLETE.

Wire-proof-to-phase map: ADR-002 -> P02, ADR-003 -> P03, ADR-001A -> P03, ADR-007 -> P03, ADR-005 -> P04, ADR-008 -> P04, ADR-011 -> P05, ADR-006 -> P06.

---

**Signed:** Joseph Childree
