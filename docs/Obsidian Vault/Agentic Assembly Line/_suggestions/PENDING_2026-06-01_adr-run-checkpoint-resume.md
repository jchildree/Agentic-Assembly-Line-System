---
name: adr-run-checkpoint-resume
description: ADR for run checkpoint and partial resume -- what orchestrator/checkpoint.js saves and whether a crashed run can restart
metadata:
  type: project
  confidence: MEDIUM
  source: orchestrator/checkpoint.js + orchestrator/states.js (Phase 02/03 shipped)
  suggested: 2026-06-01
  topic: adr/resilience
---

# Suggestion: ADR-014 Run Checkpoint and Resume Policy

## Proposed ADR Content

**ADR-014 Run Checkpoint and Resume Policy**

**Status:** PROPOSED
**Affected Layers:** Orchestration - State Machine

### Decision

`orchestrator/checkpoint.js` saves run state after each agent boundary. A crashed or owner-aborted run can be resumed from the last completed agent boundary by re-invoking `node orchestrator/index.js --resume <run_id>`.

**What a checkpoint records:**

| Field | Value |
|-------|-------|
| run_id | Unique run identifier |
| phase_id | Current phase |
| last_completed_agent | Agent that last signaled READY or RETURNED |
| handover_path | Path to the most recent handover envelope |
| cost_so_far_usd | Running cost total at checkpoint time |
| timestamp | ISO-8601 wall time |

**Resume behavior:**

- Orchestrator reads the checkpoint, skips completed agents, injects the last handover as the starting context.
- If the checkpoint is corrupt or missing, the run does not resume -- it fails with a clear error. No silent restart from scratch.
- Cost accumulated before the crash counts against the per-run cap (ADR-001 cost cap).

**Non-resumable conditions:**

- Mid-agent crash (agent started but did not emit a signal) -- that agent re-runs from its start.
- Vault write partial failure -- the Sorter re-routes on next write attempt.

### Why

`checkpoint.js` exists and is tested (Phase 02) but no ADR specifies what it saves or whether resume is a supported user-facing operation. Without this, "resume" behavior is undefined and the Owner cannot rely on it.

## Why

`orchestrator/checkpoint.js` is live code. The orchestrator state machine (states.js) transitions through phases but no ADR says what happens on crash. Phase 04 Build AI runs are long -- a resume capability has real operational value.
