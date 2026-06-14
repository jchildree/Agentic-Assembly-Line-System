# ADR-016 Run Snapshot and Resume Policy

**Project:** Agentic Assembly Line (AAL)
**ADR ID:** ADR-016
**Status:** ACCEPTED
**Ratified:** 2026-06-01 (Owner sign-off -- Joseph Childree)
**Date:** 2026-06-01
**Authors:** Joseph Childree
**Affected Layers:** Orchestration - State Machine

---

## Context

`orchestrator/checkpoint.js` is shipped and tested (Phase 02). The orchestrator state machine (states.js) transitions through phases and writes run state after agent boundaries. No ADR defines what that state contains, when it is written, or whether a crashed run can be resumed by the Owner. Phase 04 Build AI runs are long; a resume capability has real operational value and must be explicitly contracted.

Note on naming: "Checkpoint" is reserved in CONTEXT.md for the QA AI staging-list cursor. The orchestrator crash-recovery file is a **Run Snapshot** to avoid collision.

---

## Decision

The orchestrator writes a Run Snapshot after every agent boundary. A crashed or Owner-aborted run can be resumed from the last completed boundary via `--resume <run_id>`.

### Run Snapshot Schema

```json
{
  "runId": "string",
  "state": "string",
  "envelopePath": "string",
  "totalCostUsd": 0.0,
  "reason": "string",
  "abortedAt": "ISO-8601"
}
```

`state` is the orchestrator FSM state name at the time of failure (e.g., `"INPUT_DONE"`, `"BUILD_DONE"`). `reason` describes why the run stopped (cost cap, ACL halt, blocked signal, etc.).

Run Snapshots are written to `runs/{run_id}/snapshot.json` at the repo root. `runs/` is gitignored ephemeral state -- not vault content, not agent memory -- alongside `logs/`.

**Implementation:** `orchestrator/run-recovery.js` exports `saveFailure()` and `loadSnapshot()`. These delegate file I/O to `orchestrator/snapshot.js`.

### Resume Behavior

`node orchestrator/index.js --resume <run_id>`

The orchestrator reads the Run Snapshot, skips all completed agents, and injects `handover_path` as the starting context for the next agent. Cost accumulated before the resume counts toward the per-run cap (ADR-001).

### When Run Snapshots Are Written

Snapshots are written only on failure or clean abort -- not after every successful agent boundary.

| Event | Snapshot written? |
|-------|-----------------|
| Cost cap exceeded | Yes |
| ACL halt | Yes |
| Agent emits BLOCK signal | Yes |
| Non-retryable provider error | Yes |
| Mid-agent crash (no signal emitted) | No |
| Successful agent boundary (READY/RETURNED) | No |

### Non-Resumable Conditions

- **Mid-agent crash** (agent started but emitted no signal): that agent re-runs from its start on resume. The orchestrator logs a warning.
- **Missing or corrupt Run Snapshot**: run fails with a clear error; no silent restart from scratch.
- **Cost cap exceeded**: resume is rejected if `cost_so_far_usd` already exceeds the per-run cap.

---

## Consequences

| Positive | Negative |
|----------|----------|
| Long Phase 04-06 runs survive crashes without full restart | Mid-agent crashes re-run the full agent, potentially re-spending tokens |
| Cost tracking persists across resume | Run Snapshot files accumulate in `runs/`; Owner is responsible for cleanup |
| Owner has a defined recovery path | Resume does not re-validate vault state changed since the crash |

---

## Acceptance Criteria (Phase 07 P0)

1. A run interrupted after Build AI READY Run Snapshot resumes and invokes QA AI without re-running Build AI.
2. A run with a missing Run Snapshot file fails with a non-zero exit and a human-readable error message.
3. Cost accumulated before a crash is included in the resumed run total.

---

## Related Notes

- [[ADR-001 Multi-Provider Agent Federation]] -- per-run cost cap the resume must respect
- [[ADR-012 Unified Cross-Provider Cost Report]] -- cost_so_far_usd sourced from cost-report.json
- [[ADR-004 Phase Registry Governance]] -- phase_id in checkpoint must match the canonical phase registry
- [[ADR Registry]]
