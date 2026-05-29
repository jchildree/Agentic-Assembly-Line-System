# Phase Governance

**Governed by:** [[sources/adr-004|ADR-004]]

## One-FOCUS Invariant

Only one Phase may hold FOCUS at any time. CI enforces this. Owner is the sole ratification authority for all phase transitions.

## Phase Table

| Phase | Title | Gating ADRs |
|-------|-------|-------------|
| 01 | Foundation & Governance | -- |
| 02 | Shared Memory Substrate | ADR-001, ADR-002 |
| 03 | Input AI | ADR-001, ADR-002, ADR-003, ADR-001A, ADR-007 |
| 04 | Build AI | ADR-003, ADR-005, ADR-008 |
| 05 | QA AI | ADR-002, ADR-003 |
| 06 | UAT Create | ADR-006 |
| 07 | Integration & Ratification | All above |

## Status Lexicon

| Status | Meaning |
|--------|---------|
| DORMANT | Blocked, not started |
| UNBLOCKED | Gates cleared, may start |
| ACTIVE | Work in progress, not FOCUS |
| FOCUS | Current primary work item (only one allowed) |
| COMPLETE | Exit criteria met, locked |
| SUPERSEDED | Replaced by another phase definition |

## ADR Lifecycle

- Status values: `PROPOSED`, `ACCEPTED`, `DEPRECATED`
- PROPOSED to ACCEPTED requires Owner sign-off via CODEOWNERS
- Agents may propose; only the Owner accepts
- Every ratification PR must also update the Impact Matrix

## Related

- [[sources/adr-004|ADR-004]]
- [[sources/adr-001|ADR-001]]
