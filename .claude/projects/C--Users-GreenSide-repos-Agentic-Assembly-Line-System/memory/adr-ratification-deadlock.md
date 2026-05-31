---
name: adr-ratification-deadlock
description: RESOLVED 2026-05-31 -- all 14 ADRs ratified; proof-of-wire reclassified to phase P0 via ADR-004 clause.
metadata:
  type: project
---

The proof-of-wire deadlock: ADR-002, ADR-003, and 6 others listed exit criteria requiring working code -- code the very phase the ADR gates would build. The ADR could not accept, so the phase could not leave DORMANT, so the code was never written.

**Fix (ADR-004 Governance ADR Ratification clause):** an ADR is ACCEPTED when its decision is Owner-ratified; any wire-proof item is reclassified as a P0 acceptance criterion of the phase that ADR gates, verified at that phase's FOCUS -> COMPLETE.

RESOLVED 2026-05-31 on branch gov/adr-002-003-ratify-deadlock. All 14 ADRs ACCEPTED; all 11 REQs ACCEPTED. Each ADR's exit criteria relabeled "Acceptance and Wire Proof" (Decision met / Wire Proof at phase). Wire-proof-to-phase map: ADR-002->P02, ADR-003->P03, ADR-001A->P03, ADR-007->P03, ADR-005->P04, ADR-008->P04, ADR-011->P05, ADR-006->P06. Phase 01 -> COMPLETE, Phase 02 -> FOCUS. IMPACT-MATRIX + ADR Registry + phase registry (INDEX.md + vault mirror) updated. See [[aal-adr-vault-canonical]].
