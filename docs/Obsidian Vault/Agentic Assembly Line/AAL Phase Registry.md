# AAL Phase Registry

Canonical registry of all AAL phases. One-FOCUS invariant enforced by CI. Owner-only transitions.

**Canonical file:** `/docs/phase-status/INDEX.md`
**Impact matrix:** `/docs/phase-status/IMPACT-MATRIX.md`

## Phase Table (as of 2026-06-02)

| Phase | Title | Status | Gating ADRs |
|-------|-------|--------|-------------|
| 01 | Foundation & Governance | COMPLETE | -- |
| 02 | Shared Memory Substrate | COMPLETE | ADR-001, ADR-002 |
| 03 | Input AI | COMPLETE | ADR-001, ADR-002, ADR-003, ADR-001A |
| 04 | Build AI | COMPLETE | ADR-003, ADR-005, ADR-008 |
| 05 | QA AI | FOCUS | ADR-002, ADR-003 |
| 06 | UAT Create | UNBLOCKED | ADR-006 |
| 07 | Integration & Ratification | DORMANT | All above |

## Phase Status (2026-06-02, updated Phase 05 implementation milestone)

All 14 ADRs ACCEPTED 2026-05-31; the proof-of-wire deadlock is resolved (ADR-004 Governance ADR Ratification clause -- ADRs accept on decision, wire proof becomes a phase P0 item).

- Phase 01 -> COMPLETE: governance scaffolding shipped, all gating ADRs ACCEPTED.
- Phase 02 -> COMPLETE: memory substrate shipped; 62/62 tests pass; all P0 wire-proof criteria met (2026-06-01).
- Phase 03 -> COMPLETE: Input AI shipped; 95/95 tests pass; all P0 wire-proof criteria met (2026-06-01).
- Phase 04 -> COMPLETE: Build AI shipped; 112/112 tests pass; all P0 wire-proof criteria met (2026-06-02).
- Phase 05 -> FOCUS: QA AI core implementation shipped on feat/phase-05-qa-ai; 153/157 tests pass (4 skipped: wire-proof guards). Remaining P0: live OPENAI_API_KEY wire-proof run (adapters/test/qa-ai-wire-proof.test.js written and committed). Phase transitions to COMPLETE when wire-proof passes.
- Phase 06 -> UNBLOCKED: gating ADR (ADR-006) ACCEPTED; carries wire proof as P0 at FOCUS -> COMPLETE.
- Phase 07 remains DORMANT until 03-06 complete.

One-FOCUS invariant holds: Phase 05 is the sole FOCUS.

## Status Lexicon

| Status | Meaning |
|--------|---------|
| DORMANT | Blocked, not started |
| UNBLOCKED | Gates cleared, can start |
| ACTIVE | Work in progress, not FOCUS |
| FOCUS | Current primary work item (only one allowed) |
| COMPLETE | Exit criteria met, locked |
| SUPERSEDED | Replaced by another phase definition |

## ADR Impact on Phases

| ADR | Phases Touched | Effect |
|-----|---------------|--------|
| ADR-001 | 02, 03, 04, 05 | Phase 02 UNBLOCKED (with ADR-002) |
| ADR-002 | 02, 03, 05 | Phase 02 UNBLOCKED (with ADR-001) |
| ADR-003 | 03, 04, 05 | Phase 03 primary gate cleared |
| ADR-004 | All | Enables governance for every phase |
| ADR-005 | 04 | Phase 04 UNBLOCKED when ACCEPTED |
| ADR-006 | 06 | Phase 06 UNBLOCKED when ACCEPTED |
| ADR-007 | 03 | Phase 03 secondary gate |
| ADR-008 | 04 | Phase 04 secondary gate |
| ADR-001A | 03 | Phase 03 final gate |
| ADR-012 | 02-07 | Cost report contract; supports ADR-001 cost cap; cross-cutting, no single gate |

---

## Related Notes

- [[AAL Project Overview]]
- [[ADR-004 Phase Registry Governance]]
- [[ADR Registry]]

> Mirror of the canonical phase registry at `docs/phase-status/INDEX.md` (ADR-004). Do not hand-edit; update the canonical file first.
