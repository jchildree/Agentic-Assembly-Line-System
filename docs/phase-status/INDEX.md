# Phase Registry

Single source of truth for phase status. All other documents defer to this on conflict (per ADR-004). Mirrors `docs/Obsidian Vault/Agentic Assembly Line/AAL Phase Registry.md` (as of 2026-06-02).

| Phase | Title | Status | Gating ADRs | Source |
|-------|-------|--------|-------------|--------|
| 01 | Foundation and Governance | COMPLETE | -- | Plan v1.1 |
| 02 | Shared Memory Substrate | COMPLETE | ADR-001, ADR-002 | Plan v1.1 |
| 03 | Input AI | COMPLETE | ADR-001, ADR-002, ADR-003, ADR-001A | Plan v1.1 |
| 04 | Build AI | COMPLETE | ADR-003, ADR-005, ADR-008 | Plan v1.1 |
| 05 | QA AI | COMPLETE | ADR-002, ADR-003 | Plan v1.1 |
| 06 | UAT Create | COMPLETE | ADR-006 | Plan v1.1 |
| 07 | Integration and Ratification | COMPLETE | All above | Plan v1.1 |
| 08 | Architecture Deepening | COMPLETE | ADR-019, ADR-020 | Plan 2026-06-13 |
| 09 | Cost Ledger and Dashboard | COMPLETE | -- (builds on ADR-003, no new gate) | Plan 2026-06-15 |
| 10 | Commercial Platform (Subscription + Metered Reseller) | FOCUS | ADR-021, ADR-022, ADR-023 (all ACCEPTED) | Plan 2026-06-18 |

Update this table first; prose updates follow. At most one phase may hold FOCUS (enforced by `.claude/skills/phase/check-focus-invariant.sh`).
