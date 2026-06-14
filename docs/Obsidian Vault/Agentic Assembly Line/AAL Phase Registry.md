# AAL Phase Registry

Canonical registry of all AAL phases. One-FOCUS invariant enforced by CI. Owner-only transitions.

**Canonical file:** `/docs/phase-status/INDEX.md`
**Impact matrix:** `/docs/phase-status/IMPACT-MATRIX.md`

## Phase Table (as of 2026-06-14)

| Phase | Title | Status | Gating ADRs |
|-------|-------|--------|-------------|
| 01 | Foundation & Governance | COMPLETE | -- |
| 02 | Shared Memory Substrate | COMPLETE | ADR-001, ADR-002 |
| 03 | Input AI | COMPLETE | ADR-001, ADR-002, ADR-003, ADR-001A |
| 04 | Build AI | COMPLETE | ADR-003, ADR-005, ADR-008 |
| 05 | QA AI | COMPLETE | ADR-002, ADR-003 |
| 06 | UAT Create | COMPLETE | ADR-006 |
| 07 | Integration & Ratification | COMPLETE | All above |
| 08 | Architecture Deepening | DORMANT | ADR-019 (proposed) |

## Phase Status (2026-06-14, updated Phase 08 DORMANT)

All 18 ADRs ACCEPTED; the proof-of-wire deadlock is resolved (ADR-004 Governance ADR Ratification clause -- ADRs accept on decision, wire proof becomes a phase P0 item).

- Phase 01 -> COMPLETE: governance scaffolding shipped, all gating ADRs ACCEPTED.
- Phase 02 -> COMPLETE: memory substrate shipped; 62/62 tests pass; all P0 wire-proof criteria met (2026-06-01).
- Phase 03 -> COMPLETE: Input AI shipped; 95/95 tests pass; all P0 wire-proof criteria met (2026-06-01).
- Phase 04 -> COMPLETE: Build AI shipped; 112/112 tests pass; all P0 wire-proof criteria met (2026-06-02).
- Phase 05 -> COMPLETE: QA AI shipped; 153/157 tests pass (4 skipped: wire-proof guards); live OpenAI wire-proof passed (2026-06-02): input_tokens=211, output_tokens=57, cost=$0.000002 USD, valid qa-questions signal returned.
- Phase 06 -> COMPLETE: UAT Create shipped; 188 tests pass (5 wire-proof); all ADR-006 P0 wire-proof criteria met (2026-06-03): executeRun reached OWNER_UAT, UAT report written, PASS/FAIL routing verified.
- Phase 07 -> COMPLETE: all P0 acceptance criteria met (2026-06-14). CI workflow enforces npm test and SDK pin check on every PR. makeRetryLogger JSONL write unit-tested. 7 bugs fixed (CRITICAL routing bug, stall timer, statusCode logging, retry exhaustion classification, js-yaml dep, vault-acl wiring, UNRECOGNIZED_SIGNAL telemetry). Dead code removed (credentials.js, sorter.js). 231 tests pass, 4 skipped (wire-proof guards).
- Phase 08 -> DORMANT: defined 2026-06-14. Gate: ADR-019 Module Interface Contracts and Error Hierarchy (PROPOSED). Engineering blocked until Owner ratifies ADR-019.

One-FOCUS invariant holds: no phase holds FOCUS.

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
