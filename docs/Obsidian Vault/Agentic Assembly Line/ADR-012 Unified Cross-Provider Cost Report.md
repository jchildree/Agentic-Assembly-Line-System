# ADR-012 Unified Cross-Provider Cost Report

**Status:** ACCEPTED
**Date:** 2026-05-28
**Ratified:** 2026-05-31 (Owner sign-off -- Joseph Childree)
**Parent ADR:** ADR-001
**Affected Layers:** Orchestration - Adapters - CI

## Context

ADR-001 federates three providers, each with its own billing, usage metadata, and reporting currency. Each adapter returns a `costEstimate` per `runAgent` call, but ADR-001 leaves aggregation undecided ("unified cost report needed"). The per-run cost cap (ADR-001 Cost Cap and Abort) depends on a single cumulative figure, so the aggregation contract must be pinned before operational runs.

## Decision

The orchestrator owns cost aggregation. Adapters report; they do not aggregate.

- **Adapter contract:** every `runAgent` return includes `costEstimate` as `{ provider, usd, tokens_in, tokens_out, raw }`. `usd` is the adapter's best estimate converted to USD; `raw` preserves the provider's native usage object for audit.
- **Per-run report:** the orchestrator writes `/runs/{run_id}/cost-report.json` after each agent boundary, summing `usd` across lanes. This running total is the value checked against the cost cap.
- **Daily rollup:** `/runs/_daily-cost.json` accumulates per-run totals by date.
- **Currency:** USD is the canonical unit. Non-USD provider billing is converted at adapter time using a pinned rate recorded in the report; no live FX lookups.

## Why Not Alternatives

| Alternative | Rejection Reason |
|-------------|------------------|
| Each adapter writes its own cost file | No single figure for the cost cap; reconciliation across three schemas |
| Aggregate only after the run | Cost cap needs the running total at each boundary, not after |
| Provider-native currencies, convert at report time | Live FX at report time is non-deterministic; pin at adapter time |

## Consequences

- The cost cap (ADR-001) reads the `cost-report.json` total at each boundary.
- Adapters must normalize provider usage metadata to the `costEstimate` shape.
- A pinned FX rate per non-USD provider must be configured; stale rates skew estimates (accepted: these are estimates, not invoices).

## Risks

| Risk | Mitigation |
|------|-----------|
| Provider usage metadata drift | `raw` field preserves the native object; normalization stays adapter-local |
| FX rate staleness | Rate pinned in report and surfaced to Owner; refresh is a config change |
| Report write failure mid-run | Treated as `ERROR` -> `ABORTED` (ADR-001); checkpoint holds the last good total |

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]]
- [[ADR Registry]]
- [[AAL Orchestrator State Machine]]
