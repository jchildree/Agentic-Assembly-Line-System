# ADR-026 Console Recovery State Binding

**Status:** PROPOSED
**Date:** 2026-07-11
**Affected Layers:** Console (Electron + React app) - State Management

## Problem

The Architecture Recovery Spec (ARS) that drives the console mock-to-live rebinding assumed a Zustand store on a TypeScript stack. The repo evidence contradicts the spec: `app/` is plain JavaScript, and the single business-state owner is lifted `useState` in `app/src/App.jsx`, with pure functions in `app/src/viewmodel/` acting as the selector layer. The ADR must record which side wins and how console components receive live state.

## Evidence

- `app/package.json` -- no `zustand` dependency, no `typescript`, no `.ts`/`.tsx` toolchain.
- `app/src/App.jsx` -- lifted `useState` holds run state, ledger, and log tail; it is the only place business state is set.
- `app/src/viewmodel/*.js` -- Jest-tested pure functions that derive display data from that state; no React, no side effects.

## Alternatives Considered

1. **Introduce Zustand to match the spec.** Rejected -- the spec's own Preservation Rule forbids replacing working infrastructure, and the lifted-state + viewmodel arrangement already works and is tested.
2. **Leave CostsModule self-fetching via `ledger:read`.** Rejected -- a component fetching its own business data violates the single-owner invariant and reintroduces the split-source drift the recovery is meant to eliminate.

## Decision

The repo wins over the spec:

- `app/src/App.jsx` is the authoritative store for all console business state.
- `app/src/viewmodel/` pure functions are the selector layer; all display derivations go through them.
- No Zustand (or any other state library) is introduced.
- Console components receive business data via props only -- no component fetches or owns business state itself.

## Consequences

| Positive | Negative |
|----------|----------|
| One state owner; no split sources of truth | `App.jsx` grows as modules bind to live state |
| Derivations are pure functions, testable under Jest without React | Prop threading through `ConsoleShell` to leaf modules |
| No new dependencies added to `app/package.json` | |

## Approval Status

PROPOSED -- awaiting Owner ratification (Joseph Childree).

## Related Notes

- [[ADR Registry]]
- [[ADR-013 ADR Canonical Location and Index]]
