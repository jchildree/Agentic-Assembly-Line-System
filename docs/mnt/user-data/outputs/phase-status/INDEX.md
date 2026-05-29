# Phase Registry — Agentic Assembly Line

**Project:** Agentic Assembly Line (AAL)
**Governing Skill:** `phase-status-skill` v1.0
**Maintainer:** Joseph Childree
**Last Updated:** 2026-05-25
**Status Lexicon:** `DORMANT` · `UNBLOCKED` · `ACTIVE` · `FOCUS` · `COMPLETE` · `SUPERSEDED`
**Invariant:** At most **one** phase holds `FOCUS` at any time.

---

## Canonical Phase Registry

| Phase | Title                                       | Status     | Gating ADRs                          | Source of Record |
|-------|---------------------------------------------|------------|--------------------------------------|------------------|
| 01    | Foundation & Governance                     | **FOCUS**  | —                                    | Plan v1.1        |
| 02    | Shared Memory Substrate (LLM Wiki)          | DORMANT    | ADR-001, ADR-002                     | Plan v1.1        |
| 03    | Input AI                                    | DORMANT    | ADR-001, ADR-002, ADR-003, ADR-001A  | Plan v1.1        |
| 04    | Build AI                                    | DORMANT    | ADR-003, ADR-005, ADR-008            | Plan v1.1        |
| 05    | QA AI                                       | DORMANT    | ADR-002, ADR-003                     | Plan v1.1        |
| 06    | UAT Create                                  | DORMANT    | ADR-006                              | Plan v1.1        |
| 07    | Integration, Hardening, & Ratification      | DORMANT    | All above                            | Plan v1.1        |

---

## Current Snapshot

**FOCUS:** Phase 01 — Foundation & Governance. ADRs 001–004 drafted to `PROPOSED`. Awaiting Owner ratification.
**ACTIVE:** None.
**UNBLOCKED:** None (Phase 02 will unblock the moment ADR-001 + ADR-002 land in `ACCEPTED`).
**DORMANT:** Phases 02–07. Each waits on the ADRs listed above.
**COMPLETE:** None.
**SUPERSEDED:** None.

---

## Transition Authority

| Action                              | Authorized Actor      |
|-------------------------------------|-----------------------|
| Propose a phase transition          | Any agent or PM       |
| Ratify a phase transition           | **Owner only**        |
| Update this registry                | PM, Owner sign-off    |
| Update the Impact Matrix            | PM, gated by ADR PR   |

---

## Recent Transitions

| Date       | Phase | From         | To       | Triggering ADR(s) | Record File |
|------------|-------|--------------|----------|--------------------|-------------|
| 2026-05-25 | 01    | (new phase)  | FOCUS    | (initial registry) | —           |

---

## Related Documents

- ADR Registry: `/docs/adr/INDEX.md`
- Impact Matrix: `/docs/phase-status/IMPACT-MATRIX.md`
- Proposal Plan: `/Project_Proposal_Plan_AAL_v1.1.md`
- Governing skill: `phase-status-skill` v1.0

---

**Signed:** Joseph Childree
