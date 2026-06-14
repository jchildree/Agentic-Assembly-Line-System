# Cost Gate

**Module:** `orchestrator/cost-gate.js`
**Type:** Cost enforcement wrapper
**Introduced:** Phase 06 architecture deepening

## Purpose

Wraps `CostTracker` with two behavioral additions the orchestrator needs: cap enforcement at a clean interface, and resume cost injection via the constructor. The orchestrator never touches `CostTracker` directly.

## Interface

```js
new CostGate(capUsd, resumeCostUsd = 0)
gate.overCap()          // boolean
gate.record(agentId, estimate)  // returns cost USD added
gate.report()           // { total_usd, cap_usd, lanes }
```

- `capUsd` -- per-run spending limit; passed to `CostTracker`.
- `resumeCostUsd` -- cost accumulated before a prior abort; injected as `_preabort` lane so the resumed run's cap accounts for already-spent tokens.
- `record` maps to `CostTracker.add`; takes a provider estimate object, returns the USD added.
- `overCap` delegates to `CostTracker.overCap`.

## Why Not CostTracker Directly

When resuming a run, the orchestrator must seed the tracker with prior-run cost. Using `CostTracker` directly requires a caller-side `addRaw('_preabort', usd)` call that is easy to forget or get wrong. `CostGate` makes resume cost a constructor argument -- impossible to omit by accident.

## Invariants

- Resume injection uses `> 0` guard, not truthiness -- a $0.00 resume does not inject a spurious entry.
- `_preabort` is the conventional lane name for pre-resume cost; it appears in `report().lanes`.
- `CostTracker` is an implementation detail; callers depend only on `CostGate`.

## Related

- [[ADR-001 Multi-Provider Agent Federation]] -- per-run cost cap requirement
- [[ADR-012 Unified Cross-Provider Cost Report]] -- `report()` output feeds the cost report
- [[ADR-016 Run Snapshot and Resume Policy]] -- `resumeCostUsd` sourced from snapshot `totalCostUsd`
