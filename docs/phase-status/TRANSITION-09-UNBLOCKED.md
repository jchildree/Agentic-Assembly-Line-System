# Phase 09 -- Cost Ledger and Dashboard

**Previous Status:** DORMANT
**Current Status:** UNBLOCKED
**Transition Date:** 2026-06-15
**Triggering ADR(s):** None new. Builds on ADR-003 (Handover Protocol), which already defines `costEstimateUsd` on envelopes.

## Why This Transition

Phase 08 (Architecture Deepening) is COMPLETE. Cost tracking primitives (`CostGate`, `CostTracker`, per-agent lane accumulation) already exist and are exercised every run, but three gaps block real usage:

1. No ledger persists across runs -- `run-recovery.js` only writes `totalCostUsd` to a per-run snapshot on pause or failure, never on a clean `PHASE_COMPLETE`, and never with the per-agent lane breakdown.
2. Cost-cap breach (`cost.overCap()` in `orchestrator/index.js`) returns silently -- no resume hint is printed and no `[AAL] PAUSED` marker fires, so the Electron app shows nothing.
3. UAT failure (`ownerResult.event === 'fail'`) prints a resume hint to the console but not the `[AAL] PAUSED <runId>` marker the app's regex listens for, so the resume banner never appears for failed UAT -- only for mid-pipeline RETURNED handovers.

No new ADR gate is required: this phase is additive engineering on already-accepted architecture, not a new cross-cutting decision. Engineering may start directly.

## Downstream Effects

- Phase 09 moves DORMANT -> UNBLOCKED.
- No phase holds FOCUS. Owner must explicitly promote Phase 09 to FOCUS to begin sprint work.

## Checklist

- [x] Phase Registry table updated
- [x] One-FOCUS invariant holds (no phase holds FOCUS)
- [x] Status value is from the legal lexicon
- [x] Gate evidence: no new ADR needed; existing ADR-003 cost fields cover this work
- [x] Impact Matrix -- no entry added (no ADR drove this transition)
