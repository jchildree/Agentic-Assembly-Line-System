# ADR → Phase Impact Matrix — Agentic Assembly Line

**Project:** Agentic Assembly Line (AAL)
**Maintainer:** Joseph Childree
**Last Updated:** 2026-05-25

Every ADR ratification PR is incomplete until this matrix is updated. CI enforces this rule.

---

## Matrix

| ADR      | Title                                                | Status     | Phases Touched | Effect                                                          |
|----------|------------------------------------------------------|------------|----------------|------------------------------------------------------------------|
| ADR-001  | Multi-Provider Agent Federation                      | PROPOSED   | 02, 03, 04, 05 | Phase 02 → UNBLOCKED (in combo with ADR-002)                     |
| ADR-002  | Memory Architecture — Single Vault with ACL Hook     | PROPOSED   | 02, 03, 05     | Phase 02 → UNBLOCKED (in combo with ADR-001)                     |
| ADR-003  | Handover Protocol — Provider-Neutral Envelope        | PROPOSED   | 03, 04, 05     | Phase 03 primary gate cleared (with 001 + 002)                   |
| ADR-004  | Phase Registry Binding & Governance                  | PROPOSED   | All            | Enables governance for every phase                               |
| ADR-005  | Caveman Compression Policy per Agent                 | DRAFT      | 04             | Phase 04 → UNBLOCKED when ACCEPTED                               |
| ADR-006  | UAT Mode Policy                                      | DRAFT      | 06             | Phase 06 → UNBLOCKED when ACCEPTED                               |
| ADR-007  | Web Search Policy                                    | DRAFT      | 03             | Phase 03 secondary gate                                          |
| ADR-008  | Language Scope Discipline                            | DRAFT      | 04             | Phase 04 secondary gate                                          |
| ADR-001A | Input AI Provider Selection                          | PLANNED    | 03             | Phase 03 final gate (provider-specific config locked)            |

---

## Rules

- Rows sorted by ADR ID, ascending.
- When an ADR is created, add a row in the same PR.
- When an ADR transitions PROPOSED → ACCEPTED, update the Status column and apply the listed Effect to the Phase Registry in the same PR.
- When an ADR is DEPRECATED or SUPERSEDED, the Effect reverses if and only if no other ADR provides the same gate.

---

## Pending Effects (When Current PROPOSED ADRs Are Accepted)

If the Owner ratifies ADR-001, ADR-002, ADR-003, and ADR-004 in this batch:

- Phase 01 → `COMPLETE` (exit criteria met: governance scaffolding shipped).
- Phase 02 → `UNBLOCKED` (memory substrate engineering may begin).
- Phase 03 partially unblocked, still waiting on ADR-001A and ADR-007.

The PM will issue a Phase Status Record for the 01 → COMPLETE and 02 → UNBLOCKED transitions in that PR.

---

**Signed:** Joseph Childree
