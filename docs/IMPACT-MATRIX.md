# ADR to Phase Impact Matrix -- Agentic Assembly Line

**Project:** Agentic Assembly Line (AAL)
**Maintainer:** Joseph Childree
**Last Updated:** 2026-05-30

Every ADR ratification PR is incomplete until this matrix is updated. CI enforces this rule. Status values match the ADR vocabulary: PROPOSED, ACCEPTED, DEPRECATED.

---

## Matrix

| ADR | Title | Status | Phases Touched | Effect |
|-----|-------|--------|----------------|--------|
| ADR-001 | Multi-Provider Agent Federation | ACCEPTED (2026-05-28) | 02, 03, 04, 05 | Phase 02 UNBLOCKED in combo with ADR-002; secret-scan precondition pending |
| ADR-001A | Input AI Provider Selection | PROPOSED | 03 | Phase 03 final gate (provider config locked) |
| ADR-002 | Vault ACL Architecture | PROPOSED | 02, 03, 05 | Phase 02 UNBLOCKED in combo with ADR-001 |
| ADR-003 | Handover Protocol | PROPOSED | 03, 04, 05 | Phase 03 primary gate (with 001 + 002) |
| ADR-004 | Phase Registry Governance | ACCEPTED (2026-05-30) | All | Governance framework for every phase |
| ADR-005 | Caveman Compression Policy per Agent | PROPOSED | 04 | Phase 04 secondary gate |
| ADR-006 | UAT Mode Policy | PROPOSED | 06 | Phase 06 gate |
| ADR-007 | Web Search Policy | PROPOSED | 03 | Phase 03 secondary gate |
| ADR-008 | Language Scope Discipline | PROPOSED | 04 | Phase 04 secondary gate |
| ADR-009 | Sorter Memory Routing | ACCEPTED (2026-05-30) | 02, 05 | Memory routing layer; not a standalone phase gate |
| ADR-010 | Demand-Driven Build Scaffolding | ACCEPTED (2026-05-30) | 04 | Build AI behavioral policy; not a standalone gate |
| ADR-011 | QA Event-Driven Monitoring | ACCEPTED (2026-05-30) | 05 | QA invocation model; not a standalone gate |
| ADR-012 | Unified Cross-Provider Cost Report | PROPOSED | 02-07 | Cost contract; cross-cutting, no single gate |
| ADR-013 | ADR Canonical Location and Index | ACCEPTED (2026-05-30) | Governance | Docs governance; no phase gate |

---

## Rules

- Rows sorted by ADR ID, ascending.
- When an ADR is created, add a row in the same PR.
- When an ADR transitions PROPOSED to ACCEPTED, update the Status column and apply the listed Effect to the Phase Registry in the same PR.
- When an ADR is DEPRECATED or SUPERSEDED, the Effect reverses if and only if no other ADR provides the same gate.

---

## Current Pending Effects

ACCEPTED so far: ADR-001, ADR-004, ADR-009, ADR-010, ADR-011, ADR-013.

No phase transition fires yet:

- Phase 01 -> COMPLETE requires ADR-002 and ADR-003 (both still PROPOSED).
- Phase 02 -> UNBLOCKED requires ADR-001 and ADR-002 (ADR-002 still PROPOSED).
- Phases 03-06 wait on their listed gates, all still PROPOSED.

Phase 01 remains FOCUS until the memory/handover ADRs (002, 003) are ratified -- which is blocked by their implementation-dependent exit criteria (the proof-of-wire deadlock noted at ratification time).

---

**Signed:** Joseph Childree
