---
confidence: HIGH
source: docs/Obsidian Vault/Agentic Assembly Line/_suggestions/ (2026-05-25 batch)
suggested: 2026-05-28
topic: maintenance/stale-pending-suggestions
---

# Suggestion: Two Stale PENDING Files Need Archival

## PENDING_2026-05-25_draft-adrs-overview.md -- STALE

This suggestion proposed creating a "Draft ADRs Overview" note because ADR-005 through ADR-008 and ADR-001A were not yet authored. All five have since been authored and moved to Active (PROPOSED) status. The ADR Registry Draft table is now empty.

**Action:** Rename to `REJECTED_2026-05-25_draft-adrs-overview.md` with note: "superseded -- all draft ADRs authored 2026-05-28".

## PENDING_2026-05-25_caveman-compression-aal.md -- STALE

This suggestion proposed documenting caveman compression policy for AAL. ADR-005 (Caveman Compression Policy per Agent) was authored on 2026-05-27 and the wiki now has `concepts/caveman-compression.md` covering the same content.

**Action:** Rename to `REJECTED_2026-05-25_caveman-compression-aal.md` with note: "superseded -- ADR-005 authored and wiki concept page created 2026-05-28".

## Why

Stale PENDING files accumulate and cause future runs to skip re-analysis of these topics even when the underlying situation has changed. Archiving them with rejection reasons keeps the suggestions directory accurate.
